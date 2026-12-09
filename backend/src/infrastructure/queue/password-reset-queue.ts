import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import type { JobsOptions } from 'bullmq';
import type { Redis } from 'ioredis';
import {
  PASSWORD_RESET_JOB_ATTEMPTS,
  type PasswordChangedJobData,
  type PasswordResetJobData,
  type PasswordResetLinkJobData,
} from '../../application/services/password-reset-job.js';
import { createRedisConnection } from './redis-connection.js';

/** Queue dedicated to self serve password reset and confirmation emails. */
export const PASSWORD_RESET_QUEUE_NAME = 'password-reset-email';

/** Job names inside `password-reset-email`. */
export const RESET_LINK_JOB_NAME = 'send-reset-link';
export const PASSWORD_CHANGED_JOB_NAME = 'send-password-changed';

export const PASSWORD_RESET_JOB_BACKOFF_MS = 60_000;

/**
 * Fail-closed staging protocol for `RESET_LINK` jobs (spec 0014 AC-12):
 * jobs enter BullMQ delayed by `RESET_LINK_STAGING_DELAY_MS` without an approval
 * key. Only after enqueue succeeds and Redis atomically writes the approval key
 * while Redis `TIME` is still before the request deadline (with a reply buffer)
 * is the job promoted and eligible to send.
 */
export const APPROVED_RESET_JOB_PREFIX = 'password-reset:approved:';
export const APPROVED_RESET_JOB_TTL_SECONDS = 2 * 60 * 60;
export const RESET_LINK_STAGING_DELAY_MS = 10_000;
export const APPROVAL_REPLY_BUFFER_MS = 250;

export const APPROVE_RESET_JOB_LUA = `
if redis.replicate_commands then
  redis.replicate_commands()
end
local t = redis.call('TIME')
local nowMs = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
if nowMs <= tonumber(ARGV[1]) then
  redis.call('SET', KEYS[1], '1', 'EX', tonumber(ARGV[2]))
  return 1
end
return 0
`.trim();

export function approvedResetJobKey(jobId: string): string {
  return `${APPROVED_RESET_JOB_PREFIX}${jobId}`;
}

/** Bounded wait before giving up on Redis acceptance (matches invite queue). */
export const ENQUEUE_TIMEOUT_MS = 2_000;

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
  console.warn(`Password reset queue ${action} cleanup warning (${jobId}):`, message);
}

/**
 * Job options for a reset link email. Uses a random job id (never keyed by
 * email), starts delayed until approved within the enqueue deadline, and removes
 * the job as soon as it settles so raw tokens do not linger in Redis
 * (spec 0014 AC-4, AC-12, AC-14).
 */
export function resetLinkJobOptions(jobId: string = `password-reset-${randomUUID()}`): JobsOptions {
  return {
    attempts: PASSWORD_RESET_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: PASSWORD_RESET_JOB_BACKOFF_MS },
    delay: RESET_LINK_STAGING_DELAY_MS,
    removeOnComplete: true,
    removeOnFail: true,
    jobId,
  };
}

/** Job options for the post reset notification email, deduplicated by token id. */
export function passwordChangedJobOptions(tokenId: string): JobsOptions {
  return {
    attempts: PASSWORD_RESET_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: PASSWORD_RESET_JOB_BACKOFF_MS },
    removeOnComplete: true,
    removeOnFail: true,
    jobId: `password-changed-${tokenId}`,
  };
}

let queue: Queue<PasswordResetJobData> | null = null;
let producerRedis: Redis | null = null;
const connections: { quit(): Promise<unknown> }[] = [];

function ensureQueue(): Queue<PasswordResetJobData> {
  if (queue) return queue;

  const producerConnection = createRedisConnection('producer');
  producerRedis = producerConnection;
  connections.push(producerConnection);

  queue = new Queue<PasswordResetJobData>(PASSWORD_RESET_QUEUE_NAME, {
    connection: producerConnection,
    defaultJobOptions: {
      attempts: PASSWORD_RESET_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: PASSWORD_RESET_JOB_BACKOFF_MS },
      removeOnComplete: true,
      removeOnFail: true,
    },
  });

  return queue;
}

export interface RedisApprovalReader {
  exists(key: string): Promise<number>;
}

/** Check whether the API durably approved this `RESET_LINK` job before returning `202`. */
export async function isPasswordResetJobApproved(
  redis: RedisApprovalReader,
  jobId: string | undefined,
): Promise<boolean> {
  if (!jobId) return false;
  return (await redis.exists(approvedResetJobKey(jobId))) === 1;
}

