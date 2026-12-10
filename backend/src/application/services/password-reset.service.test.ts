import bcrypt from 'bcrypt';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  IPasswordResetRepository,
  PasswordResetTokenWithUser,
} from '../../domain/repositories/password-reset.repository.js';
import { hashPasswordResetToken } from '../../domain/password-reset-token.js';
import { PasswordResetService } from './password-reset.service.js';

// Covers AC-5, AC-6, AC-7, AC-8, AC-10, AC-16: verify pre checks, confirm atomic reset,
// bcrypt cost 10 hashing, and safe warning when PASSWORD_CHANGED enqueue fails.

const NOW = new Date('2026-12-08T10:00:00.000Z');
const FUTURE = new Date('2026-12-08T11:00:00.000Z');
const PAST = new Date('2026-12-08T09:59:59.000Z');
const RAW_TOKEN = 'abcDEF0123456789-_abcDEF0123456789-_abcDEF0';
const TOKEN_HASH = hashPasswordResetToken(RAW_TOKEN);

function makeRecord(
  overrides: Partial<PasswordResetTokenWithUser> = {},
): PasswordResetTokenWithUser {
  return {
    id: 'tok-1',
    userId: 'user-1',
    tokenHash: TOKEN_HASH,
    expiresAt: FUTURE,
    usedAt: null,
    revokedAt: null,
    requestIp: '203.0.113.10',
    requestUserAgent: 'Firefox/124.0',
    createdAt: NOW,
    userEmail: 'owner@example.com',
    userIsActive: true,
    userHasPassword: true,
    ...overrides,
  };
}

