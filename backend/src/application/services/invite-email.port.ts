import type { ContactTopic } from '@f-commerce/contracts';

/**
 * The email port the invitation worker depends on.
 *
 * It lives in the application layer so the handler owns its contract and the
 * infrastructure adapters implement an inward facing port, never the reverse.
 */

/** Everything the invitation email needs. The token is already in the link. */
export interface InviteEmailContent {
  to: string;
  businessName: string;
  inviterName: string;
  role: 'OWNER' | 'STAFF';
  inviteUrl: string;
  expiresAt: Date;
  replyTo?: string;
}

/** Everything the password reset link email needs. The token is in the URL fragment. */
export interface PasswordResetEmailContent {
  to: string;
  resetUrl: string;
  expiresAt: Date;
  requestedAt: Date;
  timeZone: string;
  device: string;
  ipAddress: string;
  replyTo?: string;
}

/** Everything the password changed confirmation email needs. */
export interface PasswordChangedEmailContent {
  to: string;
  changedAt: Date;
  timeZone: string;
  device: string;
  ipAddress: string;
  forgotPasswordUrl: string;
  replyTo?: string;
}

/** Everything a public contact form email needs (spec 0015 AC-16). */
export interface ContactEmailContent {
  to: string;
  replyTo: string;
  name: string;
  email: string;
  phone: string | null;
  topic: ContactTopic;
  message: string;
  receivedAt: string;
}

/** The outcome of one provider send attempt. */
export interface SendResult {
  ok: boolean;
  /**
   * A short, safe reason for the team screen. Provider messages are trimmed of
   * anything that looks like a key, URL or stack.
   */
  errorCode?: string;
}
