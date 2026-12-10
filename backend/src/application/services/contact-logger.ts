import type { ContactTopic } from '@f-commerce/contracts';

/**
 * Structured single-line JSON logger for public contact form events (AC-18).
 *
 * Strictly emits only the allowed event fields so visitor names, email
 * addresses, phone numbers, message bodies, IP addresses, and job payloads
 * never reach logs.
 */

export type ContactLogEvent =
  'contact.received' | 'contact.rejected' | 'contact.sent' | 'contact.send_failed';

export type ContactRejectionReason =
  'honeypot' | 'challenge_failed' | 'challenge_unavailable' | 'rate_limited' | 'enqueue_timeout';

export interface ContactLogFields {
  topic?: ContactTopic;
  jobId?: string;
  reason?: ContactRejectionReason;
  attempt?: number;
  errorCode?: string;
}

export function logContactEvent(
  event: ContactLogEvent,
  fields: ContactLogFields = {},
  now: Date = new Date(),
): void {
  const payload: Record<string, string | number> = {
    event,
    at: now.toISOString(),
  };

  if (fields.topic !== undefined) payload.topic = fields.topic;
  if (fields.jobId !== undefined) payload.jobId = fields.jobId;
  if (fields.reason !== undefined) payload.reason = fields.reason;
  if (fields.attempt !== undefined) payload.attempt = fields.attempt;
  if (fields.errorCode !== undefined) payload.errorCode = fields.errorCode;

  const line = JSON.stringify(payload);
  if (event === 'contact.send_failed') {
    console.warn(line);
  } else {
    console.info(line);
  }
}
