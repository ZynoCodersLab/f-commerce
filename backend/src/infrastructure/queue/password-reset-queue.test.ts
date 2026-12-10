import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processPasswordResetJob } from '../../application/services/password-reset-worker.js';
import type { IPasswordResetRepository } from '../../domain/repositories/password-reset.repository.js';

const mocks = vi.hoisted(() => {
  const add = vi.fn();
  const closeQueue = vi.fn(() => Promise.resolve());
  const quit = vi.fn(() => Promise.resolve());
  const time = vi.fn();
  const evalScript = vi.fn();
  const del = vi.fn<(key: string) => Promise<number>>(() => Promise.resolve(1));
  return { add, closeQueue, quit, time, evalScript, del };
});

// BullMQ Queue is constructed with `new`, so use a regular function rather than an arrow.
vi.mock('bullmq', () => ({
  Queue: vi.fn(function Queue() {
    return { add: mocks.add, close: mocks.closeQueue };
  }),
}));

vi.mock('./redis-connection.js', () => ({
  createRedisConnection: vi.fn(function createRedisConnection() {
    return { quit: mocks.quit, time: mocks.time, eval: mocks.evalScript, del: mocks.del };
  }),
}));

import {
  APPROVAL_REPLY_BUFFER_MS,
  APPROVED_RESET_JOB_TTL_SECONDS,
  APPROVE_RESET_JOB_LUA,
  ENQUEUE_TIMEOUT_MS,
  PASSWORD_CHANGED_JOB_NAME,
  PASSWORD_RESET_JOB_BACKOFF_MS,
  RESET_LINK_JOB_NAME,
  RESET_LINK_STAGING_DELAY_MS,
  approvedResetJobKey,
  closePasswordResetQueue,
  enqueuePasswordChangedEmail,
  enqueuePasswordResetLink,
  isPasswordResetJobApproved,
  passwordChangedJobOptions,
  resetLinkJobOptions,
} from './password-reset-queue.js';

// Covers AC-4, AC-10, AC-12, AC-14: bounded 2s enqueue with fail-closed
// staging delay + Redis TIME-checked Lua approval for RESET_LINK, retention for
// PASSWORD_CHANGED, and 4 attempts at 1/2/4 minutes.

function createFakeApprovalRedis(clockSkewMs = 0) {
  const store = new Map<string, string>();
  const redisNowMs = () => Date.now() + clockSkewMs;

  const time = vi.fn(async () => {
    const now = redisNowMs();
    return [String(Math.floor(now / 1_000)), String((now % 1_000) * 1_000)];
  });

  const evalScript = vi.fn(
    async (
      script: string,
      numKeys: number,
      key: string,
      deadlineStr: string,
      ttlStr: string,
    ): Promise<number> => {
      expect(script).toBe(APPROVE_RESET_JOB_LUA);
      expect(numKeys).toBe(1);
      expect(Number(ttlStr)).toBe(APPROVED_RESET_JOB_TTL_SECONDS);
      if (redisNowMs() <= Number(deadlineStr)) {
        store.set(key, '1');
        return 1;
      }
      return 0;
    },
  );

  const del = vi.fn(async (key: string) => (store.delete(key) ? 1 : 0));
  const exists = vi.fn(async (key: string) => (store.has(key) ? 1 : 0));

  return { store, time, evalScript, del, exists };
}

const RESET_JOB = {
  kind: 'RESET_LINK' as const,
  email: 'owner@example.com',
  requestIp: '203.0.113.1',
  requestUserAgent: 'Firefox/124.0',
  requestedAt: '2026-12-08T10:00:00.000Z',
};

const CHANGED_JOB = {
  kind: 'PASSWORD_CHANGED' as const,
  userId: 'user-1',
  tokenId: 'tok-id-1',
  changedAt: '2026-12-08T10:05:00.000Z',
  ip: '203.0.113.1',
  userAgent: 'Firefox/124.0',
};

