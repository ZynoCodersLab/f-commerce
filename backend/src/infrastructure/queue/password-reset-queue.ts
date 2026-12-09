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

/** Shared Redis cancellation prefix and TTL for timed out RESET_LINK jobs (AC-12). */
export const CANCELLED_RESET_JOB_PREFIX = 'password-reset:cancelled:';
export const CANCELLED_RESET_JOB_TTL_SECONDS = 2 * 60 * 60;

export function cancelledResetJobKey(jobId: string): string {
  return `${CANCELLED_RESET_JOB_PREFIX}${jobId}`;
}

/** Bounded wait before giving up on Redis acceptance (matches invite queue). */
const ENQUEUE_TIMEOUT_MS = 2_000;

/**
 * Job options for a reset link email. Uses a random job id (never keyed by
 * email) and removes the job as soon as it settles so raw tokens do not linger
 * in Redis (spec 0014 AC-4, AC-14).
 */
export function resetLinkJobOptions(jobId: string = `password-reset-${randomUUID()}`): JobsOptions {
  return {
    attempts: PASSWORD_RESET_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: PASSWORD_RESET_JOB_BACKOFF_MS },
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

export interface RedisCancelWriter {
  set(key: string, value: string, expiryMode: 'EX', seconds: number): Promise<unknown>;
}

export interface RedisCancelReader {
  exists(key: string): Promise<number>;
}

/**
 * Write a short lived Redis fence key so any worker that locks a timed out
 * RESET_LINK job before `job.remove()` completes ignores it instead of sending
 * an email after the API answered `503` (spec 0014 AC-12).
 */
export async function markPasswordResetJobCancelled(
  jobId: string,
  redis?: RedisCancelWriter,
): Promise<void> {
  const client = redis ?? producerRedis;
  if (!client) return;

  try {
    await client.set(cancelledResetJobKey(jobId), '1', 'EX', CANCELLED_RESET_JOB_TTL_SECONDS);
  } catch (error) {
    console.error(
      'Could not mark timed out password reset job as cancelled:',
      (error as Error).message,
    );
  }
}

/** Check whether the API cancelled a RESET_LINK job after an enqueue timeout. */
export async function isPasswordResetJobCancelled(
  redis: RedisCancelReader,
  jobId: string | undefined,
): Promise<boolean> {
  if (!jobId) return false;
  return (await redis.exists(cancelledResetJobKey(jobId))) === 1;
}

/**
 * Queue a `RESET_LINK` job with a 2 second bounded wait. If Redis accepts the
 * job after the timeout, mark it cancelled via the shared Redis fence and
 * remove it so it cannot send or revoke a link from a retry after `503` (AC-12).
 */
export async function enqueuePasswordResetLink(data: PasswordResetLinkJobData): Promise<boolean> {
  const active = ensureQueue();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const jobId = `password-reset-${randomUUID()}`;
  const added = active.add(RESET_LINK_JOB_NAME, data, resetLinkJobOptions(jobId));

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
    console.error('Could not queue a password reset email:', (error as Error).message);
    if (timedOut) {
      void markPasswordResetJobCancelled(jobId);
      void added
        .then(async (job) => {
          await markPasswordResetJobCancelled(jobId);
          await job.remove();
        })
        .catch(() => {
          // Redis stayed unreachable or the worker already locked the job;
          // the cancellation fence guards execution either way.
        });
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
