import { UnrecoverableError } from 'bullmq';
import { EMAIL_NOT_CONFIGURED } from '../../domain/errors.js';
import type { ContactEmailContent, SendResult } from './invite-email.port.js';
import type { ContactEmailJobData } from './contact-job.js';
import { logContactEvent } from './contact-logger.js';

export const CONTACT_INBOX_NOT_CONFIGURED = 'CONTACT_INBOX_NOT_CONFIGURED';

/**
 * Provider failures that cannot succeed by retrying the same email (AC-16).
 * Throwing BullMQ's `UnrecoverableError` ends retries immediately while still
 * recording the job in the failed set for 7 days (`removeOnFail: { age: 604800 }`).
 */
export const PERMANENT_CONTACT_EMAIL_ERRORS = new Set([
  EMAIL_NOT_CONFIGURED,
  CONTACT_INBOX_NOT_CONFIGURED,
  'PROVIDER_UNAUTHORIZED',
  'PROVIDER_REJECTED',
]);

export function isPermanentContactEmailError(errorCode: string | undefined): boolean {
  return errorCode !== undefined && PERMANENT_CONTACT_EMAIL_ERRORS.has(errorCode);
}

export interface ContactWorkerDeps {
  contactInboxEmail: string | undefined;
  sendContactEmail: (content: ContactEmailContent, idempotencyKey: string) => Promise<SendResult>;
  isJobApproved: (jobId: string | undefined) => Promise<boolean>;
  now: () => Date;
}

/**
 * Processes one `contact-email` BullMQ job attempt (spec 0015 AC-16, AC-18).
 *
 * Returns on success or unapproved staged job. On failure, always throws either
 * `UnrecoverableError(errorCode)` (permanent) or `Error(errorCode)` (retryable)
 * so BullMQ moves failed jobs to the failed set instead of treating a returned
 * sentinel value as completed and deleting the job.
 */
export async function processContactEmailJob(
  deps: ContactWorkerDeps,
  data: ContactEmailJobData,
  attemptNumber: number,
  jobId: string | undefined,
): Promise<'SENT' | 'IGNORED'> {
  if (!(await deps.isJobApproved(jobId))) {
    return 'IGNORED';
  }

  const inbox = deps.contactInboxEmail?.trim();
  if (!inbox) {
    logContactEvent(
      'contact.send_failed',
      { jobId, attempt: attemptNumber, errorCode: CONTACT_INBOX_NOT_CONFIGURED },
      deps.now(),
    );
    throw new UnrecoverableError(CONTACT_INBOX_NOT_CONFIGURED);
  }

  const idempotencyKey = `contact-message/${jobId ?? 'unknown'}`;
  const result = await deps.sendContactEmail(
    {
      to: inbox,
      replyTo: data.email,
      name: data.name,
      email: data.email,
      phone: data.phone,
      topic: data.topic,
      message: data.message,
      receivedAt: data.receivedAt,
    },
    idempotencyKey,
  );

  if (result.ok) {
    logContactEvent('contact.sent', { jobId }, deps.now());
    return 'SENT';
  }

  const errorCode = result.errorCode ?? 'EMAIL_SEND_FAILED';
  logContactEvent('contact.send_failed', { jobId, attempt: attemptNumber, errorCode }, deps.now());

  if (isPermanentContactEmailError(errorCode)) {
    throw new UnrecoverableError(errorCode);
  }

  throw new Error(errorCode);
}
