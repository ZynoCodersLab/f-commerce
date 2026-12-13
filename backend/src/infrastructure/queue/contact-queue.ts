import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import type { JobsOptions } from 'bullmq';
import type { Redis } from 'ioredis';
import {
  CONTACT_JOB_ATTEMPTS,
  type ContactEmailJobData,
} from '../../application/services/contact-job.js';
import type {
  ContactEmailQueue,
  EnqueueContactResult,
} from '../../application/services/contact-service.js';
import { createRedisConnection } from './redis-connection.js';

/** Queue dedicated to public marketing contact form emails (spec 0015 AC-15, AC-16). */
export const CONTACT_QUEUE_NAME = 'contact-email';

/** Job name inside `contact-email`. */
export const CONTACT_JOB_NAME = 'send-contact-message';

export const CONTACT_JOB_BACKOFF_MS = 60_000;

/** Retain permanently failed jobs for 7 days for manual inspection (AC-16). */
export const CONTACT_FAILED_JOB_AGE_SECONDS = 7 * 24 * 60 * 60;

/**
 * Fail-closed staging protocol matching `password-reset-queue.ts` (spec 0015 AC-15):
 * jobs enter delayed without an approval key and are promoted only after Redis
 * atomically writes the approval key while Redis `TIME` is still before the
 * request deadline minus a reply buffer. A request that answers `503` after the
 * 2 second wait can therefore never send an email late.
 *
 * Approval stays durable across long worker outages or backlogs and is cleared on
 * completion or given a TTL covering the 7 day failed-job retention window on
 * final failure.
 */
export const APPROVED_CONTACT_JOB_PREFIX = 'contact-email:approved:';
/**
 * Retain a permanently failed job's approval key for 1 day longer than
 * BullMQ's 7 day failed-job retention (`CONTACT_FAILED_JOB_AGE_SECONDS`) so
 * manual retries succeed for the full window while unretried jobs never leak keys.
 */
export const APPROVED_CONTACT_FAILED_TTL_SECONDS = CONTACT_FAILED_JOB_AGE_SECONDS + 24 * 60 * 60;
export const CONTACT_STAGING_DELAY_MS = 10_000;
export const CONTACT_APPROVAL_REPLY_BUFFER_MS = 250;
export const CONTACT_ENQUEUE_TIMEOUT_MS = 2_000;
export const CONTACT_LATE_APPROVAL_WAIT_MS = 1_000;
export const CONTACT_CLEANUP_TIMEOUT_MS = 2_000;
const CONTACT_CLEANUP_RETRY_DELAY_MS = 50;
const CONTACT_CLEANUP_MAX_ATTEMPTS = 2;

export const APPROVE_CONTACT_JOB_LUA = `
if redis.replicate_commands then
  redis.replicate_commands()
end
local t = redis.call('TIME')
local nowMs = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
if nowMs <= tonumber(ARGV[1]) then
  redis.call('SET', KEYS[1], '1')
  return 1
end
return 0
`.trim();

export function approvedContactJobKey(jobId: string): string {
  return `${APPROVED_CONTACT_JOB_PREFIX}${jobId}`;
}

function parseRedisTimeMs(raw: unknown): number {
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new Error('Invalid Redis TIME reply');
  }
  const seconds = Number(raw[0]);
  const micros = Number(raw[1]);
  if (!Number.isFinite(seconds) || !Number.isFinite(micros)) {
    throw new Error('Non-numeric Redis TIME reply');
  }
  return seconds * 1_000 + Math.floor(micros / 1_000);
}

function logCleanupFailure(action: string, jobId: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`Contact queue ${action} cleanup warning (${jobId}):`, message);
}

type SettledWithinDeadline<T> =
  | { status: 'resolved'; value: T }
  | { status: 'rejected'; error: unknown }
  | { status: 'timed_out' };

async function settleWithinDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<SettledWithinDeadline<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = promise.then(
    (value): SettledWithinDeadline<T> => ({ status: 'resolved', value }),
    (error: unknown): SettledWithinDeadline<T> => ({ status: 'rejected', error }),
  );
  try {
    const timeout = new Promise<SettledWithinDeadline<T>>((resolve) => {
      timer = setTimeout(() => resolve({ status: 'timed_out' }), Math.max(0, timeoutMs));
    });
    return await Promise.race([settled, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runCleanupOperation(
  action: string,
  jobId: string,
  deadlineMs: number,
  operation: () => Promise<unknown>,
): Promise<boolean> {
  for (let attempt = 1; attempt <= CONTACT_CLEANUP_MAX_ATTEMPTS; attempt += 1) {
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) return false;

    const settled = await settleWithinDeadline(operation(), remainingMs);
    if (settled.status === 'resolved') {
      return true;
    }
    if (settled.status === 'timed_out') {
      logCleanupFailure(action, jobId, new Error('Cleanup operation timed out'));
      return false;
    }
    logCleanupFailure(action, jobId, settled.error);

    if (attempt < CONTACT_CLEANUP_MAX_ATTEMPTS) {
      const waitMs = Math.min(CONTACT_CLEANUP_RETRY_DELAY_MS, deadlineMs - Date.now());
      if (waitMs <= 0) return false;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, waitMs);
      });
    }
  }
  return false;
}

