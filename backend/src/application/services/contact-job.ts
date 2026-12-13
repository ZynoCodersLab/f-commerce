import type { ContactTopic } from '@f-commerce/contracts';

/** Up to 5 delivery attempts with exponential backoff (spec 0015 AC-16). */
export const CONTACT_JOB_ATTEMPTS = 5;

/** Shared Cloudflare Turnstile action name enforced on real secrets (AC-15). */
export const CONTACT_TURNSTILE_ACTION = 'contact';

/** Payload queued on `contact-email`. Removed on completion; never logged. */
export interface ContactEmailJobData {
  name: string;
  email: string;
  phone: string | null;
  topic: ContactTopic;
  message: string;
  receivedAt: string;
}
