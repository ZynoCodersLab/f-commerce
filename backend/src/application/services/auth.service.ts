import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { IAuthRepository } from '../../domain/repositories/auth.repository.js';
import { config } from '../../infrastructure/config.js';
import { User } from '../../domain/entities/user.entity.js';
import { DuplicateEmailError, UnauthorizedError, NotFoundError } from '../../domain/errors.js';
import { uniqueViolationConstraint } from './database-errors.js';
import { normaliseEmail } from '../../domain/email.js';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export class AuthService {
  constructor(private readonly authRepository: IAuthRepository) {}

  async register(
    email: string,
    password: string,
    name: string,
    businessName: string,
  ): Promise<AuthTokens> {
    email = normaliseEmail(email);
    const trimmedName = name.trim();
    const trimmedBusinessName = businessName.trim();
    const existingUser = await this.authRepository.findUserByEmail(email);
    if (existingUser) {
      throw new DuplicateEmailError('Email already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashed = await bcrypt.hash(password, salt);

    let user: User;
    try {
      user = await this.authRepository.createUser({
        email,
        passwordHash: hashed,
        name: trimmedName,
        nameConfirmedAt: new Date(),
        oauth: [],
        isActive: true,
      });
    } catch (error) {
      // Two registrations for the same address, in different letter cases, can
      // both pass the check above and collide on the lower email unique index.
      // The loser answers 409, not an opaque 500.
      const constraint = uniqueViolationConstraint(error);
      if (constraint === 'users_email_lower_unq' || constraint === 'users_email_unique') {
        throw new DuplicateEmailError('Email already exists');
      }
      throw error;
    }

    const business = await this.authRepository.createBusiness(trimmedBusinessName);

    await this.authRepository.createBusinessMember({
      businessId: business._id,
      userId: user.id,
      role: 'OWNER',
      status: 'ACTIVE',
    });

    return this.generateTokens(user.id, [{ businessId: business._id, role: 'OWNER' }]);
  }

  async login(email: string, password: string): Promise<AuthTokens> {
    const user = await this.authRepository.findUserByEmail(normaliseEmail(email));
    if (!user || !user.passwordHash) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedError('Invalid credentials');
    }

    const refreshTokenValue = randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const created = await this.authRepository.createLoginRefreshToken(
      user.id,
      user.passwordHash,
      refreshTokenValue,
      expiresAt,
    );
    if (created.status !== 'CREATED') {
      throw new UnauthorizedError('Invalid credentials');
    }

    const accessToken = jwt.sign(
      { userId: user.id, memberships: created.memberships },
      config.JWT_SECRET,
      { expiresIn: '15m' },
    );

    return { accessToken, refreshToken: refreshTokenValue };
  }

  async oauthLogin(
    email: string,
    name: string,
    provider: string,
    providerId: string,
  ): Promise<AuthTokens> {
    email = normaliseEmail(email);
    let user = await this.authRepository.findUserByEmail(email);

    if (user) {
      const providerExists = user.oauth?.some(
        (o) => o.provider === provider && o.providerId === providerId,
      );
      if (!providerExists) {
        const updatedOauth = [...(user.oauth || []), { provider, providerId }];
        await this.authRepository.updateUser(user.id, { oauth: updatedOauth });
        user.oauth = updatedOauth;
      }
    } else {
      try {
        user = await this.authRepository.createUser({
          email,
          name,
          oauth: [{ provider, providerId }],
          isActive: true,
        });
      } catch (error) {
        // The same address can race two first time OAuth logins; the loser sees
        // the existing account conflict instead of a 500.
        const constraint = uniqueViolationConstraint(error);
        if (constraint === 'users_email_lower_unq' || constraint === 'users_email_unique') {
          throw new DuplicateEmailError('Email already exists');
        }
        throw error;
      }

      const business = await this.authRepository.createBusiness(`${name}'s Business`);

      await this.authRepository.createBusinessMember({
        businessId: business._id,
        userId: user.id,
        role: 'OWNER',
        status: 'ACTIVE',
      });
    }

    return this.createTokensForUser(user);
  }

  /**
   * Tokens carry active memberships only. A removed member keeps a valid login
   * but no business claim, and a refresh rebuilds the claim list from the
   * database, so a stale access token never outlives the membership behind it.
   */
  private async createTokensForUser(user: User): Promise<AuthTokens> {
    const memberships = await this.activeMemberships(user.id);
    return this.generateTokens(user.id, memberships);
  }

  private async activeMemberships(
    userId: string,
  ): Promise<{ businessId: string; role: 'OWNER' | 'STAFF' }[]> {
    const members = (await this.authRepository.findUserBusinesses(userId)) as {
      businessId: string | { _id: string };
      role: string;
      status?: string;
    }[];

    return members
      .filter((m) => m.status === 'ACTIVE')
      .map((m) => ({
        businessId: (m.businessId as Record<string, unknown>)._id
          ? String((m.businessId as Record<string, unknown>)._id)
          : String(m.businessId),
        role: m.role === 'OWNER' ? 'OWNER' : 'STAFF',
      }));
  }

  /**
   * Tokens for a member who just accepted an invitation. That business is put
   * first so the client lands in it even when the account already belonged to
   * another one.
   */
  async issueTokensForUser(userId: string, preferredBusinessId: string): Promise<AuthTokens> {
    const memberships = await this.activeMemberships(userId);
    // Put the just accepted business first and keep the remaining order as the
    // database returned it, instead of relying on a non total sort comparator.
    const preferred = memberships.filter((m) => m.businessId === preferredBusinessId);
    const rest = memberships.filter((m) => m.businessId !== preferredBusinessId);
    return this.generateTokens(userId, [...preferred, ...rest]);
  }

  private async generateTokens(
    userId: string,
    memberships: { businessId: string; role: string }[],
  ): Promise<AuthTokens> {
    const accessToken = jwt.sign({ userId, memberships }, config.JWT_SECRET, { expiresIn: '15m' });

    const refreshTokenValue = randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await this.authRepository.createRefreshToken(userId, refreshTokenValue, expiresAt);

    return { accessToken, refreshToken: refreshTokenValue };
  }

  async refresh(token: string): Promise<AuthTokens> {
    const nextRefreshToken = randomBytes(40).toString('hex');
    const nextExpiresAt = new Date();
    nextExpiresAt.setDate(nextExpiresAt.getDate() + 7);

    const rotated = await this.authRepository.rotateRefreshToken(
      token,
      nextRefreshToken,
      nextExpiresAt,
    );
    if (rotated.status === 'INVALID') {
      throw new UnauthorizedError('Invalid refresh token');
    }
    if (rotated.status === 'INACTIVE') {
      throw new NotFoundError('User not found or inactive');
    }

    const accessToken = jwt.sign(
      { userId: rotated.userId, memberships: rotated.memberships },
      config.JWT_SECRET,
      { expiresIn: '15m' },
    );

    return { accessToken, refreshToken: nextRefreshToken };
  }

  async logout(token: string): Promise<void> {
    await this.authRepository.revokeRefreshToken(token);
  }

  async getProfile(userId: string) {
    const user = await this.authRepository.findUserById(userId);
    if (!user) throw new NotFoundError('User not found');

    // Only active memberships reach the client, matching the token path. A
    // removed member keeps a valid login but must not see a business they can no
    // longer open, so a future consumer of `businesses` cannot leak one either.
    const memberships = (await this.authRepository.findUserBusinesses(userId)) as {
      businessId: string | { _id: string };
      role: string;
      status?: string;
    }[];
    const businesses = memberships.filter((membership) => membership.status === 'ACTIVE');

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isActive: user.isActive,
        nameConfirmedAt: user.nameConfirmedAt ? user.nameConfirmedAt.toISOString() : null,
      },
      businesses,
    };
  }

  async updateOwnName(
    userId: string,
    name: string,
  ): Promise<{ name: string; nameConfirmedAt: string }> {
    const trimmedName = name.trim();
    const confirmedAt = new Date();
    const updated = await this.authRepository.updateUserName(userId, trimmedName, confirmedAt);
    if (!updated) {
      throw new NotFoundError('User not found');
    }
    return {
      name: updated.name,
      nameConfirmedAt: (updated.nameConfirmedAt ?? confirmedAt).toISOString(),
    };
  }
}
