import {
  PASSWORD_RESET_JOB_ATTEMPTS,
  type PasswordChangedJobData,
  type PasswordResetJobData,
  type PasswordResetLinkJobData,
} from './password-reset-job.js';
import type {
  PasswordChangedEmailContent,
  PasswordResetEmailContent,
  SendResult,
} from './invite-email.port.js';
import { logPasswordResetEvent } from './password-reset-logger.js';
import type { IPasswordResetRepository } from '../../domain/repositories/password-reset.repository.js';
import { EMAIL_NOT_CONFIGURED } from '../../domain/errors.js';
import {
  PASSWORD_RESET_TTL_MINUTES,
  generatePasswordResetToken,
  getPasswordResetTokenState,
  hashPasswordResetToken,
  hashesMatch,
} from '../../domain/password-reset-token.js';
import { normaliseEmail } from '../../domain/email.js';
import { describeDevice } from '../../domain/user-agent.js';

export type SaveIssuedToken = (tokenId: string, token: string) => Promise<void>;

export interface PasswordResetWorkerDeps {
  passwordResetRepository: IPasswordResetRepository;
  sendResetLink: (
    content: PasswordResetEmailContent,
    idempotencyKey: string,
  ) => Promise<SendResult>;
  sendPasswordChanged: (
    content: PasswordChangedEmailContent,
    idempotencyKey: string,
  ) => Promise<SendResult>;
  emailReplyTo: string | undefined;
  buildResetUrl: (token: string) => string;
  buildForgotPasswordUrl: () => string;
  isJobCancelled?: (jobId: string) => Promise<boolean>;
  generateToken?: () => string;
  hashToken?: (token: string) => string;
  now: () => Date;
}

export interface PasswordResetJobOutcome {
  outcome: 'SENT' | 'SKIPPED' | 'RETRY' | 'FAILED' | 'IGNORED';
  reason?: string;
}

/**
 * Provider failures that cannot succeed by retrying the same email. They end
 * the job immediately instead of burning the 1/2/4 minute backoff (AC-14).
 */
export const PERMANENT_PASSWORD_RESET_EMAIL_ERRORS = new Set([
  EMAIL_NOT_CONFIGURED,
  'PROVIDER_UNAUTHORIZED',
  'PROVIDER_REJECTED',
]);

export function isPermanentPasswordResetEmailError(errorCode: string | undefined): boolean {
  return errorCode !== undefined && PERMANENT_PASSWORD_RESET_EMAIL_ERRORS.has(errorCode);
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
  jobId?: string,
): Promise<PasswordResetJobOutcome> {
  if (data.kind === 'RESET_LINK') {
    return processResetLinkJob(deps, data, attemptNumber, saveIssuedToken, jobId);
  }
  return processPasswordChangedJob(deps, data, attemptNumber);
}

