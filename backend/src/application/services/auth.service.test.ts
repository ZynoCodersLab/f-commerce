import { describe, it, expect, vi, beforeEach, type Mocked } from 'vitest';
import { AuthService } from './auth.service.js';
import { IAuthRepository } from '../../domain/repositories/auth.repository.js';
import { User } from '../../domain/entities/user.entity.js';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { DuplicateEmailError, NotFoundError, UnauthorizedError } from '../../domain/errors.js';

vi.mock('bcrypt');
vi.mock('jsonwebtoken');

describe('AuthService', () => {
  let authService: AuthService;
  let mockAuthRepository: Mocked<IAuthRepository>;

  beforeEach(() => {
    vi.clearAllMocks();

    mockAuthRepository = {
      findUserByEmail: vi.fn(),
      createUser: vi.fn(),
      createBusiness: vi.fn(),
      findUserById: vi.fn(),
      updateUser: vi.fn(),
      updateUserName: vi.fn(),
      createBusinessMember: vi.fn(),
      findBusinessMember: vi.fn(),
      findUserBusinesses: vi.fn(),
      createRefreshToken: vi.fn(),
      findRefreshToken: vi.fn(),
      revokeRefreshToken: vi.fn(),
    } as unknown as Mocked<IAuthRepository>;

    authService = new AuthService(mockAuthRepository);
  });

  describe('register', () => {
    it('throws error if email already exists', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce({ id: '123' } as User);

      await expect(
        authService.register('test@test.com', 'pass', 'Test User', 'Test Biz'),
      ).rejects.toThrow(DuplicateEmailError);
    });

    // covers AC-3: registration stores trimmed names and confirms the owner name.
    it('creates user, business, member, and tokens successfully', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      vi.mocked(bcrypt.genSalt).mockResolvedValueOnce('salt' as never);
      vi.mocked(bcrypt.hash).mockResolvedValueOnce('hashed_pass' as never);

      mockAuthRepository.createUser.mockResolvedValueOnce({ id: 'user1' } as User);
      mockAuthRepository.createBusiness.mockResolvedValueOnce({ _id: 'biz1', name: 'Test Biz' });
      mockAuthRepository.createBusinessMember.mockResolvedValueOnce(undefined);
      mockAuthRepository.createRefreshToken.mockResolvedValueOnce(undefined);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([
        { businessId: { _id: 'biz1' }, role: 'OWNER', status: 'ACTIVE' },
      ]);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      const result = await authService.register(
        '  Test@TEST.com  ',
        'pass',
        '  Test User  ',
        '  Test Biz  ',
      );

      expect(mockAuthRepository.findUserByEmail).toHaveBeenCalledWith('test@test.com');
      expect(mockAuthRepository.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'test@test.com',
          name: 'Test User',
          nameConfirmedAt: expect.any(Date),
        }),
      );
      expect(mockAuthRepository.createBusiness).toHaveBeenCalledWith('Test Biz');
      expect(mockAuthRepository.createBusinessMember).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'OWNER' }),
      );
      expect(result.accessToken).toBe('access_token');
      expect(result.refreshToken).toBeDefined();
    });

    it('turns a duplicate lower email unique violation into a conflict', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      vi.mocked(bcrypt.genSalt).mockResolvedValueOnce('salt' as never);
      vi.mocked(bcrypt.hash).mockResolvedValueOnce('hashed_pass' as never);
      const violation = Object.assign(new Error('duplicate key value violates unique constraint'), {
        code: '23505',
        constraint: 'users_email_lower_unq',
      });
      mockAuthRepository.createUser.mockRejectedValueOnce(violation);

      await expect(
        authService.register('dup@example.com', 'pass', 'Dup User', 'Dup Biz'),
      ).rejects.toThrow(DuplicateEmailError);
    });

    it('turns the legacy email unique violation into a conflict', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      vi.mocked(bcrypt.genSalt).mockResolvedValueOnce('salt' as never);
      vi.mocked(bcrypt.hash).mockResolvedValueOnce('hashed_pass' as never);
      const violation = Object.assign(new Error('duplicate key value violates unique constraint'), {
        code: '23505',
        constraint: 'users_email_unique',
      });
      mockAuthRepository.createUser.mockRejectedValueOnce(violation);

      await expect(
        authService.register('dup@example.com', 'pass', 'Dup User', 'Dup Biz'),
      ).rejects.toThrow(DuplicateEmailError);
      expect(mockAuthRepository.createBusiness).not.toHaveBeenCalled();
    });

    it('does not turn unrelated unique violations into duplicate email conflicts', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      vi.mocked(bcrypt.genSalt).mockResolvedValueOnce('salt' as never);
      vi.mocked(bcrypt.hash).mockResolvedValueOnce('hashed_pass' as never);
      const violation = Object.assign(new Error('duplicate key value violates unique constraint'), {
        code: '23505',
        constraint: 'unrelated_unique_constraint',
      });
      mockAuthRepository.createUser.mockRejectedValueOnce(violation);

      await expect(
        authService.register('new@example.com', 'pass', 'New User', 'New Biz'),
      ).rejects.toBe(violation);
      expect(mockAuthRepository.createBusiness).not.toHaveBeenCalled();
    });

    it('keeps a unique violation without a constraint name as a server error', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      vi.mocked(bcrypt.genSalt).mockResolvedValueOnce('salt' as never);
      vi.mocked(bcrypt.hash).mockResolvedValueOnce('hashed_pass' as never);
      const violation = Object.assign(new Error('duplicate key value violates unique constraint'), {
        code: '23505',
      });
      mockAuthRepository.createUser.mockRejectedValueOnce(violation);

      await expect(
        authService.register('new@example.com', 'pass', 'New User', 'New Biz'),
      ).rejects.toBe(violation);
      expect(mockAuthRepository.createBusiness).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('normalizes the email before lookup', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      await expect(authService.login('  Test@TEST.com  ', 'pass')).rejects.toThrow(
        UnauthorizedError,
      );
      expect(mockAuthRepository.findUserByEmail).toHaveBeenCalledWith('test@test.com');
    });

    it('throws error for invalid password', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce({
        id: '123',
        passwordHash: 'hash',
      } as User);
      vi.mocked(bcrypt.compare).mockResolvedValueOnce(false as never);

      await expect(authService.login('test@test.com', 'wrong')).rejects.toThrow(UnauthorizedError);
    });

    it('returns tokens on successful login', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce({
        id: '123',
        passwordHash: 'hash',
      } as User);
      vi.mocked(bcrypt.compare).mockResolvedValueOnce(true as never);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([
        { businessId: 'biz1', role: 'OWNER', status: 'ACTIVE' },
      ]);
      mockAuthRepository.createRefreshToken.mockResolvedValueOnce(undefined);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      const result = await authService.login('test@test.com', 'pass');

      expect(result.accessToken).toBe('access_token');
      expect(result.refreshToken).toBeDefined();
    });
  });

  describe('issueTokensForUser', () => {
    it('puts the preferred business first and keeps the other memberships in order', async () => {
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([
        { businessId: 'biz-a', role: 'STAFF', status: 'ACTIVE' },
        { businessId: 'biz-b', role: 'OWNER', status: 'ACTIVE' },
        { businessId: 'biz-c', role: 'STAFF', status: 'ACTIVE' },
      ]);
      mockAuthRepository.createRefreshToken.mockResolvedValueOnce(undefined);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      await authService.issueTokensForUser('user-1', 'biz-b');

      const payload = vi.mocked(jwt.sign).mock.calls[0][0] as {
        memberships: { businessId: string }[];
      };
      expect(payload.memberships.map((membership) => membership.businessId)).toEqual([
        'biz-b',
        'biz-a',
        'biz-c',
      ]);
    });
  });

  describe('oauthLogin', () => {
    it('links account if user exists', async () => {
      const user = { id: '123', oauth: [] } as unknown as User;
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(user);
      mockAuthRepository.updateUser.mockResolvedValueOnce(undefined);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([]);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      await authService.oauthLogin('t@t.com', 'N', 'google', 'g123');

      expect(mockAuthRepository.updateUser).toHaveBeenCalledWith('123', {
        oauth: [{ provider: 'google', providerId: 'g123' }],
      });
    });

    it('creates user and business if new', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      mockAuthRepository.createUser.mockResolvedValueOnce({ id: 'user1' } as User);
      mockAuthRepository.createBusiness.mockResolvedValueOnce({ _id: 'biz1', name: 'N Business' });
      mockAuthRepository.createBusinessMember.mockResolvedValueOnce(undefined);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([]);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      await authService.oauthLogin('t@t.com', 'N', 'google', 'g123');

      expect(mockAuthRepository.createUser).toHaveBeenCalled();
      expect(mockAuthRepository.createBusiness).toHaveBeenCalled();
    });

    it.each(['users_email_lower_unq', 'users_email_unique'])(
      'turns a wrapped %s race into a duplicate email conflict',
      async (constraint) => {
        mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
        const driverError = Object.assign(new Error('duplicate key value'), {
          code: '23505',
          constraint,
        });
        const violation = new Error('Could not create user', { cause: driverError });
        mockAuthRepository.createUser.mockRejectedValueOnce(violation);

        await expect(
          authService.oauthLogin('new@example.com', 'New User', 'google', 'g123'),
        ).rejects.toThrow(DuplicateEmailError);
        expect(mockAuthRepository.createBusiness).not.toHaveBeenCalled();
      },
    );

    it('preserves an unrelated unique violation when creating an OAuth user', async () => {
      mockAuthRepository.findUserByEmail.mockResolvedValueOnce(null);
      const violation = Object.assign(new Error('duplicate key value'), {
        code: '23505',
        constraint: 'unrelated_unique_constraint',
      });
      mockAuthRepository.createUser.mockRejectedValueOnce(violation);

      await expect(
        authService.oauthLogin('new@example.com', 'New User', 'google', 'g123'),
      ).rejects.toBe(violation);
      expect(mockAuthRepository.createBusiness).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('throws if token not found', async () => {
      mockAuthRepository.findRefreshToken.mockResolvedValueOnce(null);
      await expect(authService.refresh('token')).rejects.toThrow(UnauthorizedError);
    });

    it('throws and revokes if token is expired', async () => {
      const expiredDate = new Date();
      expiredDate.setDate(expiredDate.getDate() - 1);
      mockAuthRepository.findRefreshToken.mockResolvedValueOnce({
        revoked: false,
        expiresAt: expiredDate,
      });

      await expect(authService.refresh('token')).rejects.toThrow(UnauthorizedError);
      expect(mockAuthRepository.revokeRefreshToken).toHaveBeenCalledWith('token');
    });

    it('issues new tokens on success', async () => {
      const validDate = new Date();
      validDate.setDate(validDate.getDate() + 1);
      mockAuthRepository.findRefreshToken.mockResolvedValueOnce({
        userId: 'u1',
        revoked: false,
        expiresAt: validDate,
      });
      mockAuthRepository.findUserById.mockResolvedValueOnce({ id: 'u1', isActive: true } as User);
      mockAuthRepository.revokeRefreshToken.mockResolvedValueOnce(undefined);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([]);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      const result = await authService.refresh('token');

      expect(mockAuthRepository.revokeRefreshToken).toHaveBeenCalledWith('token');
      expect(result.accessToken).toBe('access_token');
    });

    // covers AC-17: the refresh handler rebuilds the claim list through the
    // ACTIVE filter, so a removed membership never reappears in a token.
    it('rebuilds tokens with only ACTIVE memberships', async () => {
      const validDate = new Date();
      validDate.setDate(validDate.getDate() + 1);
      mockAuthRepository.findRefreshToken.mockResolvedValueOnce({
        userId: 'u1',
        revoked: false,
        expiresAt: validDate,
      });
      mockAuthRepository.findUserById.mockResolvedValueOnce({ id: 'u1', isActive: true } as User);
      mockAuthRepository.revokeRefreshToken.mockResolvedValueOnce(undefined);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([
        { businessId: 'biz1', role: 'OWNER', status: 'ACTIVE' },
        { businessId: 'biz2', role: 'STAFF', status: 'REMOVED' },
      ]);
      vi.mocked(jwt.sign).mockReturnValue('access_token' as unknown as void);

      await authService.refresh('token');

      expect(jwt.sign).toHaveBeenCalledWith(
        { userId: 'u1', memberships: [{ businessId: 'biz1', role: 'OWNER' }] },
        expect.anything(),
        expect.anything(),
      );
    });
  });

  describe('logout', () => {
    it('revokes token', async () => {
      mockAuthRepository.revokeRefreshToken.mockResolvedValueOnce(undefined);
      await authService.logout('token');
      expect(mockAuthRepository.revokeRefreshToken).toHaveBeenCalledWith('token');
    });
  });

  describe('getProfile', () => {
    it('returns the user with nameConfirmedAt and only active businesses (AC-6)', async () => {
      const confirmedAt = new Date('2026-12-04T08:00:00.000Z');
      mockAuthRepository.findUserById.mockResolvedValueOnce({
        id: 'u1',
        email: 'e',
        name: 'n',
        nameConfirmedAt: confirmedAt,
        isActive: true,
      } as User);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([
        { businessId: 'b1', status: 'ACTIVE' },
        { businessId: 'b2', status: 'REMOVED' },
      ]);

      const result = await authService.getProfile('u1');

      expect(result.user).toEqual({
        id: 'u1',
        email: 'e',
        name: 'n',
        isActive: true,
        nameConfirmedAt: confirmedAt.toISOString(),
      });
      expect(result.businesses).toHaveLength(1);
    });

    it('returns null nameConfirmedAt when the user name is unconfirmed (AC-6)', async () => {
      mockAuthRepository.findUserById.mockResolvedValueOnce({
        id: 'u1',
        email: 'e',
        name: 'e',
        nameConfirmedAt: null,
        isActive: true,
      } as User);
      mockAuthRepository.findUserBusinesses.mockResolvedValueOnce([]);

      const result = await authService.getProfile('u1');

      expect(result.user.nameConfirmedAt).toBeNull();
    });
  });

  describe('updateOwnName', () => {
    it('trims the name and updates with one confirmedAt timestamp (AC-7)', async () => {
      mockAuthRepository.updateUserName.mockImplementationOnce(
        async (_id, trimmed, confirmedAt) => {
          return {
            id: 'u1',
            email: 'owner@shop.com',
            name: trimmed,
            nameConfirmedAt: confirmedAt,
            oauth: [],
            isActive: true,
            createdAt: confirmedAt,
            updatedAt: confirmedAt,
          };
        },
      );

      const result = await authService.updateOwnName('u1', '  Farhana Rahman  ');

      expect(mockAuthRepository.updateUserName).toHaveBeenCalledWith(
        'u1',
        'Farhana Rahman',
        expect.any(Date),
      );
      const passedDate = mockAuthRepository.updateUserName.mock.calls[0][2];
      expect(result).toEqual({
        name: 'Farhana Rahman',
        nameConfirmedAt: passedDate.toISOString(),
      });
    });

    it('throws NotFoundError when user is missing or inactive (AC-7)', async () => {
      mockAuthRepository.updateUserName.mockResolvedValueOnce(null);

      await expect(authService.updateOwnName('missing', 'Farhana')).rejects.toThrow(NotFoundError);
    });
  });
});
