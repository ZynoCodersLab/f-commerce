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
  APPROVE_CONTACT_JOB_LUA,
  CONTACT_ENQUEUE_TIMEOUT_MS,
  CONTACT_FAILED_JOB_AGE_SECONDS,
  CONTACT_JOB_BACKOFF_MS,
  CONTACT_JOB_NAME,
  CONTACT_STAGING_DELAY_MS,
  approvedContactJobKey,
  closeContactQueue,
  contactEmailJobOptions,
  enqueueContactEmail,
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
});
