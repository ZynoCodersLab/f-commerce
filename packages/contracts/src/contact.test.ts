import { describe, expect, it } from 'vitest';
import {
  CONTACT_LIMITS,
  CONTACT_TOPIC_LABELS,
  ContactAcceptedResponseSchema,
  ContactErrorCode,
  ContactErrorResponseSchema,
  ContactRequestSchema,
  ContactTopicEnum,
} from './contact.js';

describe('Contact contracts (AC-13, AC-15)', () => {
  const validPayload = {
    name: '  Amina Rahman  ',
    email: '  Amina@Example.COM ',
    phone: '  +880 1711-000111 ',
    topic: 'SALES' as const,
    message: '  We want to move our Facebook shop orders from spreadsheets.  ',
    turnstileToken: 'test-token-123',
  };

  it('trims strings, normalises email, and drops blank phone (AC-13, AC-15)', () => {
    const parsed = ContactRequestSchema.parse({
      ...validPayload,
      phone: '   ',
    });

    expect(parsed).toEqual({
      name: 'Amina Rahman',
      email: 'amina@example.com',
      phone: undefined,
      topic: 'SALES',
      message: 'We want to move our Facebook shop orders from spreadsheets.',
      turnstileToken: 'test-token-123',
      website: undefined,
    });
  });

  it('accepts a valid phone, omitted phone, and empty or populated honeypot website field (AC-13, AC-15)', () => {
    const withHoneypot = ContactRequestSchema.parse({
      ...validPayload,
      website: 'https://spam.example',
    });
    expect(withHoneypot.phone).toBe('+880 1711-000111');
    expect(withHoneypot.website).toBe('https://spam.example');

    const withoutPhone = ContactRequestSchema.parse({
      name: 'Amina',
      email: 'amina@example.com',
      topic: 'SUPPORT',
      message: '0123456789',
      turnstileToken: 't',
      website: '',
    });
    expect(withoutPhone.phone).toBeUndefined();
    expect(withoutPhone.website).toBe('');
  });

  it('rejects missing topic, invalid phone characters, short message, and missing token (AC-13, AC-15)', () => {
    const result = ContactRequestSchema.safeParse({
      name: '   ',
      email: 'not-an-email',
      phone: 'call me @ 555',
      topic: '',
      message: 'too short',
      turnstileToken: '',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      expect(paths).toContain('name');
      expect(paths).toContain('email');
      expect(paths).toContain('phone');
      expect(paths).toContain('topic');
      expect(paths).toContain('message');
      expect(paths).toContain('turnstileToken');
    }
  });

  it('enforces CONTACT_LIMITS length boundaries and rejects non-string phone or overlong fields (AC-13, AC-15)', () => {
    const atMax = ContactRequestSchema.safeParse({
      name: 'A'.repeat(CONTACT_LIMITS.nameMax),
      email: `${'a'.repeat(242)}@example.com`, // 254 chars
      phone: '1'.repeat(CONTACT_LIMITS.phoneMax),
      topic: 'OTHER',
      message: 'M'.repeat(CONTACT_LIMITS.messageMax),
      turnstileToken: 'T'.repeat(CONTACT_LIMITS.turnstileTokenMax),
      website: 'W'.repeat(CONTACT_LIMITS.websiteMax),
    });
    expect(atMax.success).toBe(true);

    const atMin = ContactRequestSchema.safeParse({
      name: 'A',
      email: 'a@b.co',
      topic: 'PARTNERSHIP',
      message: ' 1234567890 ',
      turnstileToken: 't',
    });
    expect(atMin.success).toBe(true);

    const overLimits = ContactRequestSchema.safeParse({
      name: 'A'.repeat(CONTACT_LIMITS.nameMax + 1),
      email: `${'a'.repeat(243)}@example.com`, // 255 chars
      phone: '1'.repeat(CONTACT_LIMITS.phoneMax + 1),
      topic: 'BILLING',
      message: 'M'.repeat(CONTACT_LIMITS.messageMax + 1),
      turnstileToken: 'T'.repeat(CONTACT_LIMITS.turnstileTokenMax + 1),
      website: 'W'.repeat(CONTACT_LIMITS.websiteMax + 1),
    });
    expect(overLimits.success).toBe(false);
    if (!overLimits.success) {
      const paths = overLimits.error.issues.map((issue) => issue.path[0]);
      expect(paths).toEqual(
        expect.arrayContaining([
          'name',
          'email',
          'phone',
          'topic',
          'message',
          'turnstileToken',
          'website',
        ]),
      );
    }

    expect(
      ContactRequestSchema.safeParse({
        ...validPayload,
        message: '  123456789  ',
        turnstileToken: '   ',
      }).success,
    ).toBe(false);

    expect(ContactRequestSchema.safeParse({ ...validPayload, phone: 123 }).success).toBe(false);
    expect(ContactRequestSchema.safeParse({ ...validPayload, phone: null }).success).toBe(false);
    expect(ContactRequestSchema.safeParse({ ...validPayload, email: '   ' }).success).toBe(false);
  });

  it('validates all ContactTopicEnum values and response envelopes (AC-13, AC-15)', () => {
    expect(ContactTopicEnum.options).toEqual(['SALES', 'SUPPORT', 'PARTNERSHIP', 'OTHER']);
    expect(CONTACT_TOPIC_LABELS).toEqual({
      SALES: 'Sales',
      SUPPORT: 'Support',
      PARTNERSHIP: 'Partnership',
      OTHER: 'Other',
    });

    expect(ContactAcceptedResponseSchema.parse({ status: 'accepted' })).toEqual({
      status: 'accepted',
    });
    expect(ContactAcceptedResponseSchema.safeParse({ status: 'queued' }).success).toBe(false);

    for (const code of [
      ContactErrorCode.VALIDATION_ERROR,
      ContactErrorCode.CONTACT_RATE_LIMITED,
      ContactErrorCode.CONTACT_CHALLENGE_FAILED,
      ContactErrorCode.CONTACT_UNAVAILABLE,
    ]) {
      expect(ContactErrorResponseSchema.parse({ error: code, message: 'msg' })).toEqual({
        error: code,
        message: 'msg',
      });
    }

    expect(
      ContactErrorResponseSchema.parse({
        error: ContactErrorCode.VALIDATION_ERROR,
        message: 'Enter your name',
        fields: { name: 'Enter your name' },
      }),
    ).toEqual({
      error: 'VALIDATION_ERROR',
      message: 'Enter your name',
      fields: { name: 'Enter your name' },
    });

    expect(
      ContactErrorResponseSchema.safeParse({ error: 'INTERNAL_ERROR', message: 'msg' }).success,
    ).toBe(false);
  });
});