function makeDeps() {
  const repository: { [K in keyof IPasswordResetRepository]: ReturnType<typeof vi.fn> } = {
    findUserEligibilityByEmail: vi.fn(),
    findUserByIdForNotification: vi.fn(),
    issueToken: vi.fn(),
    findTokenById: vi.fn(),
    findTokenByHash: vi.fn(async () => makeRecord()),
    confirmReset: vi.fn(async () => ({
      ok: true as const,
      userId: 'user-1',
      tokenId: 'tok-1',
      changedAt: NOW,
    })),
    findPrimaryTimeZone: vi.fn(),
  };

  const enqueuePasswordChanged = vi.fn(async () => true);

  const service = new PasswordResetService({
    passwordResetRepository: repository as unknown as IPasswordResetRepository,
    enqueuePasswordChanged,
    now: () => NOW,
  });

  return { service, repository, enqueuePasswordChanged };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PasswordResetService', () => {
  it('hashes raw tokens before verifying and returns email and expiresAt for live tokens (AC-7)', async () => {
    const { service, repository } = makeDeps();

    const result = await service.verify(RAW_TOKEN);

    expect(repository.findTokenByHash).toHaveBeenCalledWith(TOKEN_HASH);
    expect(result).toEqual({
      ok: true,
      data: {
        email: 'owner@example.com',
        expiresAt: FUTURE.toISOString(),
      },
    });
  });

  it('returns NOT_FOUND with no ids when verify finds no token row (AC-7)', async () => {
    const { service, repository } = makeDeps();
    repository.findTokenByHash.mockResolvedValueOnce(null);

    const result = await service.verify(RAW_TOKEN);

    expect(result).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it.each<[string, Partial<PasswordResetTokenWithUser>]>([
    ['USED', { usedAt: NOW }],
    ['REVOKED', { revokedAt: NOW }],
    ['EXPIRED', { expiresAt: PAST }],
    ['EXPIRED', { expiresAt: NOW }],
    ['INACTIVE', { userIsActive: false }],
    ['NO_PASSWORD', { userHasPassword: false }],
  ])(
    'rejects %s token states on verify and confirm without touching password (AC-5, AC-6, AC-7)',
    async (reason, patch) => {
      const { service, repository, enqueuePasswordChanged } = makeDeps();
      repository.findTokenByHash.mockResolvedValue(makeRecord(patch));

      const verifyResult = await service.verify(RAW_TOKEN);
      const confirmResult = await service.confirm({
        token: RAW_TOKEN,
        password: 'new-password-123',
        ip: '203.0.113.10',
        userAgent: 'Firefox/124.0',
      });

      expect(verifyResult).toEqual({
        ok: false,
        userId: 'user-1',
        tokenId: 'tok-1',
        reason,
      });
      expect(confirmResult).toEqual({
        ok: false,
        userId: 'user-1',
        tokenId: 'tok-1',
        reason,
      });
      expect(repository.confirmReset).not.toHaveBeenCalled();
      expect(enqueuePasswordChanged).not.toHaveBeenCalled();
    },
  );

  it('rejects confirm on NOT_FOUND without calling confirmReset (AC-7)', async () => {
    const { service, repository, enqueuePasswordChanged } = makeDeps();
    repository.findTokenByHash.mockResolvedValueOnce(null);

    const result = await service.confirm({
      token: RAW_TOKEN,
      password: 'new-password-123',
      ip: null,
      userAgent: null,
    });

    expect(result).toEqual({ ok: false, reason: 'NOT_FOUND' });
    expect(repository.confirmReset).not.toHaveBeenCalled();
    expect(enqueuePasswordChanged).not.toHaveBeenCalled();
  });

  it.each(['TOKEN_NOT_LIVE', 'INELIGIBLE'] as const)(
    'returns %s without queuing notification when confirmReset loses a race (AC-6, AC-8)',
    async (reason) => {
      const { service, repository, enqueuePasswordChanged } = makeDeps();
      repository.confirmReset.mockResolvedValueOnce({ ok: false, reason });

      const result = await service.confirm({
        token: RAW_TOKEN,
        password: 'new-password-123',
        ip: '203.0.113.10',
        userAgent: null,
      });

      expect(result).toEqual({
        ok: false,
        userId: 'user-1',
        tokenId: 'tok-1',
        reason,
      });
      expect(enqueuePasswordChanged).not.toHaveBeenCalled();
    },
  );

  it('hashes the new password with bcrypt cost 10 and queues PASSWORD_CHANGED after commit (AC-8, AC-10)', async () => {
    const { service, repository, enqueuePasswordChanged } = makeDeps();

    const result = await service.confirm({
      token: RAW_TOKEN,
      password: 'brand-new-password-123',
      ip: '198.51.100.7',
      userAgent: 'Safari/605.1.15',
    });

    expect(result).toEqual({ ok: true, userId: 'user-1', tokenId: 'tok-1' });
    expect(repository.confirmReset).toHaveBeenCalledTimes(1);
    const confirmInput = repository.confirmReset.mock.calls[0]?.[0] as {
      tokenId: string;
      userId: string;
      newPasswordHash: string;
    };
    expect(confirmInput.tokenId).toBe('tok-1');
    expect(confirmInput.userId).toBe('user-1');
    expect(confirmInput.newPasswordHash).toMatch(/^\$2[aby]\$10\$/);
    await expect(
      bcrypt.compare('brand-new-password-123', confirmInput.newPasswordHash),
    ).resolves.toBe(true);

    expect(enqueuePasswordChanged).toHaveBeenCalledWith({
      kind: 'PASSWORD_CHANGED',
      userId: 'user-1',
      tokenId: 'tok-1',
      changedAt: NOW.toISOString(),
      ip: '198.51.100.7',
      userAgent: 'Safari/605.1.15',
    });
  });

  it('succeeds and logs a safe warning when enqueuePasswordChanged returns false or throws (AC-10, AC-16)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { service, enqueuePasswordChanged } = makeDeps();

    enqueuePasswordChanged.mockResolvedValueOnce(false);
    const resFalse = await service.confirm({
      token: RAW_TOKEN,
      password: 'brand-new-password-123',
      ip: null,
      userAgent: null,
    });
    expect(resFalse).toEqual({ ok: true, userId: 'user-1', tokenId: 'tok-1' });

    enqueuePasswordChanged.mockRejectedValueOnce(new Error('Redis connection dropped'));
    const resThrow = await service.confirm({
      token: RAW_TOKEN,
      password: 'brand-new-password-456',
      ip: null,
      userAgent: null,
    });
    expect(resThrow).toEqual({ ok: true, userId: 'user-1', tokenId: 'tok-1' });

    expect(warnSpy).toHaveBeenCalledTimes(2);
    for (const call of warnSpy.mock.calls) {
      const line = String(call[0]);
      expect(line).not.toContain('owner@example.com');
      expect(line).not.toContain(RAW_TOKEN);
      expect(line).not.toContain('brand-new-password');
      expect(JSON.parse(line)).toEqual({
        event: 'password_reset.send_failed',
        at: NOW.toISOString(),
        userId: 'user-1',
        tokenId: 'tok-1',
        reason: 'PASSWORD_CHANGED_QUEUE_UNAVAILABLE',
        errorCode: 'PASSWORD_RESET_UNAVAILABLE',
      });
    }
  });
});
