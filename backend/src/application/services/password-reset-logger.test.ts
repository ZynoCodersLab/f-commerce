import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  logPasswordResetEvent,
  type PasswordResetLogEvent,
  type PasswordResetLogFields,
} from './password-reset-logger.js';

// Covers AC-16: structured single line JSON logging with a strict six key allow list.

const FIXED_NOW = new Date('2026-12-08T10:15:30.000Z');

describe('logPasswordResetEvent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<PasswordResetLogEvent>([
    'password_reset.requested',
    'password_reset.skipped',
    'password_reset.sent',
    'password_reset.rejected',
    'password_reset.completed',
  ])('writes single line JSON via console.info for %s', (event) => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    logPasswordResetEvent(event, { userId: 'user-1', reason: 'NO_ACCOUNT' }, FIXED_NOW);

    expect(warnSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(infoSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(parsed).toEqual({
      event,
      at: FIXED_NOW.toISOString(),
      userId: 'user-1',
      reason: 'NO_ACCOUNT',
    });
  });

  it('writes single line JSON via console.warn for password_reset.send_failed', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    logPasswordResetEvent(
      'password_reset.send_failed',
      {
        userId: 'user-1',
        tokenId: 'tok-1',
        attempt: 2,
        errorCode: 'PROVIDER_RATE_LIMITED',
      },
      FIXED_NOW,
    );

    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warnSpy.mock.calls[0]?.[0]))).toEqual({
      event: 'password_reset.send_failed',
      at: FIXED_NOW.toISOString(),
      userId: 'user-1',
      tokenId: 'tok-1',
      attempt: 2,
      errorCode: 'PROVIDER_RATE_LIMITED',
    });
  });

  it('includes only allowed defined keys and drops extra secret properties at runtime', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    const polluted = {
      userId: 'user-9',
      tokenId: undefined,
      reason: 'EXPIRED',
      endpoint: 'confirm',
      attempt: 1,
      errorCode: 'RESET_LINK_INVALID',
      email: 'secret@example.com',
      token: 'raw-secret-token',
      tokenHash: 'hash-secret',
      password: 'plain-password',
      jobData: { token: 'nested-secret' },
    } as unknown as PasswordResetLogFields;

    logPasswordResetEvent('password_reset.rejected', polluted, FIXED_NOW);

    const line = String(infoSpy.mock.calls[0]?.[0]);
    expect(line).not.toContain('\n');
    expect(line).not.toContain('secret@example.com');
    expect(line).not.toContain('raw-secret-token');
    expect(line).not.toContain('hash-secret');
    expect(line).not.toContain('plain-password');
    expect(line).not.toContain('nested-secret');

    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      'at',
      'attempt',
      'endpoint',
      'errorCode',
      'event',
      'reason',
      'userId',
    ]);
    expect(parsed.tokenId).toBeUndefined();
  });
});
