import bcrypt from 'bcrypt';
import type { PasswordResetVerifyResponse } from '@f-commerce/contracts';
import type { IPasswordResetRepository } from '../../domain/repositories/password-reset.repository.js';
import {
  getPasswordResetTokenState,
  hashPasswordResetToken,
} from '../../domain/password-reset-token.js';
import type { PasswordChangedJobData } from './password-reset-job.js';
import { logPasswordResetEvent } from './password-reset-logger.js';

export type VerifyPasswordResetResult =
  | { ok: true; data: PasswordResetVerifyResponse }
  | { ok: false; userId?: string; tokenId?: string; reason: string };

export type ConfirmPasswordResetServiceResult =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; userId?: string; tokenId?: string; reason: string };

export interface ConfirmPasswordResetParams {
  token: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
}

export interface PasswordResetServiceDeps {
  passwordResetRepository: IPasswordResetRepository;
  enqueuePasswordChanged?: (data: PasswordChangedJobData) => Promise<boolean>;
  now?: () => Date;
}

export class PasswordResetService {
  private readonly repository: IPasswordResetRepository;
  private readonly enqueuePasswordChanged?: (data: PasswordChangedJobData) => Promise<boolean>;
  private readonly now: () => Date;

  constructor(deps: PasswordResetServiceDeps) {
    this.repository = deps.passwordResetRepository;
    this.enqueuePasswordChanged = deps.enqueuePasswordChanged;
    this.now = deps.now ?? (() => new Date());
  }

  /**
   * Read only pre check for `/reset-password`. Returns the full email and
   * expiry only when the token is live and the account is active with a password.
   */
  async verify(token: string): Promise<VerifyPasswordResetResult> {
    const tokenHash = hashPasswordResetToken(token);
    const record = await this.repository.findTokenByHash(tokenHash);
    if (!record) {
      return { ok: false, reason: 'NOT_FOUND' };
    }

    const state = getPasswordResetTokenState(record, this.now());
    if (state !== 'LIVE') {
      return { ok: false, userId: record.userId, tokenId: record.id, reason: state };
    }

    if (!record.userIsActive) {
      return { ok: false, userId: record.userId, tokenId: record.id, reason: 'INACTIVE' };
    }

    if (!record.userHasPassword) {
      return { ok: false, userId: record.userId, tokenId: record.id, reason: 'NO_PASSWORD' };
    }

    return {
      ok: true,
      data: {
        email: record.userEmail,
        expiresAt: record.expiresAt.toISOString(),
      },
    };
  }

  /**
   * Pre checks the token, hashes the new password outside the transaction
   * (bcrypt cost 10, matching registration), then consumes the token, updates
   * the password, and revokes every refresh token atomically (spec 0014 AC-8).
   */
  async confirm(params: ConfirmPasswordResetParams): Promise<ConfirmPasswordResetServiceResult> {
    const tokenHash = hashPasswordResetToken(params.token);
    const record = await this.repository.findTokenByHash(tokenHash);
    if (!record) {
      return { ok: false, reason: 'NOT_FOUND' };
    }

    const state = getPasswordResetTokenState(record, this.now());
    if (state !== 'LIVE') {
      return { ok: false, userId: record.userId, tokenId: record.id, reason: state };
    }

    if (!record.userIsActive) {
      return { ok: false, userId: record.userId, tokenId: record.id, reason: 'INACTIVE' };
    }

    if (!record.userHasPassword) {
      return { ok: false, userId: record.userId, tokenId: record.id, reason: 'NO_PASSWORD' };
    }

    const salt = await bcrypt.genSalt(10);
    const newPasswordHash = await bcrypt.hash(params.password, salt);

    const committed = await this.repository.confirmReset({
      tokenId: record.id,
      userId: record.userId,
      newPasswordHash,
    });

    if (!committed.ok) {
      return {
        ok: false,
        userId: record.userId,
        tokenId: record.id,
        reason: committed.reason,
      };
    }

    if (this.enqueuePasswordChanged) {
      const queued = await this.enqueuePasswordChanged({
        kind: 'PASSWORD_CHANGED',
        userId: committed.userId,
        tokenId: committed.tokenId,
        changedAt: committed.changedAt.toISOString(),
        ip: params.ip,
        userAgent: params.userAgent,
      }).catch(() => false);

      if (!queued) {
        logPasswordResetEvent(
          'password_reset.send_failed',
          {
            userId: committed.userId,
            tokenId: committed.tokenId,
            reason: 'PASSWORD_CHANGED_QUEUE_UNAVAILABLE',
            errorCode: 'PASSWORD_RESET_UNAVAILABLE',
          },
          this.now(),
        );
      }
    }

    return { ok: true, userId: committed.userId, tokenId: committed.tokenId };
  }
}
