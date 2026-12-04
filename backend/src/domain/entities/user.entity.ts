import { BaseEntity } from './base.entity.js';

export enum UserRole {
  OWNER = 'OWNER',
  STAFF = 'STAFF',
}

export interface User extends BaseEntity {
  email: string;
  /** Absent for accounts that only sign in through an OAuth provider. */
  passwordHash?: string;
  name: string;
  /** Server timestamp recording when the user's display name was confirmed, or null when unconfirmed. */
  nameConfirmedAt: Date | null;
  oauth: { provider: string; providerId: string }[];
  isActive: boolean;
}
