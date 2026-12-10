import { and, asc, eq, sql } from 'drizzle-orm';
import { resolveTimeZone } from '@f-commerce/contracts';
import { getDb } from '../client.js';
import {
  businessMembers,
  businesses,
  passwordResetTokens,
  refreshTokens,
  users,
} from '../schema.js';
import { normaliseEmail } from '../../../../domain/email.js';
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '../../../../domain/timezone.js';
import type {
  ConfirmPasswordResetInput,
  ConfirmPasswordResetResult,
  IPasswordResetRepository,
  IssuePasswordResetTokenInput,
  IssuePasswordResetTokenResult,
  PasswordResetNotificationUser,
  PasswordResetTokenRecord,
  PasswordResetTokenWithUser,
  PasswordResetUserEligibility,
} from '../../../../domain/repositories/password-reset.repository.js';

function toDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

function toNullableDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return toDate(value);
}

interface LockedUserRow {
  id: string;
  email: string;
  is_active: boolean;
  password_hash: string | null;
}

interface InsertedTokenRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: unknown;
  used_at: unknown;
  revoked_at: unknown;
  request_ip: string | null;
  request_user_agent: string | null;
  created_at: unknown;
}

function toTokenRecord(row: InsertedTokenRow): PasswordResetTokenRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: toDate(row.expires_at),
    usedAt: toNullableDate(row.used_at),
    revokedAt: toNullableDate(row.revoked_at),
    requestIp: row.request_ip,
    requestUserAgent: row.request_user_agent,
    createdAt: toDate(row.created_at),
  };
}

