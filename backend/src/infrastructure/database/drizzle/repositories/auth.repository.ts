import { eq, and, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { users, businesses, businessMembers, refreshTokens } from '../schema.js';
import type { User } from '../../../../domain/entities/user.entity.js';
import {
  IAuthRepository,
  type CreateLoginRefreshTokenResult,
  type RotateRefreshTokenResult,
} from '../../../../domain/repositories/auth.repository.js';
import { normaliseEmail } from '../../../../domain/email.js';

function toUser(row: typeof users.$inferSelect): User {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash ?? undefined,
    name: row.name,
    nameConfirmedAt: row.nameConfirmedAt ?? null,
    oauth: row.oauth,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleAuthRepository implements IAuthRepository {
  /** Email is compared case insensitively, so sign in never depends on casing. */
  async findUserByEmail(email: string): Promise<User | null> {
    const result = await getDb()
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email.trim()})`);
    return result.length > 0 ? toUser(result[0]) : null;
  }

  async findUserById(userId: string): Promise<User | null> {
    const result = await getDb().select().from(users).where(eq(users.id, userId));
    return result.length > 0 ? toUser(result[0]) : null;
  }

  async createUser(userData: Partial<User>): Promise<User> {
    const result = await getDb()
      .insert(users)
      .values({
        email: normaliseEmail(userData.email ?? ''),
        name: userData.name ?? '',
        nameConfirmedAt: userData.nameConfirmedAt ?? null,
        passwordHash: userData.passwordHash ?? null,
        oauth: userData.oauth ?? [],
        isActive: userData.isActive ?? true,
      })
      .returning();
    if (result.length === 0) {
      throw new Error('Failed to create user');
    }
    return toUser(result[0]);
  }

  async updateUser(userId: string, data: Partial<User>): Promise<void> {
    const changes: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (data.email !== undefined) changes.email = normaliseEmail(data.email);
    if (data.passwordHash !== undefined) changes.passwordHash = data.passwordHash;
    if (data.name !== undefined) changes.name = data.name;
    if (data.nameConfirmedAt !== undefined) changes.nameConfirmedAt = data.nameConfirmedAt;
    if (data.oauth !== undefined) changes.oauth = data.oauth;
    if (data.isActive !== undefined) changes.isActive = data.isActive;

    await getDb().update(users).set(changes).where(eq(users.id, userId));
  }

  async updateUserName(userId: string, name: string, confirmedAt: Date): Promise<User | null> {
    const result = await getDb()
      .update(users)
      .set({
        name,
        nameConfirmedAt: confirmedAt,
        updatedAt: confirmedAt,
      })
      .where(and(eq(users.id, userId), eq(users.isActive, true)))
      .returning();
    return result.length > 0 ? toUser(result[0]) : null;
  }

  async createBusiness(name: string): Promise<{ _id: string; name: string }> {
    const result = await getDb().insert(businesses).values({ name }).returning({
      _id: businesses.id,
      name: businesses.name,
    });
    if (result.length === 0) {
      throw new Error('Failed to create business');
    }
    return result[0];
  }

  async createBusinessMember(data: {
    businessId: string;
    userId: string;
    role: 'OWNER' | 'STAFF';
    status: 'ACTIVE' | 'INVITED' | 'REMOVED';
  }): Promise<void> {
    await getDb().insert(businessMembers).values({
      businessId: data.businessId,
      userId: data.userId,
      role: data.role,
      status: data.status,
    });
  }

  async findBusinessMember(businessId: string, userId: string): Promise<unknown | null> {
    const result = await getDb()
      .select()
      .from(businessMembers)
      .where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, userId)));
    return result.length > 0 ? result[0] : null;
  }

  /**
   * Memberships with their business, shaped like the populated documents the
   * auth service and client already expect.
   */
  async findUserBusinesses(userId: string): Promise<unknown[]> {
    const rows = await getDb()
      .select({
        id: businessMembers.id,
        role: businessMembers.role,
        status: businessMembers.status,
        businessId: businesses.id,
        businessName: businesses.name,
        currency: businesses.currency,
        logoUrl: businesses.logoUrl,
        address: businesses.address,
        onboardingComplete: businesses.onboardingComplete,
        createdAt: businesses.createdAt,
        updatedAt: businesses.updatedAt,
      })
      .from(businessMembers)
      .innerJoin(businesses, eq(businessMembers.businessId, businesses.id))
      .where(eq(businessMembers.userId, userId));

    return rows.map((row) => ({
      _id: row.id,
      role: row.role,
      status: row.status,
      businessId: {
        _id: row.businessId,
        name: row.businessName,
        currency: row.currency,
        logoUrl: row.logoUrl || null,
        address: row.address,
        onboardingComplete: row.onboardingComplete,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    }));
  }

  async createRefreshToken(userId: string, token: string, expiresAt: Date): Promise<void> {
    await getDb().insert(refreshTokens).values({ userId, token, expiresAt });
  }

  private async readActiveMemberships(
    tx: Pick<ReturnType<typeof getDb>, 'select'>,
    userId: string,
  ): Promise<{ businessId: string; role: 'OWNER' | 'STAFF' }[]> {
    const activeMembers = await tx
      .select({
        businessId: businessMembers.businessId,
        role: businessMembers.role,
      })
      .from(businessMembers)
      .where(and(eq(businessMembers.userId, userId), eq(businessMembers.status, 'ACTIVE')));

    return activeMembers.map((member) => ({
      businessId: member.businessId,
      role: member.role === 'OWNER' ? 'OWNER' : 'STAFF',
    }));
  }

  /**
   * Finalise password login under a user `FOR SHARE` lock so an in-flight
   * password reset (`FOR UPDATE`) cannot commit a new hash before login inserts
   * a refresh token against the old password (spec 0014 AC-8).
   */
  async createLoginRefreshToken(
    userId: string,
    expectedPasswordHash: string,
    token: string,
    expiresAt: Date,
  ): Promise<CreateLoginRefreshTokenResult> {
    return getDb().transaction(async (tx) => {
      // Uniform lock order: lock `users` before reading memberships or writing `refresh_tokens`.
      const lockedUser = await tx.execute(
        sql`select id, password_hash from ${users} where id = ${userId} for share`,
      );
      const userRow = (lockedUser.rows ?? [])[0] as unknown as
        { id: string; password_hash: string | null } | undefined;
      if (!userRow || !userRow.password_hash || userRow.password_hash !== expectedPasswordHash) {
        return { status: 'INVALID' };
      }

      const memberships = await this.readActiveMemberships(tx, userRow.id);
      await tx.insert(refreshTokens).values({
        userId: userRow.id,
        token,
        expiresAt,
      });

      return { status: 'CREATED', memberships };
    });
  }

  /**
   * Rotate a refresh token inside one transaction, locking `users` `FOR SHARE`
   * before touching `refresh_tokens`. Parallel refreshes on different devices
   * proceed concurrently, duplicate refreshes on the same token are single use,
   * and any refresh racing a password reset confirm (`FOR UPDATE`) either sees
   * its token already revoked or commits before confirm revokes the new token
   * (spec 0014 AC-8).
   */
  async rotateRefreshToken(
    currentToken: string,
    nextToken: string,
    nextExpiresAt: Date,
  ): Promise<RotateRefreshTokenResult> {
    return getDb().transaction(async (tx) => {
      const existing = await tx
        .select({
          userId: refreshTokens.userId,
          revoked: refreshTokens.revoked,
        })
        .from(refreshTokens)
        .where(eq(refreshTokens.token, currentToken))
        .limit(1);

      const tokenRow = existing[0];
      if (!tokenRow || tokenRow.revoked) {
        return { status: 'INVALID' };
      }

      // Uniform lock order: lock `users` before taking any write lock on `refresh_tokens`.
      const lockedUser = await tx.execute(
        sql`select id, is_active from ${users} where id = ${tokenRow.userId} for share`,
      );
      const userRow = (lockedUser.rows ?? [])[0] as unknown as
        { id: string; is_active: boolean } | undefined;
      if (!userRow) {
        return { status: 'INACTIVE' };
      }

      const revoked = await tx.execute(
        sql`update ${refreshTokens}
            set revoked = true
            where token = ${currentToken}
              and revoked = false
            returning id, (expires_at > now()) as is_unexpired`,
      );
      const revokedRow = (revoked.rows ?? [])[0] as unknown as
        { id: string; is_unexpired: boolean } | undefined;
      if (!revokedRow || !revokedRow.is_unexpired) {
        return { status: 'INVALID' };
      }

      if (!userRow.is_active) {
        return { status: 'INACTIVE' };
      }

      const memberships = await this.readActiveMemberships(tx, userRow.id);

      await tx.insert(refreshTokens).values({
        userId: userRow.id,
        token: nextToken,
        expiresAt: nextExpiresAt,
      });

      return {
        status: 'ROTATED',
        userId: userRow.id,
        memberships,
      };
    });
  }

  async revokeRefreshToken(token: string): Promise<void> {
    await getDb()
      .update(refreshTokens)
      .set({ revoked: true })
      .where(eq(refreshTokens.token, token));
  }
}