interface CancelApprovalArgs {
  redis: Pick<ContactRedisApprovalManager, 'del'>;
  approvalKey: string;
  jobId: string;
  approvalAttempt: Promise<unknown>;
  stagedJob: { promote(): Promise<void>; remove(): Promise<void> } | undefined;
}

/**
 * Wait boundedly for an in-flight approval write and confirm key deletion or
 * staged-job removal before answering `503`.
 */
async function cancelUnacknowledgedApproval({
  redis,
  approvalKey,
  jobId,
  approvalAttempt,
  stagedJob,
}: CancelApprovalArgs): Promise<'cancelled' | 'accepted_unrevoked'> {
  const cleanupDeadlineAt = Date.now() + CONTACT_CLEANUP_TIMEOUT_MS;
  const lateWaitMs = Math.min(
    CONTACT_LATE_APPROVAL_WAIT_MS,
    Math.max(0, cleanupDeadlineAt - Date.now()),
  );
  const approvalSettled = await settleWithinDeadline(approvalAttempt, lateWaitMs);

  if (approvalSettled.status === 'resolved' && Number(approvalSettled.value) !== 1) {
    if (stagedJob) {
      await runCleanupOperation('remove-staged-job', jobId, cleanupDeadlineAt, () =>
        stagedJob.remove(),
      );
    }
    return 'cancelled';
  }

  const lateApprovalConfirmed =
    approvalSettled.status === 'resolved' && Number(approvalSettled.value) === 1;

  if (approvalSettled.status === 'timed_out') {
    void approvalAttempt
      .then((result) =>
        Number(result) === 1
          ? redis
              .del(approvalKey)
              .catch((err: unknown) => logCleanupFailure('del-late-approval', jobId, err))
          : undefined,
      )
      .catch(() => undefined);
  }

  const [keyDeleted, jobRemoved] = await Promise.all([
    runCleanupOperation('del-approval', jobId, cleanupDeadlineAt, () => redis.del(approvalKey)),
    stagedJob
      ? runCleanupOperation('remove-staged-job', jobId, cleanupDeadlineAt, () => stagedJob.remove())
      : Promise.resolve(false),
  ]);

  if (keyDeleted || jobRemoved) {
    return 'cancelled';
  }

  if (lateApprovalConfirmed) {
    console.warn(`Contact queue could not revoke late approval (${jobId}); acknowledging job`);
    return 'accepted_unrevoked';
  }

  console.warn(`Contact queue non-delivery cleanup unconfirmed (${jobId})`);
  return 'cancelled';
}

/**
 * Job options for a contact email: random job id, delayed staging until
 * approved within the 2s budget, 5 attempts with 60s exponential backoff,
 * removed on completion, and failed jobs kept for 7 days (AC-15, AC-16).
 */
export function contactEmailJobOptions(jobId: string = `contact-${randomUUID()}`): JobsOptions {
  return {
    attempts: CONTACT_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: CONTACT_JOB_BACKOFF_MS },
    delay: CONTACT_STAGING_DELAY_MS,
    removeOnComplete: true,
    removeOnFail: { age: CONTACT_FAILED_JOB_AGE_SECONDS },
    jobId,
  };
}

let queue: Queue<ContactEmailJobData> | null = null;
let producerRedis: Redis | null = null;
const connections: { quit(): Promise<unknown> }[] = [];

function ensureQueue(): Queue<ContactEmailJobData> {
  if (queue) return queue;

  const producerConnection = createRedisConnection('producer');
  producerRedis = producerConnection;
  connections.push(producerConnection);

  queue = new Queue<ContactEmailJobData>(CONTACT_QUEUE_NAME, {
    connection: producerConnection,
    defaultJobOptions: {
      attempts: CONTACT_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: CONTACT_JOB_BACKOFF_MS },
      removeOnComplete: true,
      removeOnFail: { age: CONTACT_FAILED_JOB_AGE_SECONDS },
    },
  });

  return queue;
}

export interface ContactRedisApprovalReader {
  exists(key: string): Promise<number>;
}

