import { describe, expect, it } from 'vitest';
import {
  CLOUDFLARE_TEST_SITE_KEY,
  DEFAULT_SITE_ORIGIN,
  getMediaOrigin,
  getSiteOrigin,
  getTurnstileSiteKey,
  parseMediaOrigin,
  parseSiteOrigin,
} from './site-env';

describe('site-env (AC-26)', () => {
  it('strips trailing slashes from valid http and https site origins and rejects empty strings', () => {
    expect(parseSiteOrigin('https://orderdesk.example.com///')).toBe(
      'https://orderdesk.example.com',
    );
    expect(parseSiteOrigin('  http://localhost:3000/  ')).toBe('http://localhost:3000');
    expect(() => parseSiteOrigin('')).toThrow(/absolute URL/i);
  });

  it('rejects relative or non-http site origins', () => {
    expect(() => parseSiteOrigin('orderdesk.example.com')).toThrow(/absolute URL/i);
    expect(() => parseSiteOrigin('ftp://orderdesk.example.com')).toThrow(/http or https/i);
  });

  it('falls back to localhost outside production and throws in production when SITE_ORIGIN is missing, blank, or invalid (AC-26)', () => {
    expect(getSiteOrigin({ NODE_ENV: 'development' })).toBe(DEFAULT_SITE_ORIGIN);
    expect(getSiteOrigin({ NODE_ENV: 'test' })).toBe(DEFAULT_SITE_ORIGIN);
    expect(() => getSiteOrigin({ NODE_ENV: 'production' })).toThrow(/SITE_ORIGIN/);
    expect(() => getSiteOrigin({ NODE_ENV: 'production', SITE_ORIGIN: '   ' })).toThrow(
      /SITE_ORIGIN/,
    );
    expect(() => getSiteOrigin({ NODE_ENV: 'production', SITE_ORIGIN: 'not-a-url' })).toThrow(
      /absolute URL/i,
    );
    expect(
      getSiteOrigin({ NODE_ENV: 'production', SITE_ORIGIN: 'https://fcommerce.example/' }),
    ).toBe('https://fcommerce.example');
  });

  it('falls back to Cloudflare always-pass site key outside production and throws in production when missing or blank (AC-26)', () => {
    expect(getTurnstileSiteKey({ NODE_ENV: 'development' })).toBe(CLOUDFLARE_TEST_SITE_KEY);
    expect(getTurnstileSiteKey({ NODE_ENV: 'test' })).toBe(CLOUDFLARE_TEST_SITE_KEY);
    expect(() => getTurnstileSiteKey({ NODE_ENV: 'production' })).toThrow(/TURNSTILE_SITE_KEY/);
    expect(() =>
      getTurnstileSiteKey({ NODE_ENV: 'production', TURNSTILE_SITE_KEY: '   ' }),
    ).toThrow(/TURNSTILE_SITE_KEY/);
    expect(
      getTurnstileSiteKey({ NODE_ENV: 'production', TURNSTILE_SITE_KEY: '  0x4AAAAAA_prod  ' }),
    ).toBe('0x4AAAAAA_prod');
  });

  it('normalizes MEDIA_ORIGIN to a bare origin, returns null outside production, and enforces https in production', () => {
    expect(parseMediaOrigin('https://media.orderdesk.example.com/bucket/')).toBe(
      'https://media.orderdesk.example.com',
    );
    expect(parseMediaOrigin('http://localhost:9000/media')).toBe('http://localhost:9000');
    expect(() => parseMediaOrigin('not-a-url')).toThrow(/absolute URL/i);
    expect(() => parseMediaOrigin('ftp://media.example.com')).toThrow(/http or https/i);
    expect(() => parseMediaOrigin('https://user:pass@media.example.com')).toThrow(/credentials/i);

    expect(getMediaOrigin({ NODE_ENV: 'development' })).toBeNull();
    expect(getMediaOrigin({ NODE_ENV: 'test' })).toBeNull();
    expect(
      getMediaOrigin({ NODE_ENV: 'development', MEDIA_ORIGIN: 'https://pub-abc.r2.dev/' }),
    ).toBe('https://pub-abc.r2.dev');
    expect(() => getMediaOrigin({ NODE_ENV: 'production' })).toThrow(/MEDIA_ORIGIN/);
    expect(() =>
      getMediaOrigin({ NODE_ENV: 'production', MEDIA_ORIGIN: 'http://media.example.com' }),
    ).toThrow(/https/i);
    expect(
      getMediaOrigin({ NODE_ENV: 'production', MEDIA_ORIGIN: 'https://media.example.com/' }),
    ).toBe('https://media.example.com');
  });

  // A local object storage server speaks plain http, so development must keep
  // the http escape hatch that production closes.
  it('accepts an http media origin in development', () => {
    expect(
      getMediaOrigin({ NODE_ENV: 'development', MEDIA_ORIGIN: 'http://localhost:9000/media' }),
    ).toBe('http://localhost:9000');
  });
});
