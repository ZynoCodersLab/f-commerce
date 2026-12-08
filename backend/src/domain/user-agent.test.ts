import { describe, expect, it } from 'vitest';
import { describeDevice } from './user-agent.js';
import {
  PASSWORD_RESET_TTL_MINUTES,
  buildForgotPasswordUrl,
  buildPasswordResetUrl,
  generatePasswordResetToken,
  getPasswordResetTokenState,
  hashPasswordResetToken,
  hashesMatch,
  isPasswordResetTokenLive,
  normaliseRequestIp,
  passwordResetExpiryFromNow,
  truncateUserAgent,
} from './password-reset-token.js';

describe('describeDevice', () => {
  it('matches Chromium forks before Chrome and Safari', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
      ),
    ).toBe('Edge on Windows');
    expect(
      describeDevice(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 OPR/106.0.0.0',
      ),
    ).toBe('Opera on Windows');
    expect(
      describeDevice(
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Samsung Internet on Android');
  });

  it('matches iOS before macOS and Chrome/Firefox iOS tokens', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 CriOS/123.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Chrome on iOS');
    expect(
      describeDevice(
        'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 FxiOS/124.0 Mobile/15E148 Safari/605.1.15',
      ),
    ).toBe('Firefox on iOS');
    expect(
      describeDevice(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15',
      ),
    ).toBe('Safari on macOS');
  });

  it('returns Chrome on ChromeOS, Firefox on Linux, single names, or unknown fallback', () => {
    expect(describeDevice('Mozilla/5.0 (X11; CrOS x86_64) Chrome/122.0 Safari/537.36')).toBe(
      'Chrome on ChromeOS',
    );
    expect(describeDevice('Mozilla/5.0 (X11; Ubuntu; Linux x86_64) Firefox/124.0')).toBe(
      'Firefox on Linux',
    );
    expect(describeDevice('CustomBot Firefox/120.0')).toBe('Firefox');
    expect(describeDevice('MyApp (Android)')).toBe('Android');
    expect(describeDevice('curl/8.6.0')).toBe('an unknown device');
    expect(describeDevice(null)).toBe('an unknown device');
    expect(describeDevice('   ')).toBe('an unknown device');
  });
});

describe('password-reset-token helpers', () => {
  it('generates 43 char base64url tokens, hashes with sha256 hex, and matches in constant time', () => {
    const token = generatePasswordResetToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = hashPasswordResetToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashesMatch(hash, hashPasswordResetToken(token))).toBe(true);
    expect(hashesMatch(hash, '0'.repeat(64))).toBe(false);
    expect(PASSWORD_RESET_TTL_MINUTES).toBe(60);
  });

  it('builds fragment reset URLs and forgot-password URLs with trailing slashes stripped', () => {
    expect(buildPasswordResetUrl('https://shop.example.com///', 'tok123')).toBe(
      'https://shop.example.com/reset-password#tok123',
    );
    expect(buildForgotPasswordUrl('https://shop.example.com/')).toBe(
      'https://shop.example.com/forgot-password',
    );
  });

  it('derives LIVE, USED, REVOKED, and EXPIRED states cleanly', () => {
    const now = new Date('2026-12-07T10:00:00.000Z');
    const future = new Date('2026-12-07T11:00:00.000Z');
    const past = new Date('2026-12-07T09:59:59.000Z');

    expect(
      getPasswordResetTokenState({ usedAt: null, revokedAt: null, expiresAt: future }, now),
    ).toBe('LIVE');
    expect(
      getPasswordResetTokenState({ usedAt: now, revokedAt: null, expiresAt: future }, now),
    ).toBe('USED');
    expect(
      getPasswordResetTokenState({ usedAt: null, revokedAt: now, expiresAt: future }, now),
    ).toBe('REVOKED');
    expect(
      getPasswordResetTokenState({ usedAt: null, revokedAt: null, expiresAt: past }, now),
    ).toBe('EXPIRED');
  });

  it('strips IPv4 mapped IPv6 prefix and caps user agent at 512 characters', () => {
    expect(normaliseRequestIp('::ffff:203.0.113.10')).toBe('203.0.113.10');
    expect(normaliseRequestIp('2001:db8::1')).toBe('2001:db8::1');
    expect(normaliseRequestIp('')).toBeNull();
    expect(truncateUserAgent('x'.repeat(600))?.length).toBe(512);
    expect(truncateUserAgent('   ')).toBeNull();
  });

  // Covers AC-4, AC-10: undefined user agent resolves to the unknown device label.
  it('returns unknown device fallback for undefined user agent', () => {
    expect(describeDevice(undefined)).toBe('an unknown device');
  });

  // Covers AC-4: token generation produces distinct 43 character secrets.
  it('generates distinct random tokens across consecutive calls', () => {
    const first = generatePasswordResetToken();
    const second = generatePasswordResetToken();
    expect(first).not.toBe(second);
    expect(hashPasswordResetToken(first)).not.toBe(hashPasswordResetToken(second));
  });

  // Covers AC-5, AC-6: exact expiry boundary, state precedence, and 60 minute helper.
  it('treats exact expiry timestamp as EXPIRED and prioritises USED over REVOKED and EXPIRED', () => {
    const now = new Date('2026-12-07T10:00:00.000Z');
    const past = new Date('2026-12-07T09:00:00.000Z');
    const future = new Date('2026-12-07T11:00:00.000Z');

    expect(getPasswordResetTokenState({ usedAt: null, revokedAt: null, expiresAt: now }, now)).toBe(
      'EXPIRED',
    );
    expect(getPasswordResetTokenState({ usedAt: now, revokedAt: now, expiresAt: past }, now)).toBe(
      'USED',
    );
    expect(getPasswordResetTokenState({ usedAt: null, revokedAt: now, expiresAt: past }, now)).toBe(
      'REVOKED',
    );

    expect(
      isPasswordResetTokenLive({ usedAt: null, revokedAt: null, expiresAt: future }, now),
    ).toBe(true);
    expect(isPasswordResetTokenLive({ usedAt: now, revokedAt: null, expiresAt: future }, now)).toBe(
      false,
    );
    expect(isPasswordResetTokenLive({ usedAt: null, revokedAt: now, expiresAt: future }, now)).toBe(
      false,
    );
    expect(isPasswordResetTokenLive({ usedAt: null, revokedAt: null, expiresAt: now }, now)).toBe(
      false,
    );

    expect(passwordResetExpiryFromNow(now).toISOString()).toBe('2026-12-07T11:00:00.000Z');
  });

  // Covers AC-4: IP and user agent sanitisation edge cases.
  it('handles nullish or padded request IPs and exact 512 character user agents', () => {
    expect(normaliseRequestIp(null)).toBeNull();
    expect(normaliseRequestIp(undefined)).toBeNull();
    expect(normaliseRequestIp('   ')).toBeNull();
    expect(normaliseRequestIp('  ::ffff:203.0.113.10  ')).toBe('203.0.113.10');

    expect(truncateUserAgent(null)).toBeNull();
    expect(truncateUserAgent(undefined)).toBeNull();
    const exact512 = 'U'.repeat(512);
    expect(truncateUserAgent(exact512)).toBe(exact512);
    expect(truncateUserAgent(`   ${'A'.repeat(512)}   `)).toBe('A'.repeat(512));
  });
});
