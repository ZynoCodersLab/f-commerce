import {
  ContactAcceptedResponseSchema,
  ContactErrorCode,
  ContactErrorResponseSchema,
  type ContactRequest,
} from '@f-commerce/contracts';

const CONTACT_SUBMIT_TIMEOUT_MS = 15_000;

export type ContactSubmitResult =
  | { status: 'accepted' }
  | { status: 'validation_error'; message: string; fields: Record<string, string> }
  | { status: 'challenge_failed' }
  | { status: 'rate_limited' }
  | { status: 'unavailable' };

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Public contact form submission client (spec 0015 AC-14, AC-17).
 * Uses plain relative `fetch('/api/contact')` — never `apiFetch` — so no
 * bearer token is attached and no refresh flow runs on marketing pages.
 */
export async function submitContactForm(payload: ContactRequest): Promise<ContactSubmitResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONTACT_SUBMIT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timeout);
  }

  const body = await readJsonSafe(response);

  if (response.status === 202) {
    const parsed = ContactAcceptedResponseSchema.safeParse(body);
    return parsed.success ? { status: 'accepted' } : { status: 'unavailable' };
  }

  const errorParsed = ContactErrorResponseSchema.safeParse(body);

  if (
    response.status === 400 &&
    errorParsed.success &&
    errorParsed.data.error === ContactErrorCode.VALIDATION_ERROR
  ) {
    return {
      status: 'validation_error',
      message: errorParsed.data.message,
      fields: errorParsed.data.fields ?? {},
    };
  }

  if (
    response.status === 403 &&
    errorParsed.success &&
    errorParsed.data.error === ContactErrorCode.CONTACT_CHALLENGE_FAILED
  ) {
    return { status: 'challenge_failed' };
  }

  if (
    response.status === 429 &&
    errorParsed.success &&
    errorParsed.data.error === ContactErrorCode.CONTACT_RATE_LIMITED
  ) {
    return { status: 'rate_limited' };
  }

  return { status: 'unavailable' };
}
