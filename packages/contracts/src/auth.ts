import { z } from 'zod';

import { IsoDateTimeSchema } from './datetime.js';
import { EmailSchema } from './email.js';
import { BusinessNameSchema, PersonNameSchema } from './name.js';

/** Lifespan of a single use password reset link in minutes (spec 0014 AC-5). */
export const PASSWORD_RESET_TTL_MINUTES = 60;

/** Base64url encoding of 32 random bytes without padding (43 characters). */
export const PASSWORD_RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Shared password rule for registration, invite accept, and password reset (spec 0014 AC-18). */
export const NewPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

export const PasswordResetTokenSchema = z
  .string()
  .regex(PASSWORD_RESET_TOKEN_PATTERN, 'This link is no longer valid.');

export const RegisterSchema = z.object({
  email: EmailSchema,
  password: NewPasswordSchema,
  name: PersonNameSchema,
  businessName: BusinessNameSchema,
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, 'Password is required'),
});

export const OAuthLoginSchema = z.object({
  email: EmailSchema,
  name: z.string().min(1, 'Name is required'),
  providerId: z.string().min(1, 'Provider ID is required'),
});

export const UpdateOwnNameSchema = z.object({
  name: PersonNameSchema,
});

export const PasswordResetRequestSchema = z.object({
  email: EmailSchema,
});

export const PasswordResetVerifySchema = z.object({
  token: PasswordResetTokenSchema,
});

export const PasswordResetConfirmSchema = z.object({
  token: PasswordResetTokenSchema,
  password: NewPasswordSchema,
});

export const PasswordResetVerifyResponseSchema = z.object({
  email: z.string(),
  expiresAt: IsoDateTimeSchema,
});

export const PasswordResetErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  RESET_LINK_INVALID: 'RESET_LINK_INVALID',
  RATE_LIMITED: 'RATE_LIMITED',
  PASSWORD_RESET_UNAVAILABLE: 'PASSWORD_RESET_UNAVAILABLE',
} as const;

export type PasswordResetErrorCodeType =
  (typeof PasswordResetErrorCode)[keyof typeof PasswordResetErrorCode];

export type RegisterRequest = z.infer<typeof RegisterSchema>;
export type LoginRequest = z.infer<typeof LoginSchema>;
export type OAuthLoginRequest = z.infer<typeof OAuthLoginSchema>;
export type UpdateOwnNameRequest = z.infer<typeof UpdateOwnNameSchema>;
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;
export type PasswordResetVerifyRequest = z.infer<typeof PasswordResetVerifySchema>;
export type PasswordResetConfirmRequest = z.infer<typeof PasswordResetConfirmSchema>;
export type PasswordResetVerifyResponse = z.infer<typeof PasswordResetVerifyResponseSchema>;
