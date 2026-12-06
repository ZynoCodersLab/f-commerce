import {
  PASSWORD_RESET_JOB_ATTEMPTS,
  type PasswordResetJobData,
  type PasswordResetLinkJobData,
} from './password-reset-job.js';
import type {
  PasswordChangedEmailContent,
  PasswordResetEmailContent,
  SendResult,
} from './invite-email.port.js';
import type { IPasswordResetRepository } from '../../domain/repositories/password-reset.repository.js';
import {
  PASSWORD_RESET_TTL_MINUTES,
  generatePasswordResetToken,
  getPasswordResetTokenState,
  hashPasswordResetToken,
  hashesMatch,
} from '../../domain/password-reset-token.js';
import { normaliseEmail } from '../../domain/email.js';
import { DEFAULT_TIME_ZONE } from '../../domain/timezone.js';

export type SaveIssuedToken = (tokenId: string, token: string) => Promise<void>;

export interface PasswordResetWorkerDeps {
  passwordResetRepository: IPasswordResetRepository;
  sendResetLink: (
    content: PasswordResetEmailContent,
    idempotencyKey: string,
  ) => Promise<SendResult>;
  sendPasswordChanged?: (
    content: PasswordChangedEmailContent,
    idempotencyKey: string,
  ) => Promise<SendResult>;
  emailReplyTo: string | undefined;
  buildResetUrl: (token: string) => string;
  buildForgotPasswordUrl?: () => string;
  generateToken?: () => string;
  hashToken?: (token: string) => string;
  now: () => Date;
}

export interface PasswordResetJobOutcome {
  outcome: 'SENT' | 'SKIPPED' | 'RETRY' | 'FAILED' | 'IGNORED';
  reason?: string;
}

/**
 * Processes one attempt of a password reset worker job without importing
 * BullMQ. Persists the issued `tokenId` and raw token through the injected
 * `saveIssuedToken` callback so retries reuse the same link.
 */
export async function processPasswordResetJob(
  deps: PasswordResetWorkerDeps,
  data: PasswordResetJobData,
  attemptNumber: number,
  saveIssuedToken: SaveIssuedToken,
): Promise<PasswordResetJobOutcome> {
  if (data.kind === 'RESET_LINK') {
    return processResetLinkJob(deps, data, attemptNumber, saveIssuedToken);
  }
  return { outcome: 'IGNORED', reason: 'UNSUPPORTED_KIND' };
}

async function processResetLinkJob(
  deps: PasswordResetWorkerDeps,
  data: PasswordResetLinkJobData,
  attemptNumber: number,
  saveIssuedToken: SaveIssuedToken,
): Promise<PasswordResetJobOutcome> {
  const generate = deps.generateToken ?? generatePasswordResetToken;
  const hash = deps.hashToken ?? hashPasswordResetToken;

  let tokenId = data.tokenId;
  let rawToken = data.token;

  if (!tokenId || !rawToken) {
    const user = await deps.passwordResetRepository.findUserEligibilityByEmail(
      normaliseEmail(data.email),
    );
    if (!user) return { outcome: 'SKIPPED', reason: 'NO_ACCOUNT' };
    if (!user.isActive) return { outcome: 'SKIPPED', reason: 'INACTIVE' };
    if (!user.hasPassword) return { outcome: 'SKIPPED', reason: 'NO_PASSWORD' };

    rawToken = generate();
    const tokenHash = hash(rawToken);
    const issued = await deps.passwordResetRepository.issueToken({
      userId: user.id,
      tokenHash,
      ttlMinutes: PASSWORD_RESET_TTL_MINUTES,
      requestIp: data.requestIp,
      requestUserAgent: data.requestUserAgent,
    });

    if (issued.status === 'SKIPPED') {
      return { outcome: 'SKIPPED', reason: issued.reason };
    }

    tokenId = issued.token.id;
    await saveIssuedToken(tokenId, rawToken);
  }

  const record = await deps.passwordResetRepository.findTokenById(tokenId);
  if (!record) return { outcome: 'IGNORED', reason: 'TOKEN_MISSING' };
  if (!hashesMatch(record.tokenHash, hash(rawToken))) {
    return { outcome: 'IGNORED', reason: 'TOKEN_MISMATCH' };
  }
  if (!record.userIsActive) return { outcome: 'SKIPPED', reason: 'INACTIVE' };
  if (!record.userHasPassword) return { outcome: 'SKIPPED', reason: 'NO_PASSWORD' };

  const state = getPasswordResetTokenState(record, deps.now());
  if (state !== 'LIVE') {
    return { outcome: 'IGNORED', reason: state };
  }

  const result = await deps.sendResetLink(
    {
      to: record.userEmail,
      resetUrl: deps.buildResetUrl(rawToken),
      expiresAt: record.expiresAt,
      requestedAt: new Date(data.requestedAt),
      timeZone: DEFAULT_TIME_ZONE,
      device: 'an unknown device',
      ipAddress: record.requestIp ?? 'an unknown IP address',
      replyTo: deps.emailReplyTo,
    },
    `password-reset-${tokenId}`,
  );

  if (result.ok) {
    return { outcome: 'SENT' };
  }

  const errorCode = result.errorCode ?? 'EMAIL_SEND_FAILED';
  if (attemptNumber < PASSWORD_RESET_JOB_ATTEMPTS) {
    return { outcome: 'RETRY', reason: errorCode };
  }
  return { outcome: 'FAILED', reason: errorCode };
}
