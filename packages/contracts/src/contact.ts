import { z } from 'zod';
import { EmailSchema } from './email.js';

export const ContactTopicEnum = z.enum(['SALES', 'SUPPORT', 'PARTNERSHIP', 'OTHER'], {
  message: 'Select a topic',
});

export type ContactTopic = z.infer<typeof ContactTopicEnum>;

export const CONTACT_TOPIC_LABELS: Readonly<Record<ContactTopic, string>> = {
  SALES: 'Sales',
  SUPPORT: 'Support',
  PARTNERSHIP: 'Partnership',
  OTHER: 'Other',
};

export const CONTACT_LIMITS = {
  nameMin: 1,
  nameMax: 100,
  emailMax: 254,
  phoneMax: 32,
  messageMin: 10,
  messageMax: 2000,
  turnstileTokenMin: 1,
  turnstileTokenMax: 2048,
  websiteMax: 500,
} as const;

export const CONTACT_PHONE_PATTERN = /^[0-9 +()-]*$/;

export const ContactRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(CONTACT_LIMITS.nameMin, 'Enter your name')
    .max(CONTACT_LIMITS.nameMax, `Name must be ${CONTACT_LIMITS.nameMax} characters or fewer`),
  email: EmailSchema,
  phone: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .max(
        CONTACT_LIMITS.phoneMax,
        `Phone or WhatsApp must be ${CONTACT_LIMITS.phoneMax} characters or fewer`,
      )
      .regex(CONTACT_PHONE_PATTERN, 'Enter digits, spaces, +, (), or - only')
      .optional(),
  ),
  topic: ContactTopicEnum,
  message: z
    .string()
    .trim()
    .min(
      CONTACT_LIMITS.messageMin,
      `Message must be at least ${CONTACT_LIMITS.messageMin} characters`,
    )
    .max(
      CONTACT_LIMITS.messageMax,
      `Message must be ${CONTACT_LIMITS.messageMax} characters or fewer`,
    ),
  turnstileToken: z
    .string()
    .trim()
    .min(CONTACT_LIMITS.turnstileTokenMin, 'Complete the verification check')
    .max(CONTACT_LIMITS.turnstileTokenMax, 'Verification token is invalid'),
  website: z.string().max(CONTACT_LIMITS.websiteMax).optional(),
});

export type ContactRequest = z.infer<typeof ContactRequestSchema>;

export const ContactErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CONTACT_RATE_LIMITED: 'CONTACT_RATE_LIMITED',
  CONTACT_CHALLENGE_FAILED: 'CONTACT_CHALLENGE_FAILED',
  CONTACT_UNAVAILABLE: 'CONTACT_UNAVAILABLE',
} as const;

export type ContactErrorCodeType = (typeof ContactErrorCode)[keyof typeof ContactErrorCode];

export const ContactErrorResponseSchema = z.object({
  error: z.enum([
    ContactErrorCode.VALIDATION_ERROR,
    ContactErrorCode.CONTACT_RATE_LIMITED,
    ContactErrorCode.CONTACT_CHALLENGE_FAILED,
    ContactErrorCode.CONTACT_UNAVAILABLE,
  ]),
  message: z.string(),
  fields: z.record(z.string(), z.string()).optional(),
});

export type ContactErrorResponse = z.infer<typeof ContactErrorResponseSchema>;

export const ContactAcceptedResponseSchema = z.object({
  status: z.literal('accepted'),
});

export type ContactAcceptedResponse = z.infer<typeof ContactAcceptedResponseSchema>;