describe('password reset queue', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00.000Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const defaultRedis = createFakeApprovalRedis();
    mocks.time.mockImplementation(defaultRedis.time);
    mocks.evalScript.mockImplementation(defaultRedis.evalScript);
    mocks.del.mockImplementation(defaultRedis.del);
  });

  afterEach(async () => {
    await closePasswordResetQueue();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('pins job options at 4 attempts (1, 2, 4 minutes), staging delay, random reset jobId, and tokenId changed jobId (AC-4, AC-10, AC-12, AC-14)', () => {
    const firstReset = resetLinkJobOptions();
    const secondReset = resetLinkJobOptions();
    expect(firstReset.attempts).toBe(4);
    expect(firstReset.backoff).toEqual({
      type: 'exponential',
      delay: PASSWORD_RESET_JOB_BACKOFF_MS,
    });
    expect(PASSWORD_RESET_JOB_BACKOFF_MS).toBe(60_000);
    expect(firstReset.delay).toBe(RESET_LINK_STAGING_DELAY_MS);
    expect(RESET_LINK_STAGING_DELAY_MS).toBe(10_000);
    expect(firstReset.removeOnComplete).toBe(true);
    expect(firstReset.removeOnFail).toBe(true);
    expect(firstReset.jobId).toMatch(/^password-reset-/);
    expect(firstReset.jobId).not.toBe(secondReset.jobId);
    expect(firstReset.jobId).not.toContain('owner@example.com');

    const changed = passwordChangedJobOptions('tok-id-1');
    expect(changed.attempts).toBe(4);
    expect(changed.backoff).toEqual({ type: 'exponential', delay: PASSWORD_RESET_JOB_BACKOFF_MS });
    expect(changed.removeOnComplete).toBe(true);
    expect(changed.removeOnFail).toBe(true);
    expect(changed.jobId).toBe('password-changed-tok-id-1');
  });

  it('stages RESET_LINK, writes atomic approval key with +5h Redis clock skew within 2s, promotes the job, and closes cleanly on shutdown', async () => {
    const skewedRedis = createFakeApprovalRedis(5 * 60 * 60 * 1_000);
    mocks.time.mockImplementation(skewedRedis.time);
    mocks.evalScript.mockImplementation(skewedRedis.evalScript);

    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    mocks.add.mockResolvedValueOnce({ promote, remove });

    await expect(enqueuePasswordResetLink(RESET_JOB)).resolves.toBe(true);
    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    expect(passedJobId).toMatch(/^password-reset-/);
    expect(mocks.add).toHaveBeenCalledWith(
      RESET_LINK_JOB_NAME,
      RESET_JOB,
      expect.objectContaining({
        attempts: 4,
        delay: RESET_LINK_STAGING_DELAY_MS,
        removeOnComplete: true,
        removeOnFail: true,
      }),
    );
    expect(skewedRedis.time).toHaveBeenCalledTimes(1);
    const expectedRedisDeadlineMs =
      Date.now() + 5 * 60 * 60 * 1_000 + ENQUEUE_TIMEOUT_MS - APPROVAL_REPLY_BUFFER_MS;
    expect(skewedRedis.evalScript).toHaveBeenCalledWith(
      APPROVE_RESET_JOB_LUA,
      1,
      approvedResetJobKey(passedJobId!),
      String(expectedRedisDeadlineMs),
      String(APPROVED_RESET_JOB_TTL_SECONDS),
    );
    await expect(isPasswordResetJobApproved(skewedRedis, passedJobId)).resolves.toBe(true);
    expect(promote).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();

    await closePasswordResetQueue();
    expect(mocks.closeQueue).toHaveBeenCalledTimes(1);
    expect(mocks.quit).toHaveBeenCalledTimes(1);
  });

  it('returns false immediately without running approval Lua when RESET_LINK enqueue rejects', async () => {
    mocks.add.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(enqueuePasswordResetLink(RESET_JOB)).resolves.toBe(false);
    expect(mocks.evalScript).not.toHaveBeenCalled();
  });

  it('times out after 2s without running approval Lua, removes late RESET_LINK jobs, and logs remove failures (AC-12)', async () => {
    let resolveAdd: (job: {
      promote: () => Promise<void>;
      remove: () => Promise<void>;
    }) => void = () => undefined;
    mocks.add.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAdd = resolve;
      }),
    );
    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('Job could not be removed because it is locked by another worker'),
      );

    const pending = enqueuePasswordResetLink(RESET_JOB);
    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(pending).resolves.toBe(false);
    expect(mocks.evalScript).not.toHaveBeenCalled();
    expect(promote).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();

    resolveAdd({ promote, remove });
    await vi.advanceTimersByTimeAsync(0);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(promote).not.toHaveBeenCalled();
    expect(mocks.evalScript).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('remove-late-job'),
      'Job could not be removed because it is locked by another worker',
    );

    const fakeRedis = {
      exists: vi.fn(async (key: string) => (key === approvedResetJobKey(passedJobId!) ? 0 : 1)),
    };
    await expect(isPasswordResetJobApproved(fakeRedis, passedJobId)).resolves.toBe(false);
    await expect(isPasswordResetJobApproved(fakeRedis, 'password-reset-other')).resolves.toBe(true);
    await expect(isPasswordResetJobApproved(fakeRedis, undefined)).resolves.toBe(false);
  });

  it('swallows a late rejection on RESET_LINK timeout without unhandled rejections', async () => {
    let rejectAdd: (err: Error) => void = () => undefined;
    mocks.add.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectAdd = reject;
      }),
    );

    const pending = enqueuePasswordResetLink(RESET_JOB);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBe(false);

    rejectAdd(new Error('Redis stayed offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.evalScript).not.toHaveBeenCalled();
  });

  it('fails closed without invoking approval Lua when add finishes past the reply buffer cutoff (AC-12)', async () => {
    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    mocks.add.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ promote, remove }), 1_800);
        }),
    );

    const pending = enqueuePasswordResetLink(RESET_JOB);
    await vi.advanceTimersByTimeAsync(1_800);

    await expect(pending).resolves.toBe(false);
    expect(mocks.evalScript).not.toHaveBeenCalled();
    expect(mocks.del).not.toHaveBeenCalled();
    expect(promote).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('fails closed when Redis approval Lua rejects late execution before API timeout without unnecessary DEL (AC-12)', async () => {
    const fakeRedis = createFakeApprovalRedis();
    mocks.time.mockImplementation(fakeRedis.time);
    mocks.evalScript.mockImplementationOnce(async () => 0);
    mocks.del.mockImplementation(fakeRedis.del);

    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    mocks.add.mockResolvedValueOnce({ promote, remove });

    await expect(enqueuePasswordResetLink(RESET_JOB)).resolves.toBe(false);
    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    expect(fakeRedis.del).not.toHaveBeenCalled();
    expect(promote).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
    await expect(isPasswordResetJobApproved(fakeRedis, passedJobId)).resolves.toBe(false);
  });

  it('fails closed, runs fallback DEL, logs cleanup errors, and removes staged job when Redis approval Lua rejects (AC-12)', async () => {
    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi
      .fn()
      .mockRejectedValueOnce(new Error('Could not remove job while worker locked it'));
    mocks.add.mockResolvedValueOnce({ promote, remove });
    mocks.evalScript.mockRejectedValueOnce(
      new Error('READONLY You can not write against a read only replica'),
    );
    mocks.del.mockRejectedValueOnce(new Error('READONLY on DEL'));

    await expect(enqueuePasswordResetLink(RESET_JOB)).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(0);

    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    expect(promote).not.toHaveBeenCalled();
    expect(mocks.del).toHaveBeenCalledWith(approvedResetJobKey(passedJobId!));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('del-approval'),
      'READONLY on DEL',
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('remove-staged-job'),
      'Could not remove job while worker locked it',
    );
  });

  it('queues PASSWORD_CHANGED by tokenId and keeps late jobs after timeout (AC-10)', async () => {
    mocks.add.mockResolvedValueOnce({ promote: vi.fn(), remove: vi.fn() });
    await expect(enqueuePasswordChangedEmail(CHANGED_JOB)).resolves.toBe(true);
    expect(mocks.add).toHaveBeenLastCalledWith(
      PASSWORD_CHANGED_JOB_NAME,
      CHANGED_JOB,
      passwordChangedJobOptions('tok-id-1'),
    );

    let resolveLate: (job: { remove: () => Promise<void> }) => void = () => undefined;
    mocks.add.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveLate = resolve;
      }),
    );
    const remove = vi.fn().mockResolvedValue(undefined);

    const timedOut = enqueuePasswordChangedEmail(CHANGED_JOB);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(timedOut).resolves.toBe(false);

    resolveLate({ remove });
    await vi.advanceTimersByTimeAsync(0);
    expect(remove).not.toHaveBeenCalled();

    let rejectLate: (err: Error) => void = () => undefined;
    mocks.add.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectLate = reject;
      }),
    );
    const rejectedLate = enqueuePasswordChangedEmail(CHANGED_JOB);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(rejectedLate).resolves.toBe(false);
    rejectLate(new Error('Late failure'));
    await vi.advanceTimersByTimeAsync(0);
  });

  it('ignores late approval when worker runs after 503 timeout before delayed or failing cleanup completes (AC-12)', async () => {
    const fakeRedis = createFakeApprovalRedis(3 * 60 * 60 * 1_000);
    mocks.time.mockImplementation(fakeRedis.time);

    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi
      .fn()
      .mockRejectedValue(
        new Error('Job could not be removed because it is locked by another worker'),
      );
    mocks.add.mockResolvedValueOnce({ promote, remove });

    let luaReturnValue: number | undefined;
    mocks.evalScript.mockImplementationOnce(
      (script: string, numKeys: number, key: string, deadlineStr: string, ttlStr: string) =>
        new Promise((resolve) => {
          setTimeout(async () => {
            luaReturnValue = await fakeRedis.evalScript(script, numKeys, key, deadlineStr, ttlStr);
            resolve(luaReturnValue);
          }, 2_500);
        }),
    );
    mocks.del.mockRejectedValue(
      new Error('READONLY You can not write against a read only replica'),
    );

    const pending = enqueuePasswordResetLink(RESET_JOB);
    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    expect(passedJobId).toBeDefined();

    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('del-approval'),
      'READONLY You can not write against a read only replica',
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('remove-staged-job'),
      'Job could not be removed because it is locked by another worker',
    );

    // Late Lua approval arrives at 2500ms on Redis recovery before delayed DEL finishes.
    await vi.advanceTimersByTimeAsync(500);
    expect(luaReturnValue).toBe(0);

    const passwordResetRepository: IPasswordResetRepository = {
      findUserEligibilityByEmail: vi.fn().mockResolvedValue({
        id: 'user-1',
        email: 'owner@example.com',
        isActive: true,
        hasPassword: true,
      }),
      findUserByIdForNotification: vi.fn().mockResolvedValue(null),
      issueToken: vi.fn().mockResolvedValue({
        status: 'ISSUED',
        email: 'owner@example.com',
        token: {
          id: 'tok-1',
          userId: 'user-1',
          tokenHash: 'hash-1',
          expiresAt: new Date('2026-12-08T11:00:00.000Z'),
          usedAt: null,
          revokedAt: null,
          requestIp: '203.0.113.1',
          requestUserAgent: 'Firefox/124.0',
          createdAt: new Date('2026-12-08T10:00:00.000Z'),
        },
      }),
      findTokenById: vi.fn().mockResolvedValue({
        id: 'tok-1',
        userId: 'user-1',
        tokenHash: 'hash-1',
        expiresAt: new Date('2026-12-08T11:00:00.000Z'),
        usedAt: null,
        revokedAt: null,
        requestIp: '203.0.113.1',
        requestUserAgent: 'Firefox/124.0',
        createdAt: new Date('2026-12-08T10:00:00.000Z'),
        userEmail: 'owner@example.com',
        userIsActive: true,
        userHasPassword: true,
      }),
      findTokenByHash: vi.fn().mockResolvedValue(null),
      confirmReset: vi.fn().mockResolvedValue({ ok: false, reason: 'TOKEN_NOT_LIVE' }),
      findPrimaryTimeZone: vi.fn().mockResolvedValue('Asia/Dhaka'),
    };
    const sendResetLink = vi.fn().mockResolvedValue({ ok: true });

    const outcome = await processPasswordResetJob(
      {
        passwordResetRepository,
        sendResetLink,
        sendPasswordChanged: vi.fn().mockResolvedValue({ ok: true }),
        emailReplyTo: undefined,
        buildResetUrl: (token) => `https://app.example.com/reset-password#${token}`,
        buildForgotPasswordUrl: () => 'https://app.example.com/forgot-password',
        isJobApproved: (id) => isPasswordResetJobApproved(fakeRedis, id),
        generateToken: () => 'raw-token',
        hashToken: () => 'hash-1',
        now: () => new Date('2026-12-08T10:00:10.000Z'),
      },
      RESET_JOB,
      1,
      vi.fn().mockResolvedValue(undefined),
      passedJobId,
    );

    expect(outcome).toEqual({ outcome: 'IGNORED', reason: 'UNAPPROVED' });
    expect(passwordResetRepository.findUserEligibilityByEmail).not.toHaveBeenCalled();
    expect(passwordResetRepository.issueToken).not.toHaveBeenCalled();
    expect(sendResetLink).not.toHaveBeenCalled();
  });
});
