import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const add = vi.fn();
  const closeQueue = vi.fn(() => Promise.resolve());
  const quit = vi.fn(() => Promise.resolve());
  const time = vi.fn();
  const evalScript = vi.fn();
  const del = vi.fn<(key: string) => Promise<number>>(() => Promise.resolve(1));
  return { add, closeQueue, quit, time, evalScript, del };
});

vi.mock('bullmq', async (importOriginal) => {
  const actual = await importOriginal<typeof import('bullmq')>();
  return {
    ...actual,
    Queue: vi.fn(function Queue() {
      return { add: mocks.add, close: mocks.closeQueue };
    }),
  };
});

vi.mock('./redis-connection.js', () => ({
  createRedisConnection: vi.fn(function createRedisConnection() {
    return { quit: mocks.quit, time: mocks.time, eval: mocks.evalScript, del: mocks.del };
  }),
}));

import {
  APPROVED_CONTACT_FAILED_TTL_SECONDS,
  APPROVE_CONTACT_JOB_LUA,
  CONTACT_ENQUEUE_TIMEOUT_MS,
  CONTACT_FAILED_JOB_AGE_SECONDS,
  CONTACT_JOB_BACKOFF_MS,
  CONTACT_JOB_NAME,
  CONTACT_STAGING_DELAY_MS,
  approvedContactJobKey,
  clearContactJobApproval,
  closeContactQueue,
  contactEmailJobOptions,
  enqueueContactEmail,
  expireFailedContactJobApproval,
  isContactJobApproved,
} from './contact-queue.js';

const SAMPLE_JOB = {
  name: 'Mina',
  email: 'mina@example.com',
  phone: null,
  topic: 'SALES' as const,
  message: 'Looking for an order desk for our social shop.',
  receivedAt: '2026-12-11T05:00:00.000Z',
};

