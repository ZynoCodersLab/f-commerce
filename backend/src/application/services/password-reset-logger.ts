/**
 * Structured single line JSON logger for password reset events (spec 0014 AC-16).
 *
 * Only the six explicitly allowed keys are emitted so emails, raw tokens,
 * token hashes, and BullMQ payloads can never leak into logs.
 */

export type PasswordResetLogEvent =
  | 'password_reset.requested'
  | 'password_reset.skipped'
  | 'password_reset.sent'
  | 'password_reset.send_failed'
  | 'password_reset.rejected'
  | 'password_reset.completed';

export interface PasswordResetLogFields {
  userId?: string;
  tokenId?: string;
  reason?: string;
  endpoint?: 'verify' | 'confirm';
  attempt?: number;
  errorCode?: string;
}

export function logPasswordResetEvent(
  event: PasswordResetLogEvent,
  fields: PasswordResetLogFields = {},
  now: Date = new Date(),
): void {
  const payload: Record<string, string | number> = {
    event,
    at: now.toISOString(),
  };

  if (fields.userId !== undefined) payload.userId = fields.userId;
  if (fields.tokenId !== undefined) payload.tokenId = fields.tokenId;
  if (fields.reason !== undefined) payload.reason = fields.reason;
  if (fields.endpoint !== undefined) payload.endpoint = fields.endpoint;
  if (fields.attempt !== undefined) payload.attempt = fields.attempt;
  if (fields.errorCode !== undefined) payload.errorCode = fields.errorCode;

  const line = JSON.stringify(payload);
  if (event === 'password_reset.send_failed') {
    console.warn(line);
  } else {
    console.info(line);
  }
}
