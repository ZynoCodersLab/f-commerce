import { describe, expect, it } from 'vitest';
import {
  buildPasswordChangedHtml,
  buildPasswordChangedSubject,
  buildPasswordChangedText,
  buildPasswordResetHtml,
  buildPasswordResetSubject,
  buildPasswordResetText,
  formatInTimeZone,
} from './password-reset-email.js';

describe('formatInTimeZone', () => {
  it('formats timestamps in the requested IANA zone using 24h en-GB', () => {
    const date = new Date('2026-12-07T08:05:00.000Z');
    expect(formatInTimeZone(date, 'Asia/Dhaka')).toBe('7 December 2026 at 14:05 (Asia/Dhaka)');
    expect(formatInTimeZone(date, 'UTC')).toBe('7 December 2026 at 08:05 (UTC)');
  });

  it('formats midnight as 00:xx rather than 24:xx and falls back on bad zones', () => {
    const midnightUtc = new Date('2026-12-07T00:05:00.000Z');
    expect(formatInTimeZone(midnightUtc, 'UTC')).toBe('7 December 2026 at 00:05 (UTC)');
    expect(formatInTimeZone(new Date('2026-12-07T08:05:00.000Z'), 'Mars/Olympus')).toBe(
      '7 December 2026 at 14:05 (Asia/Dhaka)',
    );
  });
});

describe('password reset emails', () => {
  it('renders the reset link email with accessible markup, escaped fields, and exact copy', () => {
    const content = {
      to: 'owner@example.com',
      resetUrl: 'https://shop.example.com/reset-password#tok_123',
      requestedAt: new Date('2026-12-07T08:05:00.000Z'),
      expiresAt: new Date('2026-12-07T09:05:00.000Z'),
      timeZone: 'Asia/Dhaka',
      device: 'Chrome on <Android>',
      ipAddress: '203.0.113.5',
    };

    expect(buildPasswordResetSubject()).toBe('Reset your F Commerce password');

    const text = buildPasswordResetText(content);
    expect(text).toContain('Someone asked to reset the password for your F Commerce account.');
    expect(text).toContain('https://shop.example.com/reset-password#tok_123');
    expect(text).toContain('7 December 2026 at 15:05 (Asia/Dhaka)');
    expect(text).toContain(
      'Requested from Chrome on <Android>, IP 203.0.113.5, on 7 December 2026 at 14:05 (Asia/Dhaka).',
    );
    expect(text).toContain(
      'If you did not ask for this, ignore this email; your password will not change.',
    );
    expect(text).toContain('F Commerce Order desk');

    const html = buildPasswordResetHtml(content);
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('<div lang="en" dir="ltr">');
    expect(html).toContain('<title>Reset your F Commerce password</title>');
    expect(html).toContain('role="presentation"');
    expect(html).toContain('Choose a new password');
    expect(html).toContain('Chrome on &lt;Android&gt;');
    expect(html).not.toContain('Chrome on <Android>');
  });

  it('renders the password changed email with required copy and forgot-password link', () => {
    const content = {
      to: 'owner@example.com',
      changedAt: new Date('2026-12-07T08:15:00.000Z'),
      timeZone: 'America/New_York',
      device: 'Safari on macOS',
      ipAddress: '198.51.100.2',
      forgotPasswordUrl: 'https://shop.example.com/forgot-password',
    };

    expect(buildPasswordChangedSubject()).toBe('Your F Commerce password was changed');

    const text = buildPasswordChangedText(content);
    expect(text).toContain(
      'The password for your F Commerce account was changed on 7 December 2026 at 03:15 (America/New_York) from Safari on macOS, IP 198.51.100.2.',
    );
    expect(text).toContain('Every other signed in device has been signed out.');
    expect(text).toContain(
      'If this was not you, reset your password now at https://shop.example.com/forgot-password and tell the business owner.',
    );
    expect(text).toContain('F Commerce Order desk');

    const html = buildPasswordChangedHtml(content);
    expect(html).toContain('<title>Your F Commerce password was changed</title>');
    expect(html).toContain('href="https://shop.example.com/forgot-password"');
  });

  // Covers AC-4, AC-10: non UTC midnight formatting, all HTML entity escapes,
  // lang/dir wrapper duplication, and unknown device/IP fallbacks.
  it('renders non UTC midnight as 00:xx, escapes all HTML entities, and supports unknown fallbacks', () => {
    const dhakaMidnight = new Date('2026-12-06T18:05:00.000Z');
    expect(formatInTimeZone(dhakaMidnight, 'Asia/Dhaka')).toBe(
      '7 December 2026 at 00:05 (Asia/Dhaka)',
    );

    const resetHtml = buildPasswordResetHtml({
      to: 'owner@example.com',
      resetUrl: 'https://shop.example.com/reset-password#tok&<>"\'1',
      requestedAt: dhakaMidnight,
      expiresAt: new Date('2026-12-06T19:05:00.000Z'),
      timeZone: 'Asia/Dhaka',
      device: 'an unknown device',
      ipAddress: 'an unknown IP address',
    });
    expect(resetHtml).toContain('tok&amp;&lt;&gt;&quot;&#39;1');
    expect(resetHtml).toContain('Requested from an unknown device, IP an unknown IP address');

    const changedHtml = buildPasswordChangedHtml({
      to: 'owner@example.com',
      changedAt: dhakaMidnight,
      timeZone: 'Asia/Dhaka',
      device: 'Bot & "Quotes" <tag> \'single\'',
      ipAddress: 'an unknown IP address',
      forgotPasswordUrl: 'https://shop.example.com/forgot-password?a=1&b="2"',
    });
    expect(changedHtml).toContain('<html lang="en" dir="ltr">');
    expect(changedHtml).toContain('<div lang="en" dir="ltr">');
    expect(changedHtml).toContain('role="presentation"');
    expect(changedHtml).toContain('Bot &amp; &quot;Quotes&quot; &lt;tag&gt; &#39;single&#39;');
    expect(changedHtml).toContain('IP an unknown IP address');
    expect(changedHtml).toContain(
      'https://shop.example.com/forgot-password?a=1&amp;b=&quot;2&quot;',
    );
  });
});
