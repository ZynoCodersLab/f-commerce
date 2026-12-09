import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const add = vi.fn();
  const closeQueue = vi.fn(() => Promise.resolve());
  const quit = vi.fn(() => Promise.resolve());
  const set = vi.fn(() => Promise.resolve('OK'));
  const del = vi.fn(() => Promise.resolve(1));
  return { add, closeQueue, quit, set, del };
});

// BullMQ Queue is constructed with `new`, so use a regular function rather than an arrow.
vi.mock('bullmq', () => ({
  Queue: vi.fn(function Queue() {
    return { add: mocks.add, close: mocks.closeQueue };
  }),
}));

vi.mock('./redis-connection.js', () => ({
  createRedisConnection: vi.fn(function createRedisConnection() {
    return { quit: mocks.quit, set: mocks.set, del: mocks.del };
  }),
}));

import {
  APPROVED_RESET_JOB_TTL_SECONDS,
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
// staging delay + Redis approval key for RESET_LINK, retention for
// PASSWORD_CHANGED, and 4 attempts at 1/2/4 minutes.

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
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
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

  it('stages RESET_LINK, writes approval key within 2s, promotes the job, and closes cleanly on shutdown', async () => {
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
    expect(mocks.set).toHaveBeenCalledWith(
      approvedResetJobKey(passedJobId!),
      '1',
      'EX',
      APPROVED_RESET_JOB_TTL_SECONDS,
    );
    expect(promote).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();

    await closePasswordResetQueue();
    expect(mocks.closeQueue).toHaveBeenCalledTimes(1);
    expect(mocks.quit).toHaveBeenCalledTimes(1);
  });

  it('returns false immediately without writing approval when RESET_LINK enqueue rejects', async () => {
    mocks.add.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(enqueuePasswordResetLink(RESET_JOB)).resolves.toBe(false);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('times out after 2s without writing approval, and removes late RESET_LINK jobs even if remove rejects (AC-12)', async () => {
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
    expect(mocks.set).not.toHaveBeenCalled();
    expect(promote).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();

    resolveAdd({ promote, remove });
    await vi.advanceTimersByTimeAsync(0);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(promote).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();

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
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('fails closed and removes staged job when writing the Redis approval key rejects (AC-12)', async () => {
    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi
      .fn()
      .mockRejectedValueOnce(new Error('Could not remove job while worker locked it'));
    mocks.add.mockResolvedValueOnce({ promote, remove });
    mocks.set.mockRejectedValueOnce(
      new Error('READONLY You can not write against a read only replica'),
    );

    await expect(enqueuePasswordResetLink(RESET_JOB)).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(0);

    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    expect(promote).not.toHaveBeenCalled();
    expect(mocks.del).toHaveBeenCalledWith(approvedResetJobKey(passedJobId!));
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('fails closed, deletes late approval writes, and removes staged job when Redis approval times out (AC-12)', async () => {
    const promote = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    mocks.add.mockResolvedValueOnce({ promote, remove });

    let resolveSet: (value: string) => void = () => undefined;
    mocks.set.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSet = resolve;
      }),
    );

    const pending = enqueuePasswordResetLink(RESET_JOB);
    const passedJobId = (mocks.add.mock.calls[0]?.[2] as { jobId?: string } | undefined)?.jobId;
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(pending).resolves.toBe(false);
    expect(promote).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(mocks.del).toHaveBeenCalledWith(approvedResetJobKey(passedJobId!));

    resolveSet('OK');
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.del).toHaveBeenCalledTimes(2);
    expect(promote).not.toHaveBeenCalled();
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
});
