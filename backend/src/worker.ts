import { UnrecoverableError, Worker } from 'bullmq';
import type { Job } from 'bullmq';
import type { Redis } from 'ioredis';
import { createRedisConnection } from './infrastructure/queue/redis-connection.js';
import {
  CONTACT_QUEUE_NAME,
  clearContactJobApproval,
  expireFailedContactJobApproval,
  isContactJobApproved,
} from './infrastructure/queue/contact-queue.js';
import { INVITE_QUEUE_NAME } from './infrastructure/queue/invite-queue.js';
import {
  PASSWORD_RESET_QUEUE_NAME,
  isPasswordResetJobApproved,
} from './infrastructure/queue/password-reset-queue.js';
import {
  CONTACT_JOB_ATTEMPTS,
  type ContactEmailJobData,
} from './application/services/contact-job.js';
import type { InviteEmailJobData } from './application/services/invite-job.js';
import type { PasswordResetJobData } from './application/services/password-reset-job.js';
import { processContactEmailJob } from './application/services/contact-worker.js';
import type { ContactWorkerDeps } from './application/services/contact-worker.js';
import { processInviteEmailJob } from './application/services/invite-worker.js';
import type { InviteWorkerDeps } from './application/services/invite-worker.js';
import { processPasswordResetJob } from './application/services/password-reset-worker.js';
import type { PasswordResetWorkerDeps } from './application/services/password-reset-worker.js';
import { DrizzleTeamRepository } from './infrastructure/database/drizzle/repositories/team.repository.js';
import { DrizzleAuthRepository } from './infrastructure/database/drizzle/repositories/auth.repository.js';
import { DrizzlePasswordResetRepository } from './infrastructure/database/drizzle/repositories/password-reset.repository.js';
import {
  sendContactEmail,
  sendInviteEmail,
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
} from './infrastructure/services/resend-email.service.js';
import { buildInviteUrl } from './domain/invitation-token.js';
import { buildForgotPasswordUrl, buildPasswordResetUrl } from './domain/password-reset-token.js';
import {
  closeDatabase,
  verifyDatabaseConnection,
} from './infrastructure/database/drizzle/client.js';
import {
  config,
  productionContactInboxProblems,
  productionEmailProblems,
} from './infrastructure/config.js';

/**
 * Builds the invite worker together with its dependencies.
 *
 * This is the composition step, so it lives at the process entry point: the
 * application layer owns `processInviteEmailJob` and the injected `deps` only,
 * and never reaches for a Drizzle repository or the BullMQ `Worker` itself.
 */
function createInviteWorker(connection: Redis): Worker<InviteEmailJobData> {
  const deps: InviteWorkerDeps = {
    teamRepository: new DrizzleTeamRepository(),
    authRepository: new DrizzleAuthRepository(),
    send: sendInviteEmail,
    emailReplyTo: config.EMAIL_REPLY_TO,
    buildInviteUrl: (token) => buildInviteUrl(config.APP_ORIGIN, token),
    now: () => new Date(),
  };

  const worker = new Worker<InviteEmailJobData>(
    INVITE_QUEUE_NAME,
    async (job: Job<InviteEmailJobData>) => {
      const attempt = job.attemptsMade + 1;
      const outcome = await processInviteEmailJob(deps, job.data, attempt);
      if (outcome.outcome === 'RETRY') {
        // A real failure so BullMQ applies the backoff and keeps the attempt count.
        throw new Error(`Invitation email attempt ${attempt} failed: ${outcome.reason}`);
      }
      return outcome.outcome;
    },
    { connection, concurrency: 4 },
  );

  worker.on('failed', (job, error) => {
    // Job ids and addresses are safe to log; the token never is.
    console.error(`Invitation email job ${job?.id ?? 'unknown'} failed:`, error.message);
  });

  worker.on('stalled', (jobId) => {
    console.error(`Invitation email job ${jobId} stalled and will be retried.`);
  });

  return worker;
}

