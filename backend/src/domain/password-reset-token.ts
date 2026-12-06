import { createHash, randomBytes } from 'node:crypto';
import { PASSWORD_RESET_TTL_MINUTES } from '@f-commerce/contracts';
import { hashesMatch } from './invitation-token.js';

export { PASSWORD_RESET_TTL_MINUTES, hashesMatch };

/** Lifespan of a single use password reset link in milliseconds (spec 0014 AC-5). */
export const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60 * 1000;

/** 32 random bytes encoded as base64url (43 characters, spec 0014 AC-4). */
export function generatePasswordResetToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * SHA 256 hex digest of a raw password reset token. With 256 bits of entropy
 * the token cannot be guessed, and the fast digest allows indexed lookup.
 */
export function hashPasswordResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Builds the single canonical reset link with the secret carried in the fragment. */
export function buildPasswordResetUrl(appOrigin: string, token: string): string {
  return `${appOrigin.replace(/\/+$/, '')}/reset-password#${token}`;
}

/** Builds the public `/forgot-password` link used in the password changed email. */
export function buildForgotPasswordUrl(appOrigin: string): string {
  return `${appOrigin.replace(/\/+$/, '')}/forgot-password`;
}

export type PasswordResetTokenState = 'LIVE' | 'USED' | 'REVOKED' | 'EXPIRED';

/** Derives the lifecycle state of a reset token row. `EXPIRED` is never written. */
export function getPasswordResetTokenState(
  token: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): PasswordResetTokenState {
  if (token.usedAt !== null) return 'USED';
  if (token.revokedAt !== null) return 'REVOKED';
  if (token.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'LIVE';
}

export function isPasswordResetTokenLive(
  token: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): boolean {
  return getPasswordResetTokenState(token, now) === 'LIVE';
}

export function passwordResetExpiryFromNow(now: Date = new Date()): Date {
  return new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
}

/** Maximum stored length for a request `User-Agent` header. */
export const MAX_USER_AGENT_LENGTH = 512;

/** Strips IPv4 mapped IPv6 prefix (`::ffff:`) from `req.ip`. */
export function normaliseRequestIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('::ffff:') ? trimmed.slice('::ffff:'.length) : trimmed;
}

/** Cuts a `User-Agent` header to 512 characters and normalises blank headers to null. */
export function truncateUserAgent(userAgent: string | undefined | null): string | null {
  if (!userAgent) return null;
  const trimmed = userAgent.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_USER_AGENT_LENGTH);
}
