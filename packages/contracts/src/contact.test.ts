import { describe, expect, it } from 'vitest';
import {
  CONTACT_TOPIC_LABELS,
  ContactAcceptedResponseSchema,
  ContactErrorCode,
  ContactErrorResponseSchema,
  ContactRequestSchema,
} from './contact.js';

describe('Contact contracts', () => {
  const validPayload = {
    name: '  Amina Rahman  ',
    email: '  Amina@Example.COM ',
    phone: '  +880 1711-000111 ',
    topic: 'SALES' as const,
    message: '  We want to move our Facebook shop orders from spreadsheets.  ',
    turnstileToken: 'test-token-123',
  };

  it('trims strings, normalises email, and drops blank phone', () => {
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

  it('accepts a valid phone and a populated honeypot website field', () => {
    const parsed = ContactRequestSchema.parse({
      ...validPayload,
      website: 'https://spam.example',
    });

    expect(parsed.phone).toBe('+880 1711-000111');
    expect(parsed.website).toBe('https://spam.example');
  });

  it('rejects missing topic, invalid phone characters, short message, and missing token', () => {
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

  it('exposes topic labels and validates response envelopes', () => {
    expect(CONTACT_TOPIC_LABELS).toEqual({
      SALES: 'Sales',
      SUPPORT: 'Support',
      PARTNERSHIP: 'Partnership',
      OTHER: 'Other',
    });

    expect(ContactAcceptedResponseSchema.parse({ status: 'accepted' })).toEqual({
      status: 'accepted',
    });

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
  });
});