export interface ContactRedisApprovalManager extends ContactRedisApprovalReader {
  del(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
}

/** Check whether the API durably approved this contact job before returning `202`. */
export async function isContactJobApproved(
  redis: ContactRedisApprovalReader,
  jobId: string | undefined,
): Promise<boolean> {
  if (!jobId) return false;
  return (await redis.exists(approvedContactJobKey(jobId))) === 1;
}

/** Remove a contact job's approval key once the job reaches completion. */
export async function clearContactJobApproval(
  redis: Pick<ContactRedisApprovalManager, 'del'>,
  jobId: string | undefined,
): Promise<void> {
  if (!jobId) return;
  await redis.del(approvedContactJobKey(jobId));
}

/**
 * Set an expiry covering BullMQ's 7 day failed-job retention window when a
 * contact job reaches final failure so manual retries remain approved without
 * leaking Redis keys forever.
 */
export async function expireFailedContactJobApproval(
  redis: Pick<ContactRedisApprovalManager, 'expire'>,
  jobId: string | undefined,
): Promise<void> {
  if (!jobId) return;
  await redis.expire(approvedContactJobKey(jobId), APPROVED_CONTACT_FAILED_TTL_SECONDS);
}

/**
 * Queue a contact message using fail-closed staging within the 2 second budget.
 * Never logs `data` (visitor PII).
 */
export async function enqueueContactEmail(
  data: ContactEmailJobData,
): Promise<EnqueueContactResult> {
  const active = ensureQueue();
  const redis = producerRedis;
  if (!redis) return { ok: false };

  const startedAt = Date.now();
  const deadlineAt = startedAt + CONTACT_ENQUEUE_TIMEOUT_MS;
  const approvalCutoffAt = deadlineAt - CONTACT_APPROVAL_REPLY_BUFFER_MS;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let approvedInTime = false;
  let approvalRejectedByRedis = false;
  let stagedJob: { promote(): Promise<void>; remove(): Promise<void> } | undefined;
  let approvalAttempt: Promise<unknown> | undefined;

  const jobId = `contact-${randomUUID()}`;
  const approvalKey = approvedContactJobKey(jobId);
  const redisTimeSnapshot = redis.time().then((reply) => ({
    redisNowMs: parseRedisTimeMs(reply),
    receivedAt: Date.now(),
  }));
  const added = active.add(CONTACT_JOB_NAME, data, contactEmailJobOptions(jobId));

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Redis did not accept the contact job in time'));
      }, CONTACT_ENQUEUE_TIMEOUT_MS);
    });

    const [snapshot, job] = await Promise.race([Promise.all([redisTimeSnapshot, added]), timeout]);
    stagedJob = job;

    const remainingUntilCutoffMs = approvalCutoffAt - snapshot.receivedAt;
    if (remainingUntilCutoffMs <= 0 || Date.now() >= approvalCutoffAt) {
      throw new Error('Redis approval budget elapsed before approval');
    }

    const redisApprovalDeadlineMs = snapshot.redisNowMs + remainingUntilCutoffMs;
    approvalAttempt = redis.eval(
      APPROVE_CONTACT_JOB_LUA,
      1,
      approvalKey,
      String(redisApprovalDeadlineMs),
    );
    const approvalResult = await Promise.race([approvalAttempt, timeout]);
    if (Number(approvalResult) !== 1) {
      approvalRejectedByRedis = true;
      throw new Error('Redis rejected late contact approval');
    }
    approvedInTime = true;

    void stagedJob.promote().catch((err: unknown) => logCleanupFailure('promote', jobId, err));
    return { ok: true, jobId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown queue error';
    console.error('Could not queue a contact email:', message);
    if (!approvedInTime) {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      void redisTimeSnapshot.catch(() => undefined);
      if (approvalAttempt && !approvalRejectedByRedis) {
        const outcome = await cancelUnacknowledgedApproval({
          redis,
          approvalKey,
          jobId,
          approvalAttempt,
          stagedJob,
        });
        if (outcome === 'accepted_unrevoked') {
          if (stagedJob) {
            void stagedJob
              .promote()
              .catch((err: unknown) => logCleanupFailure('promote', jobId, err));
          }
          return { ok: true, jobId };
        }
        return { ok: false };
      }
      if (stagedJob) {
        const unapprovedJob = stagedJob;
        await runCleanupOperation(
          'remove-staged-job',
          jobId,
          Date.now() + CONTACT_CLEANUP_TIMEOUT_MS,
          () => unapprovedJob.remove(),
        );
      } else {
        void added
          .then((job) =>
            job.remove().catch((err: unknown) => logCleanupFailure('remove-late-job', jobId, err)),
          )
          .catch(() => undefined);
      }
    }
    return { ok: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const bullMqContactEmailQueue: ContactEmailQueue = {
  enqueue: enqueueContactEmail,
};

/** Close the producer and its Redis connection on shutdown or in tests. */
export async function closeContactQueue(): Promise<void> {
  const open = queue;
  queue = null;
  producerRedis = null;
  if (open) await Promise.allSettled([open.close()]);
  await Promise.allSettled(connections.map((connection) => connection.quit()));
  connections.length = 0;
}
