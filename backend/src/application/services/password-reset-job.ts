/**
 * Job payloads shared by the password reset queue producer and the worker
 * handler. Kept in the application layer so infrastructure depends inward.
 */

/** Payload for a `send-reset-link` job. `token` is removed when the job settles. */
export interface PasswordResetLinkJobData {
  kind: 'RESET_LINK';
  email: string;
  requestIp: string | null;
  requestUserAgent: string | null;
  /** ISO timestamp recorded when the request was accepted. */
  requestedAt: string;
  /** Persisted after the row is inserted so retries reuse the same link. */
  tokenId?: string;
  /** Plain base64url token while the job is pending. Never log. */
  token?: string;
}

/** Payload for a `send-password-changed` notification job queued after commit. */
export interface PasswordChangedJobData {
  kind: 'PASSWORD_CHANGED';
  userId: string;
  tokenId: string;
  /** ISO timestamp of the confirmed password change. */
  changedAt: string;
  ip: string | null;
  userAgent: string | null;
}

export type PasswordResetJobData = PasswordResetLinkJobData | PasswordChangedJobData;

/** First attempt plus three retries at 1, 2, and 4 minutes (spec 0014 AC-14). */
export const PASSWORD_RESET_JOB_ATTEMPTS = 4;