describe('contact queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T05:00:00.000Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    mocks.time.mockImplementation(async () => {
      const now = Date.now();
      return [String(Math.floor(now / 1_000)), String((now % 1_000) * 1_000)];
    });
    mocks.evalScript.mockResolvedValue(1);
    mocks.del.mockResolvedValue(1);
  });

  afterEach(async () => {
    await closeContactQueue();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('configures 5 attempts, 60s exponential backoff, removeOnComplete, and 7 day failed retention (AC-16)', () => {
    const opts = contactEmailJobOptions('contact-fixed');
    expect(opts).toEqual({
      attempts: 5,
      backoff: { type: 'exponential', delay: CONTACT_JOB_BACKOFF_MS },
      delay: CONTACT_STAGING_DELAY_MS,
      removeOnComplete: true,
      removeOnFail: { age: CONTACT_FAILED_JOB_AGE_SECONDS },
      jobId: 'contact-fixed',
    });
    expect(CONTACT_FAILED_JOB_AGE_SECONDS).toBe(604_800);
  });

  it('approves and promotes a staged contact job within the 2s budget (AC-15)', async () => {
    const promote = vi.fn(() => Promise.resolve());
    const remove = vi.fn(() => Promise.resolve());
    mocks.add.mockResolvedValue({ promote, remove });

    const result = await enqueueContactEmail(SAMPLE_JOB);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.jobId).toMatch(/^contact-/);
      expect(mocks.add).toHaveBeenCalledWith(
        CONTACT_JOB_NAME,
        SAMPLE_JOB,
        expect.objectContaining({ jobId: result.jobId, delay: CONTACT_STAGING_DELAY_MS }),
      );
      expect(mocks.evalScript).toHaveBeenCalledWith(
        APPROVE_CONTACT_JOB_LUA,
        1,
        approvedContactJobKey(result.jobId),
        expect.any(String),
      );
    }
    expect(promote).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
  });

  it('fails closed and removes staged job when Redis rejects approval or times out (AC-15)', async () => {
    const promote = vi.fn(() => Promise.resolve());
    const remove = vi.fn(() => Promise.resolve());
    mocks.add.mockResolvedValue({ promote, remove });
    mocks.evalScript.mockResolvedValue(0);

    const rejected = await enqueueContactEmail(SAMPLE_JOB);
    expect(rejected).toEqual({ ok: false });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(promote).not.toHaveBeenCalled();

    // Timeout case
    mocks.add.mockImplementation(() => new Promise(() => undefined));
    const pending = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(CONTACT_ENQUEUE_TIMEOUT_MS + 10);
    expect(await pending).toEqual({ ok: false });

    expect(await isContactJobApproved({ exists: vi.fn().mockResolvedValue(1) }, 'contact-1')).toBe(
      true,
    );
    expect(await isContactJobApproved({ exists: vi.fn().mockResolvedValue(0) }, 'contact-1')).toBe(
      false,
    );
    expect(await isContactJobApproved({ exists: vi.fn() }, undefined)).toBe(false);
  });

  it('uses unique random jobIds, handles Redis clock skew, and exposes bullMqContactEmailQueue (AC-15, AC-16, AC-18)', async () => {
    const promote = vi.fn(() => Promise.resolve());
    const remove = vi.fn(() => Promise.resolve());
    mocks.add.mockResolvedValue({ promote, remove });

    // Redis clock is 5 hours ahead of API clock.
    const fiveHoursMs = 5 * 60 * 60 * 1000;
    mocks.time.mockImplementation(async () => {
      const shifted = Date.now() + fiveHoursMs;
      return [String(Math.floor(shifted / 1_000)), String((shifted % 1_000) * 1_000)];
    });

    const first = await enqueueContactEmail(SAMPLE_JOB);
    const second = await enqueueContactEmail(SAMPLE_JOB);

    expect(first.ok && second.ok && first.jobId !== second.jobId).toBe(true);
    if (first.ok) {
      expect(first.jobId).not.toContain('mina');
      expect(mocks.evalScript).toHaveBeenCalledWith(
        APPROVE_CONTACT_JOB_LUA,
        1,
        approvedContactJobKey(first.jobId),
        String(Date.now() + fiveHoursMs + (CONTACT_ENQUEUE_TIMEOUT_MS - 250)),
      );
    }

    await closeContactQueue();
    expect(mocks.closeQueue).toHaveBeenCalled();
    expect(mocks.quit).toHaveBeenCalled();

    const { bullMqContactEmailQueue } = await import('./contact-queue.js');
    const viaPort = await bullMqContactEmailQueue.enqueue(SAMPLE_JOB);
    expect(viaPort.ok).toBe(true);
  });

  it('fails closed on immediate add error, reply buffer cutoff, invalid TIME reply, and eval failure without leaking PII (AC-15, AC-18)', async () => {
    // 1. Immediate queue.add rejection skips evalScript and logs no PII.
    mocks.add.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await enqueueContactEmail(SAMPLE_JOB)).toEqual({ ok: false });
    expect(mocks.evalScript).not.toHaveBeenCalled();

    // 2. Reply buffer cutoff: add resolves past 1750ms -> throws before evalScript, removes staged job.
    const removePastBuffer = vi.fn(() => Promise.resolve());
    mocks.add.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ promote: vi.fn(), remove: removePastBuffer }), 1_800);
        }),
    );
    const pastBufferPromise = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(1_850);
    expect(await pastBufferPromise).toEqual({ ok: false });
    expect(mocks.evalScript).not.toHaveBeenCalled();
    expect(removePastBuffer).toHaveBeenCalledTimes(1);

    // 3. evalScript rejects -> cleans up approvalKey and removes staged job.
    const removeOnEvalError = vi.fn(() => Promise.resolve());
    mocks.add.mockResolvedValueOnce({ promote: vi.fn(), remove: removeOnEvalError });
    mocks.evalScript.mockRejectedValueOnce(new Error('READONLY'));
    expect(await enqueueContactEmail(SAMPLE_JOB)).toEqual({ ok: false });
    expect(mocks.del).toHaveBeenCalledTimes(1);
    expect(removeOnEvalError).toHaveBeenCalledTimes(1);

    // 4. Late add resolution after 2s timeout removes late job.
    const lateRemove = vi.fn(() => Promise.resolve());
    mocks.add.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ promote: vi.fn(), remove: lateRemove }), 2_200);
        }),
    );
    const latePromise = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(CONTACT_ENQUEUE_TIMEOUT_MS + 10);
    expect(await latePromise).toEqual({ ok: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(lateRemove).toHaveBeenCalledTimes(1);

    // 5. Invalid Redis TIME reply fails closed.
    mocks.time.mockResolvedValueOnce(['bad-time'] as unknown as string[]);
    mocks.add.mockResolvedValueOnce({ promote: vi.fn(), remove: vi.fn(() => Promise.resolve()) });
    expect(await enqueueContactEmail(SAMPLE_JOB)).toEqual({ ok: false });

    // 6. promote() rejection after approval still succeeds and logs a cleanup warning only.
    mocks.add.mockResolvedValueOnce({
      promote: vi.fn(() => Promise.reject(new Error('already promoted'))),
      remove: vi.fn(),
    });
    const promotedFail = await enqueueContactEmail(SAMPLE_JOB);
    expect(promotedFail.ok).toBe(true);

    const allErrorOutput = (console.error as ReturnType<typeof vi.fn>).mock.calls
      .flat()
      .map(String)
      .join(' ');
    expect(allErrorOutput).not.toContain('mina@example.com');
    expect(allErrorOutput).not.toContain('Looking for an order desk');
  });

  it('writes durable approvals without an EX TTL and cleans them up on completion or final failure (AC-15, AC-16)', async () => {
    expect(APPROVE_CONTACT_JOB_LUA).toContain("redis.call('TIME')");
    expect(APPROVE_CONTACT_JOB_LUA).toContain("redis.call('SET', KEYS[1], '1')");
    expect(APPROVE_CONTACT_JOB_LUA).not.toContain("'EX'");
    expect(APPROVED_CONTACT_FAILED_TTL_SECONDS).toBe(CONTACT_FAILED_JOB_AGE_SECONDS + 86_400);

    const del = vi.fn().mockResolvedValue(1);
    const expire = vi.fn().mockResolvedValue(1);
    await clearContactJobApproval({ del }, undefined);
    await expireFailedContactJobApproval({ expire }, undefined);
    expect(del).not.toHaveBeenCalled();
    expect(expire).not.toHaveBeenCalled();

    await clearContactJobApproval({ del }, 'contact-done');
    await expireFailedContactJobApproval({ expire }, 'contact-dead');
    expect(del).toHaveBeenCalledWith(approvedContactJobKey('contact-done'));
    expect(expire).toHaveBeenCalledWith(
      approvedContactJobKey('contact-dead'),
      APPROVED_CONTACT_FAILED_TTL_SECONDS,
    );

    const { UnrecoverableError } = await import('bullmq');
    const { processContactEmailJob } = await import('../../application/services/contact-worker.js');
    const store = new Map<string, number | null>();

    mocks.evalScript.mockImplementation(
      async (lua: string, _numKeys: number, key: string, _deadlineMs: string, ttlArg?: string) => {
        const hasEx = lua.includes("'EX'");
        const ttlSeconds = hasEx && ttlArg ? Number(ttlArg) : null;
        const expiresAt = ttlSeconds !== null ? Date.now() + ttlSeconds * 1_000 : null;
        store.set(key, expiresAt);
        return 1;
      },
    );

    const redisManager = {
      exists: async (key: string) => {
        const exp = store.get(key);
        if (exp === undefined) return 0;
        if (exp !== null && Date.now() >= exp) {
          store.delete(key);
          return 0;
        }
        return 1;
      },
      del: async (key: string) => (store.delete(key) ? 1 : 0),
      expire: async (key: string, seconds: number) => {
        if (!store.has(key)) return 0;
        store.set(key, Date.now() + seconds * 1_000);
        return 1;
      },
    };

    const promote = vi.fn(() => Promise.resolve());
    const remove = vi.fn(() => Promise.resolve());
    mocks.add.mockResolvedValue({ promote, remove });

    // Case 1: backlog > 24h stays approved until sent and is then deleted.
    const backlogJob = await enqueueContactEmail(SAMPLE_JOB);
    expect(backlogJob.ok).toBe(true);
    if (!backlogJob.ok) return;

    await vi.advanceTimersByTimeAsync(48 * 60 * 60 * 1_000);
    expect(await isContactJobApproved(redisManager, backlogJob.jobId)).toBe(true);

    const sendOk = vi.fn().mockResolvedValue({ ok: true });
    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: sendOk,
          isJobApproved: (id) => isContactJobApproved(redisManager, id),
          now: () => new Date(),
        },
        SAMPLE_JOB,
        1,
        backlogJob.jobId,
      ),
    ).resolves.toBe('SENT');
    expect(sendOk).toHaveBeenCalledTimes(1);
    await clearContactJobApproval(redisManager, backlogJob.jobId);
    expect(await isContactJobApproved(redisManager, backlogJob.jobId)).toBe(false);

    // Case 2: retained failed job stays approved for manual retry across the 7 day window.
    const failedJob = await enqueueContactEmail(SAMPLE_JOB);
    expect(failedJob.ok).toBe(true);
    if (!failedJob.ok) return;

    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: vi
            .fn()
            .mockResolvedValue({ ok: false, errorCode: 'PROVIDER_REJECTED' }),
          isJobApproved: (id) => isContactJobApproved(redisManager, id),
          now: () => new Date(),
        },
        SAMPLE_JOB,
        1,
        failedJob.jobId,
      ),
    ).rejects.toThrow(UnrecoverableError);
    await expireFailedContactJobApproval(redisManager, failedJob.jobId);

    // Manual retry on day 3 succeeds and removes the key.
    await vi.advanceTimersByTimeAsync(72 * 60 * 60 * 1_000);
    expect(await isContactJobApproved(redisManager, failedJob.jobId)).toBe(true);
    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: vi.fn().mockResolvedValue({ ok: true }),
          isJobApproved: (id) => isContactJobApproved(redisManager, id),
          now: () => new Date(),
        },
        SAMPLE_JOB,
        1,
        failedJob.jobId,
      ),
    ).resolves.toBe('SENT');
    await clearContactJobApproval(redisManager, failedJob.jobId);
    expect(await isContactJobApproved(redisManager, failedJob.jobId)).toBe(false);

    // An unretried failed job expires cleanly after the 8 day retention TTL.
    const abandonedJob = await enqueueContactEmail(SAMPLE_JOB);
    expect(abandonedJob.ok).toBe(true);
    if (!abandonedJob.ok) return;
    await expireFailedContactJobApproval(redisManager, abandonedJob.jobId);
    await vi.advanceTimersByTimeAsync(APPROVED_CONTACT_FAILED_TTL_SECONDS * 1_000);
    expect(await isContactJobApproved(redisManager, abandonedJob.jobId)).toBe(false);

    // Case 3: unapproved staged job from 503 still fails closed with IGNORED.
    const sendBlocked = vi.fn();
    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: sendBlocked,
          isJobApproved: (id) => isContactJobApproved(redisManager, id),
          now: () => new Date(),
        },
        SAMPLE_JOB,
        1,
        'contact-unapproved-503',
      ),
    ).resolves.toBe('IGNORED');
    expect(sendBlocked).not.toHaveBeenCalled();
  });

  it('waits for late approval cleanup or transient del retry before answering 503, and never leaves an unrevoked 503 sendable (AC-15)', async () => {
    const { processContactEmailJob } = await import('../../application/services/contact-worker.js');
    const store = new Map<string, number | null>();
    const redisManager = {
      exists: async (key: string) => (store.has(key) ? 1 : 0),
    };

    // Scenario A: approval Lua succeeds before its Redis deadline, reply arrives late (> 2000ms),
    // del cleanup is delayed by 400ms, and remove() fails. API must not return { ok: false } until
    // DEL completes, so running the worker afterward sees IGNORED and sends nothing.
    let capturedKey = '';
    mocks.evalScript.mockImplementationOnce(
      (_lua: string, _numKeys: number, key: string) =>
        new Promise((resolve) => {
          capturedKey = key;
          setTimeout(() => {
            store.set(key, null);
            resolve(1);
          }, 2_100);
        }),
    );
    mocks.del.mockImplementationOnce(
      (key: string) =>
        new Promise((resolve) => {
          setTimeout(() => {
            store.delete(key);
            resolve(1);
          }, 400);
        }),
    );
    const failedRemove = vi.fn(() => Promise.reject(new Error('staged remove failed')));
    mocks.add.mockResolvedValueOnce({ promote: vi.fn(), remove: failedRemove });

    let resolvedA: Awaited<ReturnType<typeof enqueueContactEmail>> | undefined;
    const promiseA = enqueueContactEmail(SAMPLE_JOB).then((res) => {
      resolvedA = res;
      return res;
    });

    await vi.advanceTimersByTimeAsync(2_150);
    // Cleanup is still in flight at 2150ms, so 503 has not been returned yet.
    expect(resolvedA).toBeUndefined();

    await vi.advanceTimersByTimeAsync(400);
    expect(await promiseA).toEqual({ ok: false });

    const jobIdA = capturedKey.replace('contact-email:approved:', '');
    const sendA = vi.fn();
    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: sendA,
          isJobApproved: (id) => isContactJobApproved(redisManager, id),
          now: () => new Date(),
        },
        SAMPLE_JOB,
        1,
        jobIdA,
      ),
    ).resolves.toBe('IGNORED');
    expect(sendA).not.toHaveBeenCalled();

    // Scenario B: late approval returns 1, first del fails transiently, retry succeeds -> 503 safe.
    mocks.evalScript.mockImplementationOnce(
      (_lua: string, _numKeys: number, key: string) =>
        new Promise((resolve) => {
          capturedKey = key;
          setTimeout(() => {
            store.set(key, null);
            resolve(1);
          }, 2_100);
        }),
    );
    mocks.del
      .mockRejectedValueOnce(new Error('transient ECONNRESET'))
      .mockImplementationOnce(async (key: string) => (store.delete(key) ? 1 : 0));
    mocks.add.mockResolvedValueOnce({
      promote: vi.fn(),
      remove: vi.fn(() => Promise.reject(new Error('remove failed'))),
    });

    const promiseB = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(2_250);
    expect(await promiseB).toEqual({ ok: false });

    const jobIdB = capturedKey.replace('contact-email:approved:', '');
    const sendB = vi.fn();
    await expect(
      processContactEmailJob(
        {
          contactInboxEmail: 'support@example.com',
          sendContactEmail: sendB,
          isJobApproved: (id) => isContactJobApproved(redisManager, id),
          now: () => new Date(),
        },
        SAMPLE_JOB,
        1,
        jobIdB,
      ),
    ).resolves.toBe('IGNORED');
    expect(sendB).not.toHaveBeenCalled();

    // Scenario C: late approval returns 1 and EVERY cancellation path (del and remove) permanently fails ->
    // API promotes and returns { ok: true, jobId } so it never returns 503 for an email that will still send.
    const promoteUnrevoked = vi.fn(() => Promise.resolve());
    mocks.evalScript.mockImplementationOnce(
      (_lua: string, _numKeys: number, key: string) =>
        new Promise((resolve) => {
          setTimeout(() => {
            store.set(key, null);
            resolve(1);
          }, 2_100);
        }),
    );
    mocks.del.mockRejectedValue(new Error('Redis down for del'));
    mocks.add.mockResolvedValueOnce({
      promote: promoteUnrevoked,
      remove: vi.fn(() => Promise.reject(new Error('Redis down for remove'))),
    });

    const promiseC = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(2_250);
    const resultC = await promiseC;
    expect(resultC.ok).toBe(true);
    expect(promoteUnrevoked).toHaveBeenCalledTimes(1);

    // Scenario D: late eval returns 0 (deadline passed in Redis) -> confirms non-delivery without calling del().
    mocks.del.mockClear();
    mocks.del.mockResolvedValue(1);
    const removeOnLateReject = vi.fn(() => Promise.resolve());
    mocks.evalScript.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(0), 2_100);
        }),
    );
    mocks.add.mockResolvedValueOnce({ promote: vi.fn(), remove: removeOnLateReject });

    const promiseD = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(2_200);
    expect(await promiseD).toEqual({ ok: false });
    expect(mocks.del).not.toHaveBeenCalled();
    expect(removeOnLateReject).toHaveBeenCalledTimes(1);

    // Scenario E: eval hangs indefinitely -> wait times out at late-wait budget, del & remove run, returns 503 safely.
    const removeOnHungEval = vi.fn(() => Promise.resolve());
    mocks.evalScript.mockImplementationOnce(() => new Promise(() => undefined));
    mocks.add.mockResolvedValueOnce({ promote: vi.fn(), remove: removeOnHungEval });

    const promiseE = enqueueContactEmail(SAMPLE_JOB);
    await vi.advanceTimersByTimeAsync(3_100);
    expect(await promiseE).toEqual({ ok: false });
    expect(mocks.del).toHaveBeenCalledTimes(1);
    expect(removeOnHungEval).toHaveBeenCalledTimes(1);
  });
});
