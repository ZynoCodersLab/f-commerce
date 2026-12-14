import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildContentSecurityPolicy, buildSecurityHeaders, nextConfig } from './next.config';

const production = { development: false, production: true };
const development = { development: true, production: false };

function headersByName(headers: { key: string; value: string }[]): Record<string, string> {
  return Object.fromEntries(headers.map(({ key, value }) => [key, value]));
}

describe('content security policy', () => {
  it('locks scripts, objects, and framing down in production', () => {
    const csp = buildContentSecurityPolicy(production);

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('allows the configured media origin and local previews but no remote scripts', () => {
    const csp = buildContentSecurityPolicy({
      ...production,
      mediaOrigin: 'https://media.example.com',
    });
    const scriptDirective = csp.split('; ').find((directive) => directive.startsWith('script-src'));

    expect(csp).toContain("img-src 'self' blob: data: https://media.example.com");
    expect(scriptDirective).toBe("script-src 'self' 'unsafe-inline'");

    const withoutMedia = buildContentSecurityPolicy({ ...production, mediaOrigin: null });
    expect(withoutMedia).toContain("img-src 'self' blob: data:;");
  });

  it('adds eval and WebSocket sources only for the development server', () => {
    const csp = buildContentSecurityPolicy(development);

    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain('ws: wss:');
    expect(csp).not.toContain('upgrade-insecure-requests');
  });
});

describe('security headers', () => {
  it('sets baseline hardening headers in production', () => {
    const headers = headersByName(buildSecurityHeaders(production));

    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Permissions-Policy']).toContain('camera=()');
    expect(headers['Permissions-Policy']).toContain('geolocation=()');
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['X-Permitted-Cross-Domain-Policies']).toBe('none');
    expect(headers['Strict-Transport-Security']).toContain('max-age=63072000');
  });

  it('does not advertise HSTS from a development server', () => {
    const headers = headersByName(buildSecurityHeaders(development));

    expect(headers['Strict-Transport-Security']).toBeUndefined();
    expect(headers['Content-Security-Policy']).toContain("'unsafe-eval'");
  });

  it('applies the headers to every route and hides the framework version', async () => {
    expect(nextConfig.poweredByHeader).toBe(false);

    const rules = await nextConfig.headers?.();

    const global = rules?.find((rule) => rule.source === '/(.*)');
    expect(global?.headers.map((header) => header.key)).toContain('Content-Security-Policy');
  });

  it('keeps invite links out of referrers and shared caches', async () => {
    const rules = await nextConfig.headers?.();
    const invite = rules?.find((rule) => rule.source === '/invite/:path*');

    expect(invite).toBeDefined();
    expect(headersByName(invite?.headers ?? [])['Referrer-Policy']).toBe('no-referrer');
    // A stored copy of the preview document would be another person's invite.
    expect(headersByName(invite?.headers ?? [])['Cache-Control']).toBe('no-store');
    expect(headersByName(invite?.headers ?? [])['X-Robots-Tag']).toContain('noindex');
  });

  it('allows Cloudflare Turnstile only on /contact while keeping frame-src none everywhere else (AC-19)', async () => {
    const defaultCsp = buildContentSecurityPolicy(production);
    expect(defaultCsp).toContain("frame-src 'none'");
    expect(defaultCsp).not.toContain('challenges.cloudflare.com');

    const contactCsp = buildContentSecurityPolicy({ ...production, allowTurnstile: true });
    expect(contactCsp).toContain(
      "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    );
    expect(contactCsp).toContain('frame-src https://challenges.cloudflare.com');
    expect(contactCsp).not.toContain("frame-src 'none'");

    const rules = await nextConfig.headers?.();
    const globalIndex = rules?.findIndex((rule) => rule.source === '/(.*)') ?? -1;
    const contactIndex = rules?.findIndex((rule) => rule.source === '/contact') ?? -1;
    expect(globalIndex).toBeGreaterThanOrEqual(0);
    expect(contactIndex).toBeGreaterThan(globalIndex);

    const contactRule = rules?.[contactIndex];
    expect(headersByName(contactRule?.headers ?? [])['Content-Security-Policy']).toContain(
      'https://challenges.cloudflare.com',
    );

    // Every non-Turnstile directive on /contact matches the default policy byte for byte,
    // and /invite/:path*, /forgot-password, /reset-password preserve frame-src none (AC-19).
    const normalizeTurnstile = (policy: string) =>
      policy
        .replace(
          `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com`,
          "script-src 'self' 'unsafe-inline'",
        )
        .replace('frame-src https://challenges.cloudflare.com', "frame-src 'none'");
    expect(normalizeTurnstile(contactCsp)).toBe(defaultCsp);

    for (const protectedRoute of ['/invite/:path*', '/forgot-password', '/reset-password']) {
      const rule = rules?.find((r) => r.source === protectedRoute);
      expect(headersByName(rule?.headers ?? [])['Content-Security-Policy']).toBeUndefined();
    }
  });
});

describe('next.config image formats and production env checks (AC-24, AC-26)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('enables avif and webp formats for optimised marketing screenshots (AC-24)', () => {
    expect(nextConfig.images?.formats).toEqual(['image/avif', 'image/webp']);
  });

  it('fails loudly on production builds when SITE_ORIGIN, TURNSTILE_SITE_KEY, or MEDIA_ORIGIN is missing or invalid (AC-26)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('API_ORIGIN', 'https://api.orderdesk.example.com');
    vi.stubEnv('TURNSTILE_SITE_KEY', '0x4AAAAAA_live');
    vi.stubEnv('MEDIA_ORIGIN', 'https://media.orderdesk.example.com');
    vi.stubEnv('SITE_ORIGIN', '');
    vi.resetModules();
    await expect(import('./next.config')).rejects.toThrow(/SITE_ORIGIN/);

    vi.stubEnv('SITE_ORIGIN', 'not-a-url');
    vi.resetModules();
    await expect(import('./next.config')).rejects.toThrow(/absolute URL/i);

    vi.stubEnv('SITE_ORIGIN', 'https://orderdesk.example.com/');
    vi.stubEnv('TURNSTILE_SITE_KEY', '');
    vi.resetModules();
    await expect(import('./next.config')).rejects.toThrow(/TURNSTILE_SITE_KEY/);

    vi.stubEnv('TURNSTILE_SITE_KEY', '0x4AAAAAA_live');
    vi.stubEnv('MEDIA_ORIGIN', '');
    vi.resetModules();
    await expect(import('./next.config')).rejects.toThrow(/MEDIA_ORIGIN/);

    vi.stubEnv('MEDIA_ORIGIN', 'http://media.orderdesk.example.com');
    vi.resetModules();
    await expect(import('./next.config')).rejects.toThrow(/https/i);
  });
});
