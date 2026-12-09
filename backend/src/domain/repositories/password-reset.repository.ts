export type PasswordResetSkipReason = 'NO_ACCOUNT' | 'INACTIVE' | 'NO_PASSWORD';

export interface PasswordResetUserEligibility {
  id: string;
  email: string;
  isActive: boolean;
  hasPassword: boolean;
}

export interface PasswordResetNotificationUser {
  id: string;
  email: string;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  requestIp: string | null;
  requestUserAgent: string | null;
  createdAt: Date;
}

export interface PasswordResetTokenWithUser extends PasswordResetTokenRecord {
  userEmail: string;
  userIsActive: boolean;
  userHasPassword: boolean;
}

export type IssuePasswordResetTokenResult =
  | { status: 'ISSUED'; token: PasswordResetTokenRecord; email: string }
  | { status: 'SKIPPED'; reason: PasswordResetSkipReason }
  | { status: 'STALE' };

export type ConfirmPasswordResetResult =
  | { ok: true; userId: string; tokenId: string; changedAt: Date }
  | { ok: false; reason: 'INELIGIBLE' | 'TOKEN_NOT_LIVE' };

export interface IssuePasswordResetTokenInput {
  userId: string;
  tokenHash: string;
  ttlMinutes: number;
  requestIp: string | null;
  requestUserAgent: string | null;
  requestedAt?: Date;
}

export interface ConfirmPasswordResetInput {
  tokenId: string;
  userId: string;
  newPasswordHash: string;
}

export interface IPasswordResetRepository {
  findUserEligibilityByEmail(email: string): Promise<PasswordResetUserEligibility | null>;
  findUserByIdForNotification(userId: string): Promise<PasswordResetNotificationUser | null>;
  issueToken(input: IssuePasswordResetTokenInput): Promise<IssuePasswordResetTokenResult>;
  findTokenById(tokenId: string): Promise<PasswordResetTokenWithUser | null>;
  findTokenByHash(tokenHash: string): Promise<PasswordResetTokenWithUser | null>;
  confirmReset(input: ConfirmPasswordResetInput): Promise<ConfirmPasswordResetResult>;
  findPrimaryTimeZone(userId: string): Promise<string>;
}
