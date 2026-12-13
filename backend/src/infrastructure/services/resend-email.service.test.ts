import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const send = vi.fn();
  const resendConstructor = vi.fn(function Resend(this: unknown, apiKey: string) {
    void apiKey;
    return { emails: { send } };
  });
  const config: {
    RESEND_API_KEY: string | undefined;
    EMAIL_FROM: string | undefined;
    EMAIL_REPLY_TO: string | undefined;
  } = {
    RESEND_API_KEY: 're_test_12345',
    EMAIL_FROM: undefined,
    EMAIL_REPLY_TO: 'support@example.com',
  };
  return { send, resendConstructor, config };
});

vi.mock('resend', () => ({
  Resend: mocks.resendConstructor,
}));

vi.mock('../config.js', () => ({
  config: mocks.config,
}));

// Covers AC-4, AC-10, AC-14: Resend error sanitisation, sandbox sender fallback,
// idempotency keys, and safe handling of missing keys, error objects, and throws.

describe('resend email service (password reset)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.config.RESEND_API_KEY = 're_test_12345';
    mocks.config.EMAIL_FROM = undefined;
    mocks.config.EMAIL_REPLY_TO = 'support@example.com';
    mocks.send.mockResolvedValue({ data: { id: 'msg-1' }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sanitises provider messages into short non leaking error codes', async () => {
    const { sanitiseEmailError } = await import('./resend-email.service.js');

    expect(sanitiseEmailError(undefined)).toBe('EMAIL_SEND_FAILED');
    expect(sanitiseEmailError('Invalid API key for owner@example.com')).toBe(
      'PROVIDER_UNAUTHORIZED',
    );
    expect(sanitiseEmailError('restricted_api_key')).toBe('PROVIDER_UNAUTHORIZED');
    expect(sanitiseEmailError('missing_api_key')).toBe('PROVIDER_UNAUTHORIZED');
    expect(sanitiseEmailError('validation_error: bad recipient')).toBe('PROVIDER_REJECTED');
    expect(sanitiseEmailError('rate_limit_exceeded')).toBe('PROVIDER_RATE_LIMITED');
    expect(sanitiseEmailError('socket timeout to owner@example.com')).toBe('EMAIL_SEND_FAILED');
  });

  it('returns EMAIL_NOT_CONFIGURED without constructing Resend when key is missing', async () => {
    mocks.config.RESEND_API_KEY = undefined;
    const { isEmailConfigured, sendPasswordResetEmail } = await import('./resend-email.service.js');

    expect(isEmailConfigured()).toBe(false);
    const result = await sendPasswordResetEmail(
      {
        to: 'owner@example.com',
        resetUrl: 'https://shop.example.com/reset-password#tok',
        requestedAt: new Date('2026-12-08T10:00:00.000Z'),
        expiresAt: new Date('2026-12-08T11:00:00.000Z'),
        timeZone: 'Asia/Dhaka',
        device: 'Chrome on Linux',
        ipAddress: '203.0.113.10',
      },
      'password-reset-tok-1',
    );

    expect(result).toEqual({ ok: false, errorCode: 'EMAIL_NOT_CONFIGURED' });
    expect(mocks.resendConstructor).not.toHaveBeenCalled();
  });

  it('sends reset link email with sandbox sender fallback, replyTo, and idempotency key (AC-4, AC-14)', async () => {
    const { isEmailConfigured, sendPasswordResetEmail } = await import('./resend-email.service.js');

    expect(isEmailConfigured()).toBe(true);
    const result = await sendPasswordResetEmail(
      {
        to: 'owner@example.com',
        resetUrl: 'https://shop.example.com/reset-password#tok',
        requestedAt: new Date('2026-12-08T10:00:00.000Z'),
        expiresAt: new Date('2026-12-08T11:00:00.000Z'),
        timeZone: 'Asia/Dhaka',
        device: 'Chrome on Linux',
        ipAddress: '203.0.113.10',
      },
      'password-reset-tok-1',
    );

    expect(result).toEqual({ ok: true });
    expect(mocks.resendConstructor).toHaveBeenCalledWith('re_test_12345');
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'F Commerce <onboarding@resend.dev>',
        to: 'owner@example.com',
        subject: 'Reset your F Commerce password',
        replyTo: 'support@example.com',
      }),
      { idempotencyKey: 'password-reset-tok-1', signal: expect.any(AbortSignal) },
    );
  });

  it('sends password changed email and maps error responses and thrown exceptions cleanly (AC-10, AC-14)', async () => {
    mocks.config.EMAIL_FROM = 'F Commerce <no-reply@example.com>';
    const { sendPasswordChangedEmail, sendPasswordResetEmail } =
      await import('./resend-email.service.js');

    const changedOk = await sendPasswordChangedEmail(
      {
        to: 'owner@example.com',
        changedAt: new Date('2026-12-08T10:15:00.000Z'),
        timeZone: 'Europe/London',
        device: 'Safari on macOS',
        ipAddress: '198.51.100.7',
        forgotPasswordUrl: 'https://shop.example.com/forgot-password',
        replyTo: 'help@example.com',
      },
      'password-changed-tok-1',
    );
    expect(changedOk).toEqual({ ok: true });
    expect(mocks.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: 'F Commerce <no-reply@example.com>',
        subject: 'Your F Commerce password was changed',
        replyTo: 'help@example.com',
      }),
      { idempotencyKey: 'password-changed-tok-1', signal: expect.any(AbortSignal) },
    );

    mocks.send.mockResolvedValueOnce({ error: { message: 'rate_limit_exceeded' } });
    await expect(
      sendPasswordResetEmail(
        {
          to: 'owner@example.com',
          resetUrl: 'https://shop.example.com/reset-password#tok',
          requestedAt: new Date('2026-12-08T10:00:00.000Z'),
          expiresAt: new Date('2026-12-08T11:00:00.000Z'),
          timeZone: 'Asia/Dhaka',
          device: 'Chrome on Linux',
          ipAddress: '203.0.113.10',
        },
        'password-reset-tok-2',
      ),
    ).resolves.toEqual({ ok: false, errorCode: 'PROVIDER_RATE_LIMITED' });

    mocks.send.mockRejectedValueOnce(new Error('validation_error: domain not verified'));
    await expect(
      sendPasswordChangedEmail(
        {
          to: 'owner@example.com',
          changedAt: new Date('2026-12-08T10:15:00.000Z'),
          timeZone: 'Asia/Dhaka',
          device: 'Chrome on Linux',
          ipAddress: '203.0.113.10',
          forgotPasswordUrl: 'https://shop.example.com/forgot-password',
        },
        'password-changed-tok-2',
      ),
    ).resolves.toEqual({ ok: false, errorCode: 'PROVIDER_REJECTED' });
  });

  // Covers AC-14: structured Resend error metadata is classified without message substrings.
  it('classifies structured Resend error objects by name and statusCode even without message keywords (AC-14)', async () => {
    const { sanitiseEmailError, sendPasswordResetEmail } =
      await import('./resend-email.service.js');

    expect(
      sanitiseEmailError({
        name: 'validation_error',
        statusCode: 403,
        message: 'You can only send testing emails to your own email address (owner@example.com).',
      }),
    ).toBe('PROVIDER_REJECTED');
    expect(
      sanitiseEmailError({
        name: 'validation_error',
        statusCode: 422,
        message: 'Invalid `to` field.',
      }),
    ).toBe('PROVIDER_REJECTED');
    expect(
      sanitiseEmailError({
        name: 'invalid_api_key',
        statusCode: 401,
        message: 'API key is invalid',
      }),
    ).toBe('PROVIDER_UNAUTHORIZED');
    expect(
      sanitiseEmailError({
        name: 'restricted_api_key',
        statusCode: 401,
        message: 'This API key is restricted to only send emails.',
      }),
    ).toBe('PROVIDER_UNAUTHORIZED');
    expect(
      sanitiseEmailError({
        name: 'rate_limit_exceeded',
        statusCode: 429,
        message: 'Too many requests.',
      }),
    ).toBe('PROVIDER_RATE_LIMITED');
    expect(
      sanitiseEmailError({
        name: 'internal_server_error',
        statusCode: 500,
        message: 'Internal server error',
      }),
    ).toBe('EMAIL_SEND_FAILED');
    expect(
      sanitiseEmailError({
        name: 'application_error',
        statusCode: null,
        message: 'Unable to fetch data. The request could not be resolved.',
      }),
    ).toBe('EMAIL_SEND_FAILED');

    expect(sanitiseEmailError({ name: 'unrecognized', statusCode: 401, message: 'denied' })).toBe(
      'PROVIDER_UNAUTHORIZED',
    );
    expect(
      sanitiseEmailError({ name: 'unrecognized', statusCode: 429, message: 'slow down' }),
    ).toBe('PROVIDER_RATE_LIMITED');
    expect(
      sanitiseEmailError({ name: 'unrecognized', statusCode: 422, message: 'bad field' }),
    ).toBe('PROVIDER_REJECTED');
    expect(sanitiseEmailError({ name: 'unrecognized', statusCode: 408, message: 'timeout' })).toBe(
      'EMAIL_SEND_FAILED',
    );
    expect(sanitiseEmailError({ name: 'unrecognized', statusCode: 409, message: 'conflict' })).toBe(
      'EMAIL_SEND_FAILED',
    );
    expect(
      sanitiseEmailError({ name: 'unrecognized', statusCode: 503, message: 'unavailable' }),
    ).toBe('EMAIL_SEND_FAILED');

    mocks.send.mockResolvedValueOnce({
      data: null,
      error: {
        name: 'validation_error',
        statusCode: 403,
        message: 'You can only send testing emails to your own email address.',
      },
    });
    await expect(
      sendPasswordResetEmail(
        {
          to: 'owner@example.com',
          resetUrl: 'https://shop.example.com/reset-password#tok',
          requestedAt: new Date('2026-12-08T10:00:00.000Z'),
          expiresAt: new Date('2026-12-08T11:00:00.000Z'),
          timeZone: 'Asia/Dhaka',
          device: 'Chrome on Linux',
          ipAddress: '203.0.113.10',
        },
        'password-reset-tok-structured',
      ),
    ).resolves.toEqual({ ok: false, errorCode: 'PROVIDER_REJECTED' });
  });

  // Covers AC-14: a stalled Resend request aborts and settles as retryable after the bounded deadline.
  it('aborts and settles with EMAIL_SEND_TIMEOUT when Resend hangs past the deadline (AC-14)', async () => {
    vi.useFakeTimers();
    try {
      const { EMAIL_SEND_TIMEOUT_MS, sendInviteEmail, sendPasswordResetEmail } =
        await import('./resend-email.service.js');

      let capturedResetSignal: AbortSignal | undefined;
      mocks.send.mockImplementationOnce((_payload, options?: { signal?: AbortSignal }) => {
        capturedResetSignal = options?.signal;
        return new Promise(() => undefined);
      });

      const resetPromise = sendPasswordResetEmail(
        {
          to: 'owner@example.com',
          resetUrl: 'https://shop.example.com/reset-password#tok',
          requestedAt: new Date('2026-12-08T10:00:00.000Z'),
          expiresAt: new Date('2026-12-08T11:00:00.000Z'),
          timeZone: 'Asia/Dhaka',
          device: 'Chrome on Linux',
          ipAddress: '203.0.113.10',
        },
        'password-reset-tok-hang',
      );

      await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS);
      await expect(resetPromise).resolves.toEqual({
        ok: false,
        errorCode: 'EMAIL_SEND_TIMEOUT',
      });
      expect(capturedResetSignal?.aborted).toBe(true);

      let capturedInviteSignal: AbortSignal | undefined;
      mocks.send.mockImplementationOnce((_payload, options?: { signal?: AbortSignal }) => {
        capturedInviteSignal = options?.signal;
        return new Promise(() => undefined);
      });

      const invitePromise = sendInviteEmail(
        {
          to: 'staff@example.com',
          businessName: 'Maya Threads',
          inviterName: 'Maya Owner',
          role: 'STAFF',
          inviteUrl: 'https://shop.example.com/invite/raw-token',
          expiresAt: new Date('2026-12-09T10:00:00.000Z'),
        },
        'invite-tok-hang',
      );

      await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS);
      await expect(invitePromise).resolves.toEqual({
        ok: false,
        errorCode: 'EMAIL_SEND_TIMEOUT',
      });
      expect(capturedInviteSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('resend email service (contact form, AC-16)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.config.RESEND_API_KEY = 're_test_12345';
    mocks.config.EMAIL_FROM = 'F Commerce <hello@example.com>';
    mocks.config.EMAIL_REPLY_TO = 'default-reply@example.com';
    mocks.send.mockResolvedValue({ data: { id: 'msg-contact-1' }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends to CONTACT_INBOX_EMAIL with visitor replyTo, strips CR/LF headers, and forwards idempotency key (AC-16)', async () => {
    const { sendContactEmail } = await import('./resend-email.service.js');

    const result = await sendContactEmail(
      {
        to: 'support@example.com\r\nBcc: evil@example.com',
        replyTo: 'visitor@example.com\nCc: steal@example.com',
        name: 'Amina\r\nRahman',
        email: 'visitor@example.com',
        phone: '+8801711000111',
        topic: 'SALES',
        message: 'Interested in the Growth tier.',
        receivedAt: '2026-12-12T00:00:00.000Z',
      },
      'contact-message/job-42',
    );

    expect(result).toEqual({ ok: true });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const [payload, options] = mocks.send.mock.calls[0];
    expect(payload.from).toBe('F Commerce <hello@example.com>');
    expect(payload.to).toBe('support@example.com Bcc: evil@example.com');
    expect(payload.replyTo).toBe('visitor@example.com Cc: steal@example.com');
    expect(payload.replyTo).not.toBe('default-reply@example.com');
    expect(payload.subject).toBe('[Contact · Sales] Amina Rahman');
    expect(payload.text).toContain('Interested in the Growth tier.');
    expect(payload.html).toContain('Interested in the Growth tier.');
    expect(options).toEqual({
      idempotencyKey: 'contact-message/job-42',
      signal: expect.any(AbortSignal),
    });
  });
});