async function processResetLinkJob(
  deps: PasswordResetWorkerDeps,
  data: PasswordResetLinkJobData,
  attemptNumber: number,
  saveIssuedToken: SaveIssuedToken,
  jobId?: string,
): Promise<PasswordResetJobOutcome> {
  const generate = deps.generateToken ?? generatePasswordResetToken;
  const hash = deps.hashToken ?? hashPasswordResetToken;

  let tokenId = data.tokenId;
  let rawToken = data.token;
  let knownUserId: string | undefined;

  try {
    if (jobId && deps.isJobCancelled && (await deps.isJobCancelled(jobId))) {
      return { outcome: 'IGNORED', reason: 'CANCELLED' };
    }

    // Always branch on whether a tokenId was saved, never on attemptNumber, so
    // a crash between insert and saveIssuedToken issues a fresh link on retry.
    if (!tokenId || !rawToken) {
      const user = await deps.passwordResetRepository.findUserEligibilityByEmail(
        normaliseEmail(data.email),
      );
      if (!user) {
        logPasswordResetEvent('password_reset.skipped', { reason: 'NO_ACCOUNT' }, deps.now());
        return { outcome: 'SKIPPED', reason: 'NO_ACCOUNT' };
      }
      knownUserId = user.id;
      if (!user.isActive) {
        logPasswordResetEvent(
          'password_reset.skipped',
          { userId: user.id, reason: 'INACTIVE' },
          deps.now(),
        );
        return { outcome: 'SKIPPED', reason: 'INACTIVE' };
      }
      if (!user.hasPassword) {
        logPasswordResetEvent(
          'password_reset.skipped',
          { userId: user.id, reason: 'NO_PASSWORD' },
          deps.now(),
        );
        return { outcome: 'SKIPPED', reason: 'NO_PASSWORD' };
      }

      rawToken = generate();
      const tokenHash = hash(rawToken);
      const issued = await deps.passwordResetRepository.issueToken({
        userId: user.id,
        tokenHash,
        ttlMinutes: PASSWORD_RESET_TTL_MINUTES,
        requestIp: data.requestIp,
        requestUserAgent: data.requestUserAgent,
        requestedAt: new Date(data.requestedAt),
      });

      if (issued.status === 'STALE') {
        return { outcome: 'IGNORED', reason: 'STALE_REQUEST' };
      }

      if (issued.status === 'SKIPPED') {
        logPasswordResetEvent(
          'password_reset.skipped',
          {
            userId: issued.reason === 'NO_ACCOUNT' ? undefined : user.id,
            reason: issued.reason,
          },
          deps.now(),
        );
        return { outcome: 'SKIPPED', reason: issued.reason };
      }

      tokenId = issued.token.id;
      await saveIssuedToken(tokenId, rawToken);
    }

    const record = await deps.passwordResetRepository.findTokenById(tokenId);
    if (!record) return { outcome: 'IGNORED', reason: 'TOKEN_MISSING' };
    knownUserId = record.userId;

    if (!hashesMatch(record.tokenHash, hash(rawToken))) {
      return { outcome: 'IGNORED', reason: 'TOKEN_MISMATCH' };
    }
    if (!record.userIsActive) {
      logPasswordResetEvent(
        'password_reset.skipped',
        { userId: record.userId, tokenId, reason: 'INACTIVE' },
        deps.now(),
      );
      return { outcome: 'SKIPPED', reason: 'INACTIVE' };
    }
    if (!record.userHasPassword) {
      logPasswordResetEvent(
        'password_reset.skipped',
        { userId: record.userId, tokenId, reason: 'NO_PASSWORD' },
        deps.now(),
      );
      return { outcome: 'SKIPPED', reason: 'NO_PASSWORD' };
    }

    const state = getPasswordResetTokenState(record, deps.now());
    if (state !== 'LIVE') {
      return { outcome: 'IGNORED', reason: state };
    }

    if (jobId && deps.isJobCancelled && (await deps.isJobCancelled(jobId))) {
      return { outcome: 'IGNORED', reason: 'CANCELLED' };
    }

    const timeZone = await deps.passwordResetRepository.findPrimaryTimeZone(record.userId);
    const result = await deps.sendResetLink(
      {
        to: record.userEmail,
        resetUrl: deps.buildResetUrl(rawToken),
        expiresAt: record.expiresAt,
        requestedAt: new Date(data.requestedAt),
        timeZone,
        device: describeDevice(record.requestUserAgent),
        ipAddress: record.requestIp ?? 'an unknown IP address',
        replyTo: deps.emailReplyTo,
      },
      `password-reset-${tokenId}`,
    );

    if (result.ok) {
      logPasswordResetEvent('password_reset.sent', { userId: record.userId, tokenId }, deps.now());
      return { outcome: 'SENT' };
    }

    const errorCode = result.errorCode ?? 'EMAIL_SEND_FAILED';
    logPasswordResetEvent(
      'password_reset.send_failed',
      {
        userId: record.userId,
        tokenId,
        attempt: attemptNumber,
        errorCode,
      },
      deps.now(),
    );

    if (
      !isPermanentPasswordResetEmailError(errorCode) &&
      attemptNumber < PASSWORD_RESET_JOB_ATTEMPTS
    ) {
      return { outcome: 'RETRY', reason: errorCode };
    }
    return { outcome: 'FAILED', reason: errorCode };
  } catch (error) {
    logPasswordResetEvent(
      'password_reset.send_failed',
      {
        userId: knownUserId,
        tokenId,
        attempt: attemptNumber,
        errorCode: 'EMAIL_SEND_FAILED',
      },
      deps.now(),
    );
    throw error;
  }
}

async function processPasswordChangedJob(
  deps: PasswordResetWorkerDeps,
  data: PasswordChangedJobData,
  attemptNumber: number,
): Promise<PasswordResetJobOutcome> {
  try {
    const user = await deps.passwordResetRepository.findUserByIdForNotification(data.userId);
    if (!user) {
      return { outcome: 'IGNORED', reason: 'NO_ACCOUNT' };
    }

    const timeZone = await deps.passwordResetRepository.findPrimaryTimeZone(user.id);
    const result = await deps.sendPasswordChanged(
      {
        to: user.email,
        changedAt: new Date(data.changedAt),
        timeZone,
        device: describeDevice(data.userAgent),
        ipAddress: data.ip ?? 'an unknown IP address',
        forgotPasswordUrl: deps.buildForgotPasswordUrl(),
        replyTo: deps.emailReplyTo,
      },
      `password-changed-${data.tokenId}`,
    );

    if (result.ok) {
      logPasswordResetEvent(
        'password_reset.sent',
        { userId: user.id, tokenId: data.tokenId, reason: 'PASSWORD_CHANGED' },
        deps.now(),
      );
      return { outcome: 'SENT' };
    }

    const errorCode = result.errorCode ?? 'EMAIL_SEND_FAILED';
    logPasswordResetEvent(
      'password_reset.send_failed',
      {
        userId: user.id,
        tokenId: data.tokenId,
        reason: 'PASSWORD_CHANGED',
        attempt: attemptNumber,
        errorCode,
      },
      deps.now(),
    );

    if (
      !isPermanentPasswordResetEmailError(errorCode) &&
      attemptNumber < PASSWORD_RESET_JOB_ATTEMPTS
    ) {
      return { outcome: 'RETRY', reason: errorCode };
    }
    return { outcome: 'FAILED', reason: errorCode };
  } catch (error) {
    logPasswordResetEvent(
      'password_reset.send_failed',
      {
        userId: data.userId,
        tokenId: data.tokenId,
        reason: 'PASSWORD_CHANGED',
        attempt: attemptNumber,
        errorCode: 'EMAIL_SEND_FAILED',
      },
      deps.now(),
    );
    throw error;
  }
}
