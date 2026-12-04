import { z } from 'zod';

import { EmailSchema } from './email.js';
import { BusinessNameSchema, PersonNameSchema } from './name.js';

export const RegisterSchema = z.object({
  email: EmailSchema,
  password: z.string().min(8, 'Password must be at least 8 characters'),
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

export type RegisterRequest = z.infer<typeof RegisterSchema>;
export type LoginRequest = z.infer<typeof LoginSchema>;
export type OAuthLoginRequest = z.infer<typeof OAuthLoginSchema>;
export type UpdateOwnNameRequest = z.infer<typeof UpdateOwnNameSchema>;
