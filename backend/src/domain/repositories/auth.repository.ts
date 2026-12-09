import { User } from '../entities/user.entity.js';

export type CreateLoginRefreshTokenResult =
  | {
      status: 'CREATED';
      memberships: { businessId: string; role: 'OWNER' | 'STAFF' }[];
    }
  | { status: 'INVALID' };

export type RotateRefreshTokenResult =
  | {
      status: 'ROTATED';
      userId: string;
      memberships: { businessId: string; role: 'OWNER' | 'STAFF' }[];
    }
  | { status: 'INVALID' }
  | { status: 'INACTIVE' };

export interface IAuthRepository {
  findUserByEmail(email: string): Promise<User | null>;
  createUser(userData: Partial<User>): Promise<User>;
  createBusiness(name: string): Promise<{ _id: string; name: string }>;
  findUserById(userId: string): Promise<User | null>;
  updateUser(userId: string, data: Partial<User>): Promise<void>;
  updateUserName(userId: string, name: string, confirmedAt: Date): Promise<User | null>;
  createBusinessMember(data: {
    businessId: string;
    userId: string;
    role: 'OWNER' | 'STAFF';
    status: 'ACTIVE' | 'INVITED' | 'REMOVED';
  }): Promise<void>;
  findBusinessMember(businessId: string, userId: string): Promise<unknown | null>;
  findUserBusinesses(userId: string): Promise<unknown[]>;
  createRefreshToken(userId: string, token: string, expiresAt: Date): Promise<void>;
  createLoginRefreshToken(
    userId: string,
    expectedPasswordHash: string,
    token: string,
    expiresAt: Date,
  ): Promise<CreateLoginRefreshTokenResult>;
  rotateRefreshToken(
    currentToken: string,
    nextToken: string,
    nextExpiresAt: Date,
  ): Promise<RotateRefreshTokenResult>;
  revokeRefreshToken(token: string): Promise<void>;
}
