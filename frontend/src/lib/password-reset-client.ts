import {
  PasswordResetErrorCode,
  PasswordResetTokenSchema,
  PasswordResetVerifyResponseSchema,
  type PasswordResetErrorCodeType,
  type PasswordResetVerifyResponse,
} from '@f-commerce/contracts';
import { fetchWithTimeout } from './auth-client';

export const GENERIC_RESET_ERROR_MESSAGE =
  'Something went wrong. Check your connection and try again.';
export const RATE_LIMITED_ERROR_MESSAGE = 'Too many attempts. Try again later.';
export const UNAVAILABLE_ERROR_MESSAGE =
  'We could not send the email right now. Try again in a minute.';
export const INVALID_LINK_ERROR_MESSAGE = 'This link is no longer valid.';

export type PasswordResetApiErrorCode =
  PasswordResetErrorCodeType | 'NETWORK_ERROR' | 'SERVER_ERROR';

export class PasswordResetApiError extends Error {
  readonly status: number;
  readonly code: PasswordResetApiErrorCode;
  readonly fields: Record<string, string>;

  constructor(
    status: number,
    code: PasswordResetApiErrorCode,
    message: string,
    fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'PasswordResetApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

async function readJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readFields(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const text = readString(entry);
    if (text) result[key] = text;
  }
  return result;
}

async function parseErrorResponse(response: Response): Promise<PasswordResetApiError> {
  const payload = await readJsonSafe(response);
  const rawCode = readString(payload?.error);
  const rawMessage = readString(payload?.message);
  const fields = readFields(payload?.fields);

  if (response.status === 429 || rawCode === PasswordResetErrorCode.RATE_LIMITED) {
    return new PasswordResetApiError(
      429,
      PasswordResetErrorCode.RATE_LIMITED,
      rawMessage ?? RATE_LIMITED_ERROR_MESSAGE,
    );
  }

  if (response.status === 503 || rawCode === PasswordResetErrorCode.PASSWORD_RESET_UNAVAILABLE) {
    return new PasswordResetApiError(
      503,
      PasswordResetErrorCode.PASSWORD_RESET_UNAVAILABLE,
      rawMessage ?? UNAVAILABLE_ERROR_MESSAGE,
    );
  }

  if (response.status === 400 && rawCode === PasswordResetErrorCode.RESET_LINK_INVALID) {
    return new PasswordResetApiError(
      400,
      PasswordResetErrorCode.RESET_LINK_INVALID,
      rawMessage ?? INVALID_LINK_ERROR_MESSAGE,
    );
  }

  if (response.status === 400 && rawCode === PasswordResetErrorCode.VALIDATION_ERROR) {
    return new PasswordResetApiError(
      400,
      PasswordResetErrorCode.VALIDATION_ERROR,
      rawMessage ?? 'Invalid input',
      fields,
    );
  }

  return new PasswordResetApiError(response.status, 'SERVER_ERROR', GENERIC_RESET_ERROR_MESSAGE);
}

async function postJson(path: string, body: unknown): Promise<Response> {
  try {
    return await fetchWithTimeout(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new PasswordResetApiError(0, 'NETWORK_ERROR', GENERIC_RESET_ERROR_MESSAGE);
  }
}

/**
 * Ask the API to queue a password reset email. Uses `fetchWithTimeout` (never
 * `apiFetch`) so no stale bearer token or tenant header is sent.
 */
export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const response = await postJson('/api/auth/password-reset/request', { email });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  const payload = await readJsonSafe(response);
  return {
    message: readString(payload?.message) ?? 'If an account exists for this email, we sent a link.',
  };
}

/** Pre check a reset token from `/reset-password#<token>`. */
export async function verifyPasswordResetToken(
  token: string,
): Promise<PasswordResetVerifyResponse> {
  const response = await postJson('/api/auth/password-reset/verify', { token });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  const payload = await readJsonSafe(response);
  const parsed = PasswordResetVerifyResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PasswordResetApiError(response.status, 'SERVER_ERROR', GENERIC_RESET_ERROR_MESSAGE);
  }
  return parsed.data;
}

/** Save the new password and clear the refresh cookie on the server. */
export async function confirmPasswordReset(token: string, password: string): Promise<void> {
  const response = await postJson('/api/auth/password-reset/confirm', { token, password });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
}

/** Extract a valid reset token from a raw URL fragment without trimming whitespace. */
export function readResetTokenFromHash(rawHash: string): string | null {
  if (!rawHash.startsWith('#')) return null;
  const candidate = rawHash.slice(1);
  if (!candidate || !PasswordResetTokenSchema.safeParse(candidate).success) {
    return null;
  }
  return candidate;
}
