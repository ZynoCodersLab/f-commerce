import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuth } from './auth-client';
import {
  GENERIC_RESET_ERROR_MESSAGE,
  INVALID_LINK_ERROR_MESSAGE,
  PasswordResetApiError,
  RATE_LIMITED_ERROR_MESSAGE,
  UNAVAILABLE_ERROR_MESSAGE,
  confirmPasswordReset,
  readResetTokenFromHash,
  requestPasswordReset,
  verifyPasswordResetToken,
} from './password-reset-client';

// Covers AC-1, AC-7, AC-8, AC-11, AC-12, AC-15: unauthenticated reset client
// calls never attach bearer or tenant headers and map API failures accurately.

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('password-reset-client', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends POST JSON with credentials include and omits auth headers even when signed in', async () => {
    setAuth({ accessToken: 'stale-jwt', businessId: 'biz-1' });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(202, { message: 'Accepted copy' }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          email: 'owner@example.com',
          expiresAt: '2026-12-08T11:00:00.000Z',
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { success: true }));

    await expect(requestPasswordReset('owner@example.com')).resolves.toEqual({
      message: 'Accepted copy',
    });
    await expect(verifyPasswordResetToken('A'.repeat(43))).resolves.toEqual({
      email: 'owner@example.com',
      expiresAt: '2026-12-08T11:00:00.000Z',
    });
    await expect(confirmPasswordReset('A'.repeat(43), 'new-password-123')).resolves.toBeUndefined();

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy.mock.calls.map((c) => c[0])).toEqual([
      '/api/auth/password-reset/request',
      '/api/auth/password-reset/verify',
      '/api/auth/password-reset/confirm',
    ]);
    for (const [, init] of fetchSpy.mock.calls) {
      expect(init?.method).toBe('POST');
      expect(init?.credentials).toBe('include');
      const headers = init?.headers as Record<string, string>;
      expect(headers['Content-Type']).toBe('application/json');
      expect(headers.Authorization).toBeUndefined();
      expect(headers['x-business-id']).toBeUndefined();
    }
  });

  it('falls back to default message when request 202 payload omits message or JSON', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(202, {}))
      .mockResolvedValueOnce(new Response('not-json', { status: 202 }));

    await expect(requestPasswordReset('owner@example.com')).resolves.toEqual({
      message: 'If an account exists for this email, we sent a link.',
    });
    await expect(requestPasswordReset('owner@example.com')).resolves.toEqual({
      message: 'If an account exists for this email, we sent a link.',
    });
  });

  it('maps 429, 503, 400 RESET_LINK_INVALID, 400 VALIDATION_ERROR, 500, and network throws cleanly', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('bad', { status: 429 }))
      .mockResolvedValueOnce(new Response('bad', { status: 503 }))
      .mockResolvedValueOnce(jsonResponse(400, { error: 'RESET_LINK_INVALID' }))
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: 'VALIDATION_ERROR',
          message: 'Password issue',
          fields: { password: '  Password must be at least 8 characters  ', blank: '   ', num: 1 },
        }),
      )
      .mockResolvedValueOnce(jsonResponse(500, { error: 'INTERNAL_ERROR', message: 'Internal' }))
      .mockRejectedValueOnce(new Error('offline'));

    await expect(requestPasswordReset('owner@example.com')).rejects.toMatchObject({
      name: 'PasswordResetApiError',
      status: 429,
      code: 'RATE_LIMITED',
      message: RATE_LIMITED_ERROR_MESSAGE,
    });

    await expect(requestPasswordReset('owner@example.com')).rejects.toMatchObject({
      status: 503,
      code: 'PASSWORD_RESET_UNAVAILABLE',
      message: UNAVAILABLE_ERROR_MESSAGE,
    });

    await expect(verifyPasswordResetToken('A'.repeat(43))).rejects.toMatchObject({
      status: 400,
      code: 'RESET_LINK_INVALID',
      message: INVALID_LINK_ERROR_MESSAGE,
    });

    await expect(confirmPasswordReset('A'.repeat(43), 'short')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Password issue',
      fields: { password: 'Password must be at least 8 characters' },
    });

    await expect(confirmPasswordReset('A'.repeat(43), 'long-enough-123')).rejects.toMatchObject({
      status: 500,
      code: 'SERVER_ERROR',
      message: GENERIC_RESET_ERROR_MESSAGE,
    });

    await expect(requestPasswordReset('owner@example.com')).rejects.toEqual(
      new PasswordResetApiError(0, 'NETWORK_ERROR', GENERIC_RESET_ERROR_MESSAGE),
    );
  });

  it('rejects malformed 200 payloads from verify with SERVER_ERROR', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(200, { email: 'owner@example.com', expiresAt: 'invalid' }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { expiresAt: '2026-12-08T11:00:00.000Z' }));

    await expect(verifyPasswordResetToken('A'.repeat(43))).rejects.toMatchObject({
      status: 200,
      code: 'SERVER_ERROR',
      message: GENERIC_RESET_ERROR_MESSAGE,
    });
    await expect(verifyPasswordResetToken('A'.repeat(43))).rejects.toMatchObject({
      status: 200,
      code: 'SERVER_ERROR',
      message: GENERIC_RESET_ERROR_MESSAGE,
    });
  });

  // Covers AC-5, AC-7: URL fragments preserve whitespace instead of trimming.
  it('reads valid fragment tokens and rejects whitespace-padded or malformed hashes (AC-5, AC-7)', () => {
    const validToken = 'abcDEF0123456789-_abcDEF0123456789-_abcDEF0';
    expect(readResetTokenFromHash(`#${validToken}`)).toBe(validToken);
    expect(readResetTokenFromHash(`# ${validToken} `)).toBeNull();
    expect(readResetTokenFromHash(`#\t${validToken}\n`)).toBeNull();
    expect(readResetTokenFromHash(`#%20${validToken}`)).toBeNull();
    expect(readResetTokenFromHash('')).toBeNull();
    expect(readResetTokenFromHash('#')).toBeNull();
    expect(readResetTokenFromHash(validToken)).toBeNull();
  });
});