export class DrizzlePasswordResetRepository implements IPasswordResetRepository {
  async findUserEligibilityByEmail(email: string): Promise<PasswordResetUserEligibility | null> {
    const normalised = normaliseEmail(email);
    const rows = await getDb()
      .select({
        id: users.id,
        email: users.email,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${normalised}`)
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      id: row.id,
      email: row.email,
      isActive: row.isActive,
      hasPassword: row.passwordHash !== null,
    };
  }

  async findUserByIdForNotification(userId: string): Promise<PasswordResetNotificationUser | null> {
    const rows = await getDb()
      .select({
        id: users.id,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return rows[0] ?? null;
  }

  /**
   * Lock the user row `FOR UPDATE`, re check eligibility, revoke any earlier
   * live reset token, and insert the new hashed token in one transaction.
   * Uniform lock order (`users` first) prevents deadlocks with confirm and refresh.
   */
  async issueToken(input: IssuePasswordResetTokenInput): Promise<IssuePasswordResetTokenResult> {
    return getDb().transaction(async (tx) => {
      const locked = await tx.execute(
        sql`select id, email, is_active, password_hash from ${users} where id = ${input.userId} for update`,
      );
      const userRow = (locked.rows ?? [])[0] as unknown as LockedUserRow | undefined;
      if (!userRow) return { status: 'SKIPPED', reason: 'NO_ACCOUNT' };
      if (!userRow.is_active) return { status: 'SKIPPED', reason: 'INACTIVE' };
      if (userRow.password_hash === null) return { status: 'SKIPPED', reason: 'NO_PASSWORD' };

      if (input.requestedAt) {
        const newer = await tx.execute(
          sql`select 1 from ${passwordResetTokens}
              where user_id = ${input.userId}
                and requested_at > ${input.requestedAt}
              limit 1`,
        );
        if ((newer.rows ?? []).length > 0) {
          return { status: 'STALE' };
        }
      }

      await tx.execute(
        sql`update ${passwordResetTokens}
            set revoked_at = now()
            where user_id = ${input.userId}
              and used_at is null
              and revoked_at is null`,
      );

      const inserted = await tx.execute(
        sql`insert into ${passwordResetTokens} (
              user_id,
              token_hash,
              expires_at,
              request_ip,
              request_user_agent,
              requested_at
            ) values (
              ${input.userId},
              ${input.tokenHash},
              now() + make_interval(mins => ${input.ttlMinutes}),
              ${input.requestIp},
              ${input.requestUserAgent},
              coalesce(${input.requestedAt ?? null}, now())
            )
            returning id, user_id, token_hash, expires_at, used_at, revoked_at, request_ip, request_user_agent, created_at`,
      );

      const row = (inserted.rows ?? [])[0] as unknown as InsertedTokenRow | undefined;
      if (!row) {
        throw new Error('Failed to insert password reset token');
      }

      return {
        status: 'ISSUED',
        token: toTokenRecord(row),
        email: userRow.email,
      };
    });
  }

  async findTokenById(tokenId: string): Promise<PasswordResetTokenWithUser | null> {
    const rows = await getDb()
      .select({
        id: passwordResetTokens.id,
        userId: passwordResetTokens.userId,
        tokenHash: passwordResetTokens.tokenHash,
        expiresAt: passwordResetTokens.expiresAt,
        usedAt: passwordResetTokens.usedAt,
        revokedAt: passwordResetTokens.revokedAt,
        requestIp: passwordResetTokens.requestIp,
        requestUserAgent: passwordResetTokens.requestUserAgent,
        createdAt: passwordResetTokens.createdAt,
        userEmail: users.email,
        userIsActive: users.isActive,
        userPasswordHash: users.passwordHash,
      })
      .from(passwordResetTokens)
      .innerJoin(users, eq(passwordResetTokens.userId, users.id))
      .where(eq(passwordResetTokens.id, tokenId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      id: row.id,
      userId: row.userId,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      usedAt: row.usedAt,
      revokedAt: row.revokedAt,
      requestIp: row.requestIp,
      requestUserAgent: row.requestUserAgent,
      createdAt: row.createdAt,
      userEmail: row.userEmail,
      userIsActive: row.userIsActive,
      userHasPassword: row.userPasswordHash !== null,
    };
  }

  async findTokenByHash(tokenHash: string): Promise<PasswordResetTokenWithUser | null> {
    const rows = await getDb()
      .select({
        id: passwordResetTokens.id,
        userId: passwordResetTokens.userId,
        tokenHash: passwordResetTokens.tokenHash,
        expiresAt: passwordResetTokens.expiresAt,
        usedAt: passwordResetTokens.usedAt,
        revokedAt: passwordResetTokens.revokedAt,
        requestIp: passwordResetTokens.requestIp,
        requestUserAgent: passwordResetTokens.requestUserAgent,
        createdAt: passwordResetTokens.createdAt,
        userEmail: users.email,
        userIsActive: users.isActive,
        userPasswordHash: users.passwordHash,
      })
      .from(passwordResetTokens)
      .innerJoin(users, eq(passwordResetTokens.userId, users.id))
      .where(eq(passwordResetTokens.tokenHash, tokenHash))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      id: row.id,
      userId: row.userId,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      usedAt: row.usedAt,
      revokedAt: row.revokedAt,
      requestIp: row.requestIp,
      requestUserAgent: row.requestUserAgent,
      createdAt: row.createdAt,
      userEmail: row.userEmail,
      userIsActive: row.userIsActive,
      userHasPassword: row.userPasswordHash !== null,
    };
  }

  /**
   * Atomically lock the user row `FOR UPDATE`, re check eligibility, mark the
   * reset token used once, update `password_hash`, and revoke every active
   * refresh token belonging to that user (spec 0014 AC-8).
   */
  async confirmReset(input: ConfirmPasswordResetInput): Promise<ConfirmPasswordResetResult> {
    return getDb().transaction(async (tx) => {
      const locked = await tx.execute(
        sql`select id, email, is_active, password_hash from ${users} where id = ${input.userId} for update`,
      );
      const userRow = (locked.rows ?? [])[0] as unknown as LockedUserRow | undefined;
      if (!userRow || !userRow.is_active || userRow.password_hash === null) {
        return { ok: false, reason: 'INELIGIBLE' };
      }

      const consumed = await tx.execute(
        sql`update ${passwordResetTokens}
            set used_at = now()
            where id = ${input.tokenId}
              and user_id = ${input.userId}
              and used_at is null
              and revoked_at is null
              and expires_at > now()
            returning id, used_at`,
      );
      const consumedRow = (consumed.rows ?? [])[0] as { id: string; used_at: unknown } | undefined;
      if (!consumedRow) {
        return { ok: false, reason: 'TOKEN_NOT_LIVE' };
      }

      await tx.execute(
        sql`update ${users}
            set password_hash = ${input.newPasswordHash},
                updated_at = now()
            where id = ${input.userId}`,
      );

      await tx.execute(
        sql`update ${refreshTokens}
            set revoked = true
            where user_id = ${input.userId}
              and revoked = false`,
      );

      return {
        ok: true,
        userId: input.userId,
        tokenId: input.tokenId,
        changedAt: toDate(consumedRow.used_at),
      };
    });
  }

  /**
   * Timezone of the user's earliest ACTIVE business membership (by `created_at`,
   * then `id`), validated through `isValidTimeZone` and falling back to
   * `Asia/Dhaka` (spec 0014 AC-4, AC-10).
   */
  async findPrimaryTimeZone(userId: string): Promise<string> {
    const rows = await getDb()
      .select({ timezone: businesses.timezone })
      .from(businessMembers)
      .innerJoin(businesses, eq(businessMembers.businessId, businesses.id))
      .where(and(eq(businessMembers.userId, userId), eq(businessMembers.status, 'ACTIVE')))
      .orderBy(asc(businessMembers.createdAt), asc(businessMembers.id))
      .limit(1);

    const raw = rows[0]?.timezone;
    if (!isValidTimeZone(raw)) return DEFAULT_TIME_ZONE;
    return resolveTimeZone(raw as string) ?? DEFAULT_TIME_ZONE;
  }
}
