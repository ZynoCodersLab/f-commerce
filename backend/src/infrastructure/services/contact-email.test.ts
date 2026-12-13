import { describe, expect, it } from 'vitest';
import {
  buildContactHtml,
  buildContactSubject,
  buildContactText,
  sanitiseEmailHeaderValue,
} from './contact-email.js';

describe('contact email builders', () => {
  it('builds a header-safe subject with CR/LF stripped and name capped at 80 chars (AC-16)', () => {
    const longName = `${'A'.repeat(90)}\r\nBcc: attacker@evil.test`;
    const subject = buildContactSubject({
      to: 'support@example.com',
      replyTo: 'visitor@example.com',
      name: longName,
      email: 'visitor@example.com',
      phone: null,
      topic: 'SALES',
      message: 'Need help setting up orders.',
      receivedAt: '2026-12-11T04:00:00.000Z',
    });

    expect(subject).toBe(`[Contact · Sales] ${'A'.repeat(80)}`);
    expect(subject).not.toMatch(/[\r\n]/);
    expect(sanitiseEmailHeaderValue('user@example.com\r\nBcc: evil@example.com')).toBe(
      'user@example.com Bcc: evil@example.com',
    );
  });

  it('escapes HTML and shows "not given" when phone is null (AC-16)', () => {
    const content = {
      to: 'support@example.com',
      replyTo: 'visitor@example.com',
      name: 'Nadia <script>alert(1)</script>',
      email: 'visitor@example.com',
      phone: null,
      topic: 'SUPPORT' as const,
      message: 'Line 1\n<b>Bold & "quoted"</b>',
      receivedAt: '2026-12-11T04:00:00.000Z',
    };

    const text = buildContactText(content);
    expect(text).toContain('Phone / WhatsApp: not given');
    expect(text).toContain('Topic: Support');
    expect(text).toContain('Received (UTC): 2026-12-11T04:00:00.000Z');

    const html = buildContactHtml(content);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('not given');
    expect(html).toContain('Line 1<br>&lt;b&gt;Bold &amp; &quot;quoted&quot;&lt;/b&gt;');
  });

  it('renders populated phone, turns whitespace-only phone into not given, escapes single quotes and CRLF newlines, and covers remaining topics (AC-16)', () => {
    const content = {
      to: 'support@example.com',
      replyTo: 'visitor+tag@example.com',
      name: "O'Connor",
      email: 'visitor+tag@example.com',
      phone: '+880 1711-000111',
      topic: 'PARTNERSHIP' as const,
      message: "Line 1\r\nIt's urgent & <critical>",
      receivedAt: '2026-12-11T04:00:00.000Z',
    };

    const text = buildContactText(content);
    expect(text).toContain("Name: O'Connor");
    expect(text).toContain('Email: visitor+tag@example.com');
    expect(text).toContain('Phone / WhatsApp: +880 1711-000111');
    expect(text).toContain('Topic: Partnership');
    expect(text).toContain("It's urgent & <critical>");

    const html = buildContactHtml(content);
    expect(html).toContain('O&#39;Connor');
    expect(html).toContain('+880 1711-000111');
    expect(html).toContain('Line 1<br>It&#39;s urgent &amp; &lt;critical&gt;');

    const blankPhoneText = buildContactText({
      ...content,
      phone: '   ',
      topic: 'OTHER',
    });
    expect(blankPhoneText).toContain('Phone / WhatsApp: not given');
    expect(blankPhoneText).toContain('Topic: Other');
  });
});