/**
 * Queue a `RESET_LINK` job using fail-closed staging with a 2 second bounded wait.
 * Returns `true` only once BullMQ accepted the delayed job and Redis atomically
 * confirmed the approval key while Redis `TIME` remained before the deadline
 * minus a reply buffer; otherwise returns `false` (`503`) and tears down any
 * staged job or approval key with logged fallback cleanup (AC-12).
 */
export async function enqueuePasswordResetLink(data: PasswordResetLinkJobData): Promise<boolean> {
  const active = ensureQueue();
  const redis = producerRedis;
  if (!redis) return false;

  const startedAt = Date.now();
  const deadlineAt = startedAt + ENQUEUE_TIMEOUT_MS;
  const approvalCutoffAt = deadlineAt - APPROVAL_REPLY_BUFFER_MS;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let approvedInTime = false;
  let approvalRejectedByRedis = false;
  let stagedJob: { promote(): Promise<void>; remove(): Promise<void> } | undefined;
  let approvalAttempt: Promise<unknown> | undefined;

  const jobId = `password-reset-${randomUUID()}`;
  const approvalKey = approvedResetJobKey(jobId);
  const redisTimeSnapshot = redis.time().then((reply) => ({
    redisNowMs: parseRedisTimeMs(reply),
    receivedAt: Date.now(),
  }));
  const added = active.add(RESET_LINK_JOB_NAME, data, resetLinkJobOptions(jobId));

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Redis did not accept the job in time'));
      }, ENQUEUE_TIMEOUT_MS);
    });

    const [snapshot, job] = await Promise.race([Promise.all([redisTimeSnapshot, added]), timeout]);
    stagedJob = job;

    const remainingUntilCutoffMs = approvalCutoffAt - snapshot.receivedAt;
    if (remainingUntilCutoffMs <= 0 || Date.now() >= approvalCutoffAt) {
      throw new Error('Redis approval budget elapsed before approval');
    }

    const redisApprovalDeadlineMs = snapshot.redisNowMs + remainingUntilCutoffMs;
    approvalAttempt = redis.eval(
      APPROVE_RESET_JOB_LUA,
      1,
      approvalKey,
      String(redisApprovalDeadlineMs),
      String(APPROVED_RESET_JOB_TTL_SECONDS),
    );
    const approvalResult = await Promise.race([approvalAttempt, timeout]);
    if (Number(approvalResult) !== 1) {
      approvalRejectedByRedis = true;
      throw new Error('Redis rejected late password reset approval');
    }
    approvedInTime = true;

    // Best effort: skip the staging delay for healthy requests; if promote lags
    // or fails, the worker still runs once the delay elapses since 202 was sent.
    void stagedJob.promote().catch((err: unknown) => logCleanupFailure('promote', jobId, err));
    return true;
  } catch (error) {
    console.error('Could not queue a password reset email:', (error as Error).message);
    if (!approvedInTime) {
      void redisTimeSnapshot.catch(() => undefined);
      if (approvalAttempt && !approvalRejectedByRedis) {
        void redis
          .del(approvalKey)
          .catch((err: unknown) => logCleanupFailure('del-approval', jobId, err));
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
      if (stagedJob) {
        void stagedJob
          .remove()
          .catch((err: unknown) => logCleanupFailure('remove-staged-job', jobId, err));
      } else {
        void added
          .then((job) =>
            job.remove().catch((err: unknown) => logCleanupFailure('remove-late-job', jobId, err)),
          )
          .catch(() => undefined);
      }
    }
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Queue a `PASSWORD_CHANGED` notification job with a 2 second bounded wait.
 * A late job after timeout is kept because it is deduplicated by `tokenId`.
 */
export async function enqueuePasswordChangedEmail(data: PasswordChangedJobData): Promise<boolean> {
  const active = ensureQueue();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const added = active.add(
    PASSWORD_CHANGED_JOB_NAME,
    data,
    passwordChangedJobOptions(data.tokenId),
  );

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error('Redis did not accept the job in time'));
      }, ENQUEUE_TIMEOUT_MS);
    });

    await Promise.race([added, timeout]);
    return true;
  } catch (error) {
    console.error('Could not queue a password changed email:', (error as Error).message);
    if (timedOut) {
      // Prevent an unhandled rejection if Redis later fails; keep any job it accepts.
      void added.catch(() => undefined);
    }
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Close the producer and its Redis connection on shutdown or in tests. */
export async function closePasswordResetQueue(): Promise<void> {
  const open = queue;
  queue = null;
  producerRedis = null;
  if (open) await Promise.allSettled([open.close()]);
  await Promise.allSettled(connections.map((connection) => connection.quit()));
  connections.length = 0;
}
