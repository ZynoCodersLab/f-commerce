import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import type { JobsOptions } from 'bullmq';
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
const connections: { quit(): Promise<unknown> }[] = [];

function ensureQueue(): Queue<PasswordResetJobData> {
  if (queue) return queue;

  const producerConnection = createRedisConnection('producer');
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

/**
 * Queue a `RESET_LINK` job with a 2 second bounded wait. If Redis accepts the
 * job after the timeout, remove it so it cannot later revoke a link from a
 * retry the seller made after seeing `503` (spec 0014 AC-12).
 */
export async function enqueuePasswordResetLink(data: PasswordResetLinkJobData): Promise<boolean> {
  const active = ensureQueue();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const added = active.add(RESET_LINK_JOB_NAME, data, resetLinkJobOptions());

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
      void added
        .then((job) => job.remove())
        .catch(() => {
          // Redis stayed unreachable, so there is no late job to remove.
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
  if (open) await Promise.allSettled([open.close()]);
  await Promise.allSettled(connections.map((connection) => connection.quit()));
  connections.length = 0;
}
