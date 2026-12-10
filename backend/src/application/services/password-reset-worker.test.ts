import { afterEach, describe, expect, it, vi } from 'vitest';
import { processPasswordResetJob, type PasswordResetWorkerDeps } from './password-reset-worker.js';
import type { IPasswordResetRepository } from '../../domain/repositories/password-reset.repository.js';
import { EMAIL_NOT_CONFIGURED } from '../../domain/errors.js';
import { hashPasswordResetToken } from '../../domain/password-reset-token.js';

const NOW = new Date('2026-12-07T08:05:00.000Z');
const FUTURE = new Date('2026-12-07T09:05:00.000Z');
const RAW_TOKEN = 'abcDEF0123456789-_abcDEF0123456789-_abcDEF0';
const TOKEN_HASH = hashPasswordResetToken(RAW_TOKEN);

function makeDeps() {
  const repo: { [K in keyof IPasswordResetRepository]: ReturnType<typeof vi.fn> } = {
    findUserEligibilityByEmail: vi.fn(async () => ({
      id: 'user-1',
      email: 'secret-owner@example.com',
      isActive: true,
      hasPassword: true,
    })),
    findUserByIdForNotification: vi.fn(async () => ({
      id: 'user-1',
      email: 'secret-owner@example.com',
    })),
    issueToken: vi.fn(async () => ({
      status: 'ISSUED' as const,
      email: 'secret-owner@example.com',
      token: {
        id: 'tok-id-1',
        userId: 'user-1',
        tokenHash: TOKEN_HASH,
        expiresAt: FUTURE,
        usedAt: null,
        revokedAt: null,
        requestIp: '203.0.113.9',
        requestUserAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/123.0 Mobile Safari/537.36',
        createdAt: NOW,
      },
    })),
    findTokenById: vi.fn(async () => ({
      id: 'tok-id-1',
      userId: 'user-1',
      tokenHash: TOKEN_HASH,
      expiresAt: FUTURE,
      usedAt: null,
      revokedAt: null,
      requestIp: '203.0.113.9',
      requestUserAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/123.0 Mobile Safari/537.36',
      createdAt: NOW,
      userEmail: 'secret-owner@example.com',
      userIsActive: true,
      userHasPassword: true,
    })),
    findTokenByHash: vi.fn(),
    confirmReset: vi.fn(),
    findPrimaryTimeZone: vi.fn(async () => 'Asia/Dhaka'),
  };

  const sendResetLink = vi.fn(async () => ({
    ok: true as boolean,
    errorCode: undefined as string | undefined,
  }));
  const sendPasswordChanged = vi.fn(async () => ({
    ok: true as boolean,
    errorCode: undefined as string | undefined,
  }));

  const deps: PasswordResetWorkerDeps = {
    passwordResetRepository: repo as unknown as IPasswordResetRepository,
    sendResetLink,
    sendPasswordChanged,
    emailReplyTo: 'support@example.com',
    buildResetUrl: (token) => `https://shop.example.com/reset-password#${token}`,
    buildForgotPasswordUrl: () => 'https://shop.example.com/forgot-password',
    isJobApproved: vi.fn(async () => true),
    generateToken: () => RAW_TOKEN,
    now: () => NOW,
  };

  return { deps, repo, sendResetLink, sendPasswordChanged };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('processPasswordResetJob', () => {
  it.each([
    ['NO_ACCOUNT', null],
    [
      'INACTIVE',
      { id: 'u-inactive', email: 'secret-owner@example.com', isActive: false, hasPassword: true },
    ],
    [
      'NO_PASSWORD',
      { id: 'u-nopw', email: 'secret-owner@example.com', isActive: true, hasPassword: false },
    ],
  ] as const)(
    'skips ineligible %s without issuing or sending, and never logs email',
    async (reason, user) => {
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const { deps, repo, sendResetLink } = makeDeps();
      repo.findUserEligibilityByEmail.mockResolvedValueOnce(user);

      const outcome = await processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: '203.0.113.9',
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
        },
        1,
        vi.fn(),
      );

      expect(outcome).toEqual({ outcome: 'SKIPPED', reason });
      expect(repo.issueToken).not.toHaveBeenCalled();
      expect(sendResetLink).not.toHaveBeenCalled();
      const logged = infoSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(logged).toContain(`"reason":"${reason}"`);
      expect(logged).not.toContain('secret-owner@example.com');
    },
  );

  it('issues once, saves tokenId via callback, and reuses link & idempotency key on retry (AC-14)', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps, repo, sendResetLink } = makeDeps();
    const saveIssuedToken = vi.fn(async () => undefined);

    sendResetLink.mockResolvedValueOnce({ ok: false, errorCode: 'PROVIDER_RATE_LIMITED' });
    const first = await processPasswordResetJob(
      deps,
      {
        kind: 'RESET_LINK',
        email: 'secret-owner@example.com',
        requestIp: '203.0.113.9',
        requestUserAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/123.0 Mobile Safari/537.36',
        requestedAt: NOW.toISOString(),
      },
      1,
      saveIssuedToken,
    );

    expect(first).toEqual({ outcome: 'RETRY', reason: 'PROVIDER_RATE_LIMITED' });
    expect(saveIssuedToken).toHaveBeenCalledWith('tok-id-1', RAW_TOKEN);
    expect(sendResetLink).toHaveBeenCalledWith(
      expect.objectContaining({
        device: 'Chrome on Android',
        timeZone: 'Asia/Dhaka',
        ipAddress: '203.0.113.9',
        resetUrl: `https://shop.example.com/reset-password#${RAW_TOKEN}`,
      }),
      'password-reset-tok-id-1',
    );

    sendResetLink.mockResolvedValueOnce({ ok: true, errorCode: undefined });
    const second = await processPasswordResetJob(
      deps,
      {
        kind: 'RESET_LINK',
        email: 'secret-owner@example.com',
        requestIp: '203.0.113.9',
        requestUserAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/123.0 Mobile Safari/537.36',
        requestedAt: NOW.toISOString(),
        tokenId: 'tok-id-1',
        token: RAW_TOKEN,
      },
      2,
      saveIssuedToken,
    );

    expect(second).toEqual({ outcome: 'SENT' });
    expect(repo.issueToken).toHaveBeenCalledTimes(1);
    expect(sendResetLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ resetUrl: `https://shop.example.com/reset-password#${RAW_TOKEN}` }),
      'password-reset-tok-id-1',
    );

    const allLogs = [...infoSpy.mock.calls, ...warnSpy.mock.calls]
      .map((c) => String(c[0]))
      .join('\n');
    expect(allLogs).not.toContain('secret-owner@example.com');
    expect(allLogs).not.toContain(RAW_TOKEN);
    expect(allLogs).not.toContain(TOKEN_HASH);
  });

  it('issues a fresh token on attempt 2 if attempt 1 crashed before saveIssuedToken', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { deps, repo } = makeDeps();
    const saveIssuedToken = vi.fn(async () => undefined);

    const outcome = await processPasswordResetJob(
      deps,
      {
        kind: 'RESET_LINK',
        email: 'secret-owner@example.com',
        requestIp: null,
        requestUserAgent: null,
        requestedAt: NOW.toISOString(),
      },
      2,
      saveIssuedToken,
    );

    expect(outcome).toEqual({ outcome: 'SENT' });
    expect(repo.issueToken).toHaveBeenCalledTimes(1);
    expect(saveIssuedToken).toHaveBeenCalledWith('tok-id-1', RAW_TOKEN);
  });

  it('does not send for a revoked, used, or expired token on retry (AC-14)', async () => {
    const { deps, repo, sendResetLink } = makeDeps();
    const cases: readonly [
      string,
      Partial<{ revokedAt: Date | null; usedAt: Date | null; expiresAt: Date }>,
    ][] = [
      ['REVOKED', { revokedAt: NOW }],
      ['USED', { usedAt: NOW }],
      ['EXPIRED', { expiresAt: new Date(NOW.getTime() - 1000) }],
    ];
    for (const [label, patch] of cases) {
      repo.findTokenById.mockResolvedValueOnce({
        id: 'tok-id-1',
        userId: 'user-1',
        tokenHash: TOKEN_HASH,
        expiresAt: FUTURE,
        usedAt: null,
        revokedAt: null,
        requestIp: null,
        requestUserAgent: null,
        createdAt: NOW,
        userEmail: 'secret-owner@example.com',
        userIsActive: true,
        userHasPassword: true,
        ...patch,
      });

      const outcome = await processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        2,
        vi.fn(),
      );
      expect(outcome).toEqual({ outcome: 'IGNORED', reason: label });
    }
    expect(sendResetLink).not.toHaveBeenCalled();
  });

  it('ends permanently at once on EMAIL_NOT_CONFIGURED (AC-14)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps, sendResetLink } = makeDeps();
    sendResetLink.mockResolvedValueOnce({ ok: false, errorCode: EMAIL_NOT_CONFIGURED });

    const outcome = await processPasswordResetJob(
      deps,
      {
        kind: 'RESET_LINK',
        email: 'secret-owner@example.com',
        requestIp: null,
        requestUserAgent: null,
        requestedAt: NOW.toISOString(),
        tokenId: 'tok-id-1',
        token: RAW_TOKEN,
      },
      1,
      vi.fn(),
    );

    expect(outcome).toEqual({ outcome: 'FAILED', reason: EMAIL_NOT_CONFIGURED });
  });

  it('sends PASSWORD_CHANGED email with idempotency key and device/timezone detail (AC-10)', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { deps, sendPasswordChanged, repo } = makeDeps();
    repo.findPrimaryTimeZone.mockResolvedValueOnce('Europe/London');

    const outcome = await processPasswordResetJob(
      deps,
      {
        kind: 'PASSWORD_CHANGED',
        userId: 'user-1',
        tokenId: 'tok-id-1',
        changedAt: NOW.toISOString(),
        ip: '198.51.100.7',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
      },
      1,
      vi.fn(),
    );

    expect(outcome).toEqual({ outcome: 'SENT' });
    expect(sendPasswordChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'secret-owner@example.com',
        timeZone: 'Europe/London',
        device: 'Safari on macOS',
        ipAddress: '198.51.100.7',
        forgotPasswordUrl: 'https://shop.example.com/forgot-password',
      }),
      'password-changed-tok-id-1',
    );
  });

  // Covers AC-3: worker normalises padded mixed case email before lookup.
  it('normalises padded mixed case email before checking eligibility (AC-3)', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { deps, repo } = makeDeps();

    const outcome = await processPasswordResetJob(
      deps,
      {
        kind: 'RESET_LINK',
        email: '  Secret-Owner@Example.COM  ',
        requestIp: null,
        requestUserAgent: null,
        requestedAt: NOW.toISOString(),
      },
      1,
      vi.fn(async () => undefined),
    );

    expect(outcome).toEqual({ outcome: 'SENT' });
    expect(repo.findUserEligibilityByEmail).toHaveBeenCalledWith('secret-owner@example.com');
  });

  // Covers AC-3, AC-16: transactional eligibility race inside issueToken skips safely.
  it.each(['NO_ACCOUNT', 'INACTIVE', 'NO_PASSWORD'] as const)(
    'skips safely when issueToken returns %s without calling saveIssuedToken or sending email',
    async (reason) => {
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const { deps, repo, sendResetLink } = makeDeps();
      const saveIssuedToken = vi.fn(async () => undefined);
      repo.issueToken.mockResolvedValueOnce({ status: 'SKIPPED', reason });

      const outcome = await processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
        },
        1,
        saveIssuedToken,
      );

      expect(outcome).toEqual({ outcome: 'SKIPPED', reason });
      expect(saveIssuedToken).not.toHaveBeenCalled();
      expect(sendResetLink).not.toHaveBeenCalled();
      const log = JSON.parse(String(infoSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
      expect(log.reason).toBe(reason);
      if (reason === 'NO_ACCOUNT') {
        expect(log.userId).toBeUndefined();
      } else {
        expect(log.userId).toBe('user-1');
      }
    },
  );

  // Covers AC-3, AC-14: missing row, tampered raw token, or newly ineligible user stops retry cleanly.
  it('ignores TOKEN_MISSING and TOKEN_MISMATCH and skips newly inactive or passwordless users on retry', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { deps, repo, sendResetLink } = makeDeps();

    repo.findTokenById.mockResolvedValueOnce(null);
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        2,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'IGNORED', reason: 'TOKEN_MISSING' });

    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: 'B'.repeat(43),
        },
        2,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'IGNORED', reason: 'TOKEN_MISMATCH' });

    repo.findTokenById.mockResolvedValueOnce({
      id: 'tok-id-1',
      userId: 'user-1',
      tokenHash: TOKEN_HASH,
      expiresAt: FUTURE,
      usedAt: null,
      revokedAt: null,
      requestIp: null,
      requestUserAgent: null,
      createdAt: NOW,
      userEmail: 'secret-owner@example.com',
      userIsActive: false,
      userHasPassword: true,
    });
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        2,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'SKIPPED', reason: 'INACTIVE' });

    repo.findTokenById.mockResolvedValueOnce({
      id: 'tok-id-1',
      userId: 'user-1',
      tokenHash: TOKEN_HASH,
      expiresAt: FUTURE,
      usedAt: null,
      revokedAt: null,
      requestIp: null,
      requestUserAgent: null,
      createdAt: NOW,
      userEmail: 'secret-owner@example.com',
      userIsActive: true,
      userHasPassword: false,
    });
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        2,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'SKIPPED', reason: 'NO_PASSWORD' });

    expect(sendResetLink).not.toHaveBeenCalled();
  });

  // Covers AC-4, AC-14, AC-16: permanent errors, attempt 4 cap, null fallbacks, and catch logging.
  it('stops on permanent provider errors, stops retrying at attempt 4, uses unknown fallbacks, and logs unexpected errors safely', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps, repo, sendResetLink } = makeDeps();

    for (const errorCode of ['PROVIDER_UNAUTHORIZED', 'PROVIDER_REJECTED']) {
      sendResetLink.mockResolvedValueOnce({ ok: false, errorCode });
      await expect(
        processPasswordResetJob(
          deps,
          {
            kind: 'RESET_LINK',
            email: 'secret-owner@example.com',
            requestIp: null,
            requestUserAgent: null,
            requestedAt: NOW.toISOString(),
            tokenId: 'tok-id-1',
            token: RAW_TOKEN,
          },
          1,
          vi.fn(),
        ),
      ).resolves.toEqual({ outcome: 'FAILED', reason: errorCode });
    }

    sendResetLink.mockResolvedValueOnce({ ok: false, errorCode: 'EMAIL_SEND_TIMEOUT' });
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        1,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'RETRY', reason: 'EMAIL_SEND_TIMEOUT' });
    expect(
      warnSpy.mock.calls.some(([line]) => {
        const parsed = JSON.parse(String(line)) as Record<string, unknown>;
        return (
          parsed.event === 'password_reset.send_failed' &&
          parsed.errorCode === 'EMAIL_SEND_TIMEOUT' &&
          parsed.attempt === 1
        );
      }),
    ).toBe(true);

    repo.findTokenById.mockResolvedValueOnce({
      id: 'tok-id-1',
      userId: 'user-1',
      tokenHash: TOKEN_HASH,
      expiresAt: FUTURE,
      usedAt: null,
      revokedAt: null,
      requestIp: null,
      requestUserAgent: null,
      createdAt: NOW,
      userEmail: 'secret-owner@example.com',
      userIsActive: true,
      userHasPassword: true,
    });
    sendResetLink.mockResolvedValueOnce({ ok: false, errorCode: 'PROVIDER_RATE_LIMITED' });
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        4,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'FAILED', reason: 'PROVIDER_RATE_LIMITED' });
    expect(sendResetLink).toHaveBeenLastCalledWith(
      expect.objectContaining({
        device: 'an unknown device',
        ipAddress: 'an unknown IP address',
      }),
      'password-reset-tok-id-1',
    );

    repo.findTokenById.mockRejectedValueOnce(
      new Error('DB connection lost for secret-owner@example.com'),
    );
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: null,
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
          tokenId: 'tok-id-1',
          token: RAW_TOKEN,
        },
        1,
        vi.fn(),
      ),
    ).rejects.toThrow('DB connection lost');

    const warnings = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(warnings).not.toContain('secret-owner@example.com');
    expect(warnings).not.toContain(RAW_TOKEN);
    expect(warnings).not.toContain(TOKEN_HASH);
  });

  // Covers AC-10, AC-14, AC-16: PASSWORD_CHANGED missing account, retries, permanent failures, and fallbacks.
  it('handles PASSWORD_CHANGED missing user, unknown fallbacks, retries, and permanent provider errors', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps, repo, sendPasswordChanged } = makeDeps();

    repo.findUserByIdForNotification.mockResolvedValueOnce(null);
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'PASSWORD_CHANGED',
          userId: 'missing-user',
          tokenId: 'tok-id-1',
          changedAt: NOW.toISOString(),
          ip: null,
          userAgent: null,
        },
        1,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'IGNORED', reason: 'NO_ACCOUNT' });

    sendPasswordChanged.mockResolvedValueOnce({ ok: false, errorCode: 'PROVIDER_RATE_LIMITED' });
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'PASSWORD_CHANGED',
          userId: 'user-1',
          tokenId: 'tok-id-1',
          changedAt: NOW.toISOString(),
          ip: null,
          userAgent: null,
        },
        1,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'RETRY', reason: 'PROVIDER_RATE_LIMITED' });
    expect(sendPasswordChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({
        device: 'an unknown device',
        ipAddress: 'an unknown IP address',
      }),
      'password-changed-tok-id-1',
    );

    sendPasswordChanged.mockResolvedValueOnce({ ok: false, errorCode: 'PROVIDER_RATE_LIMITED' });
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'PASSWORD_CHANGED',
          userId: 'user-1',
          tokenId: 'tok-id-1',
          changedAt: NOW.toISOString(),
          ip: null,
          userAgent: null,
        },
        4,
        vi.fn(),
      ),
    ).resolves.toEqual({ outcome: 'FAILED', reason: 'PROVIDER_RATE_LIMITED' });

    for (const errorCode of [EMAIL_NOT_CONFIGURED, 'PROVIDER_UNAUTHORIZED', 'PROVIDER_REJECTED']) {
      sendPasswordChanged.mockResolvedValueOnce({ ok: false, errorCode });
      await expect(
        processPasswordResetJob(
          deps,
          {
            kind: 'PASSWORD_CHANGED',
            userId: 'user-1',
            tokenId: 'tok-id-1',
            changedAt: NOW.toISOString(),
            ip: null,
            userAgent: null,
          },
          1,
          vi.fn(),
        ),
      ).resolves.toEqual({ outcome: 'FAILED', reason: errorCode });
    }

    const warnings = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(warnings).not.toContain('secret-owner@example.com');
  });

  it('ignores RESET_LINK jobs when not approved before issueToken or before sendResetLink, and retries if approval lookup fails (AC-12)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps, repo, sendResetLink } = makeDeps();
    const saveIssuedToken = vi.fn(async () => undefined);

    deps.isJobApproved = vi.fn(async () => false);
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: '203.0.113.9',
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
        },
        1,
        saveIssuedToken,
        'password-reset-late-1',
      ),
    ).resolves.toEqual({ outcome: 'IGNORED', reason: 'UNAPPROVED' });
    expect(repo.findUserEligibilityByEmail).not.toHaveBeenCalled();
    expect(repo.issueToken).not.toHaveBeenCalled();
    expect(sendResetLink).not.toHaveBeenCalled();

    // Also re-check approval right before sending if an approval expired or was cleared mid-issue.
    deps.isJobApproved = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: '203.0.113.9',
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
        },
        1,
        saveIssuedToken,
        'password-reset-late-2',
      ),
    ).resolves.toEqual({ outcome: 'IGNORED', reason: 'UNAPPROVED' });
    expect(sendResetLink).not.toHaveBeenCalled();

    // A Redis read error while verifying approval throws so BullMQ retries instead of sending unverified.
    deps.isJobApproved = vi.fn().mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(
      processPasswordResetJob(
        deps,
        {
          kind: 'RESET_LINK',
          email: 'secret-owner@example.com',
          requestIp: '203.0.113.9',
          requestUserAgent: null,
          requestedAt: NOW.toISOString(),
        },
        1,
        saveIssuedToken,
        'password-reset-late-3',
      ),
    ).rejects.toThrow('ECONNRESET');
    expect(sendResetLink).not.toHaveBeenCalled();
    const warnings = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(warnings).not.toContain('secret-owner@example.com');
  });

  it('ignores RESET_LINK when issueToken returns STALE without saving or logging skipped (AC-12)', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { deps, repo, sendResetLink } = makeDeps();
    const saveIssuedToken = vi.fn(async () => undefined);
    repo.issueToken.mockResolvedValueOnce({ status: 'STALE' });

    const outcome = await processPasswordResetJob(
      deps,
      {
        kind: 'RESET_LINK',
        email: 'secret-owner@example.com',
        requestIp: '203.0.113.9',
        requestUserAgent: null,
        requestedAt: NOW.toISOString(),
      },
      1,
      saveIssuedToken,
    );

    expect(outcome).toEqual({ outcome: 'IGNORED', reason: 'STALE_REQUEST' });
    expect(saveIssuedToken).not.toHaveBeenCalled();
    expect(sendResetLink).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
  });
});