function createPasswordResetWorker(connection: Redis): Worker<PasswordResetJobData> {
  const deps: PasswordResetWorkerDeps = {
    passwordResetRepository: new DrizzlePasswordResetRepository(),
    sendResetLink: sendPasswordResetEmail,
    sendPasswordChanged: sendPasswordChangedEmail,
    emailReplyTo: config.EMAIL_REPLY_TO,
    buildResetUrl: (token) => buildPasswordResetUrl(config.APP_ORIGIN, token),
    buildForgotPasswordUrl: () => buildForgotPasswordUrl(config.APP_ORIGIN),
    isJobApproved: (id) => isPasswordResetJobApproved(connection, id),
    now: () => new Date(),
  };

  const worker = new Worker<PasswordResetJobData>(
    PASSWORD_RESET_QUEUE_NAME,
    async (job: Job<PasswordResetJobData>) => {
      const attempt = job.attemptsMade + 1;
      const outcome = await processPasswordResetJob(
        deps,
        job.data,
        attempt,
        async (tokenId, token) => {
          if (job.data.kind === 'RESET_LINK') {
            await job.updateData({ ...job.data, tokenId, token });
          }
        },
        job.id,
      );
      if (outcome.outcome === 'RETRY') {
        throw new Error(`Password reset email attempt ${attempt} failed: ${outcome.reason}`);
      }
      return outcome.outcome;
    },
    { connection, concurrency: 4 },
  );

  worker.on('failed', (job, error) => {
    // Never log job.data: it holds the email address and raw reset token.
    console.error(`Password reset job ${job?.id ?? 'unknown'} failed:`, error.message);
  });

  worker.on('stalled', (jobId) => {
    console.error(`Password reset job ${jobId} stalled and will be retried.`);
  });

  return worker;
}

function createContactWorker(connection: Redis): Worker<ContactEmailJobData> {
  const deps: ContactWorkerDeps = {
    contactInboxEmail: config.CONTACT_INBOX_EMAIL,
    sendContactEmail,
    isJobApproved: (id) => isContactJobApproved(connection, id),
    now: () => new Date(),
  };

  const worker = new Worker<ContactEmailJobData>(
    CONTACT_QUEUE_NAME,
    async (job: Job<ContactEmailJobData>) => {
      const attempt = job.attemptsMade + 1;
      return processContactEmailJob(deps, job.data, attempt, job.id);
    },
    { connection, concurrency: 4 },
  );

  worker.on('completed', (job) => {
    void clearContactJobApproval(connection, job.id).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`Contact approval cleanup warning (${job.id ?? 'unknown'}):`, message);
    });
  });

  worker.on('failed', (job, error) => {
    // Never log job.data: it holds visitor name, email, phone, and message (AC-18).
    console.error(`Contact email job ${job?.id ?? 'unknown'} failed:`, error.message);

    const maxAttempts = job?.opts?.attempts ?? CONTACT_JOB_ATTEMPTS;
    const isFinalFailure =
      error instanceof UnrecoverableError || (job !== undefined && job.attemptsMade >= maxAttempts);
    if (isFinalFailure) {
      void expireFailedContactJobApproval(connection, job?.id).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`Contact approval expiry warning (${job?.id ?? 'unknown'}):`, message);
      });
    }
  });

  worker.on('stalled', (jobId) => {
    console.error(`Contact email job ${jobId} stalled and will be retried.`);
  });

  return worker;
}

/**
 * The invitation worker, a process of its own.
 *
 * Retries with a minutes long backoff must survive a deploy or a restart of the
 * API, so the worker runs separately and the API only ever adds jobs. It needs
 * the same database and Redis as the API, and in production it refuses to start
 * without an email provider (AC-23, AC-4).
 */
async function main(): Promise<void> {
  const problems = [...productionEmailProblems(config), ...productionContactInboxProblems(config)];
  if (problems.length > 0) {
    console.error('Worker cannot start:', problems.join(' '));
    process.exitCode = 1;
    return;
  }

  await verifyDatabaseConnection();

  const inviteConnection = createRedisConnection('worker');
  const resetConnection = createRedisConnection('worker');
  const contactConnection = createRedisConnection('worker');
  const inviteWorker = createInviteWorker(inviteConnection);
  const resetWorker = createPasswordResetWorker(resetConnection);
  const contactWorker = createContactWorker(contactConnection);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Worker received ${signal}, finishing in flight jobs.`);

    // Stop taking work, let running jobs finish, then close everything.
    const deadline = setTimeout(() => {
      console.error('Worker shutdown timed out.');
      process.exit(1);
    }, 10_000);
    deadline.unref();

    try {
      await Promise.allSettled([inviteWorker.close(), resetWorker.close(), contactWorker.close()]);
      await Promise.allSettled([
        inviteConnection.quit(),
        resetConnection.quit(),
        contactConnection.quit(),
      ]);
      await closeDatabase();
    } finally {
      clearTimeout(deadline);
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  inviteWorker.on('ready', () => {
    console.log('Invitation worker is ready for jobs.');
  });
  resetWorker.on('ready', () => {
    console.log('Password reset worker is ready for jobs.');
  });
  contactWorker.on('ready', () => {
    console.log('Contact worker is ready for jobs.');
  });

  console.log('Email workers started.');
}

main().catch((error: unknown) => {
  console.error('Invitation worker failed to start:', error);
  process.exit(1);
});
