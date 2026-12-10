import { describe, expect, it } from 'vitest';
import {
  CLOUDFLARE_TEST_SITE_KEY,
  DEFAULT_SITE_ORIGIN,
  getSiteOrigin,
  getTurnstileSiteKey,
  parseSiteOrigin,
} from './site-env';

describe('site-env', () => {
  it('strips trailing slashes from valid http and https site origins', () => {
    expect(parseSiteOrigin('https://orderdesk.example.com///')).toBe(
      'https://orderdesk.example.com',
    );
    expect(parseSiteOrigin('  http://localhost:3000/  ')).toBe('http://localhost:3000');
  });

  it('rejects relative or non-http site origins', () => {
    expect(() => parseSiteOrigin('orderdesk.example.com')).toThrow(/absolute URL/i);
    expect(() => parseSiteOrigin('ftp://orderdesk.example.com')).toThrow(/http or https/i);
  });

  it('falls back to localhost outside production and throws in production when SITE_ORIGIN is missing', () => {
    expect(getSiteOrigin({ NODE_ENV: 'development' })).toBe(DEFAULT_SITE_ORIGIN);
    expect(getSiteOrigin({ NODE_ENV: 'test' })).toBe(DEFAULT_SITE_ORIGIN);
    expect(() => getSiteOrigin({ NODE_ENV: 'production' })).toThrow(/SITE_ORIGIN/);
    expect(
      getSiteOrigin({ NODE_ENV: 'production', SITE_ORIGIN: 'https://fcommerce.example/' }),
    ).toBe('https://fcommerce.example');
  });

  it('falls back to Cloudflare always-pass site key outside production and throws in production when missing', () => {
    expect(getTurnstileSiteKey({ NODE_ENV: 'development' })).toBe(CLOUDFLARE_TEST_SITE_KEY);
    expect(getTurnstileSiteKey({ NODE_ENV: 'test' })).toBe(CLOUDFLARE_TEST_SITE_KEY);
    expect(() => getTurnstileSiteKey({ NODE_ENV: 'production' })).toThrow(/TURNSTILE_SITE_KEY/);
    expect(
      getTurnstileSiteKey({ NODE_ENV: 'production', TURNSTILE_SITE_KEY: '0x4AAAAAA_prod' }),
    ).toBe('0x4AAAAAA_prod');
  });
});
