import { Resend } from 'resend';
import { config } from '../config.js';
import { EMAIL_NOT_CONFIGURED } from '../../domain/errors.js';
import type {
  ContactEmailContent,
  InviteEmailContent,
  PasswordChangedEmailContent,
  PasswordResetEmailContent,
  SendResult,
} from '../../application/services/invite-email.port.js';
import {
  buildContactHtml,
  buildContactSubject,
  buildContactText,
  sanitiseEmailHeaderValue,
} from './contact-email.js';
import { buildInviteHtml, buildInviteSubject, buildInviteText } from './invite-email.js';
import {
  buildPasswordChangedHtml,
  buildPasswordChangedSubject,
  buildPasswordChangedText,
  buildPasswordResetHtml,
  buildPasswordResetSubject,
  buildPasswordResetText,
} from './password-reset-email.js';

/** The sandbox sender a development machine uses when EMAIL_FROM is unset. */
const DEFAULT_INVITE_FROM = 'F Commerce <onboarding@resend.dev>';

/** Bounded wall-clock deadline for one Resend HTTP send attempt. */
export const EMAIL_SEND_TIMEOUT_MS = 15_000;

/** Subset of Resend's structured error shape (`{ name, statusCode, message }`). */
export interface ResendErrorLike {
  name?: string | null;
  statusCode?: number | null;
  message?: string | null;
}

const UNAUTHORIZED_RESEND_NAMES = new Set([
  'missing_api_key',
  'invalid_api_key',
  'restricted_api_key',
  'invalid_access',
]);

const REJECTED_RESEND_NAMES = new Set([
  'validation_error',
  'invalid_from_address',
  'invalid_parameter',
  'missing_required_field',
  'invalid_attachment',
  'invalid_idempotency_key',
  'invalid_idempotent_request',
  'invalid_region',
  'not_found',
  'method_not_allowed',
  'security_error',
]);

const RATE_LIMITED_RESEND_NAMES = new Set([
  'rate_limit_exceeded',
  'daily_quota_exceeded',
  'monthly_quota_exceeded',
]);

const TRANSIENT_RESEND_NAMES = new Set([
  'application_error',
  'internal_server_error',
  'concurrent_idempotent_requests',
]);

/** One client for the process; the key is fixed at startup by the config gate. */
let resendClient: Resend | null = null;

function getResendClient(apiKey: string): Resend {
  return (resendClient ??= new Resend(apiKey));
}

/** The provider is configured (or not) in one place, so the worker can skip cleanly. */
export function isEmailConfigured(): boolean {
  return typeof config.RESEND_API_KEY === 'string' && config.RESEND_API_KEY.trim() !== '';
}

function sanitiseEmailErrorMessage(message: string | undefined): string {
  if (!message) return 'EMAIL_SEND_FAILED';
  const known: Record<string, string> = {
    'invalid api key': 'PROVIDER_UNAUTHORIZED',
    restricted_api_key: 'PROVIDER_UNAUTHORIZED',
    validation_error: 'PROVIDER_REJECTED',
    missing_api_key: 'PROVIDER_UNAUTHORIZED',
    rate_limit_exceeded: 'PROVIDER_RATE_LIMITED',
  };
  const lower = message.toLowerCase();
  for (const [needle, code] of Object.entries(known)) {
    if (lower.includes(needle)) return code;
  }
  return 'EMAIL_SEND_FAILED';
}

/**
 * Turn whatever the provider said into a short code the screen or worker may
 * record. Structured Resend `name` and `statusCode` fields are classified first
 * so permanent errors stop retrying immediately (AC-14), and raw text (which
 * may echo addresses or request ids) is never stored verbatim (AC-3).
 */
export function sanitiseEmailError(input: string | ResendErrorLike | undefined): string {
  if (!input) return 'EMAIL_SEND_FAILED';
  if (typeof input === 'string') return sanitiseEmailErrorMessage(input);

  const name = typeof input.name === 'string' ? input.name.toLowerCase() : '';
  if (name) {
    if (UNAUTHORIZED_RESEND_NAMES.has(name)) return 'PROVIDER_UNAUTHORIZED';
    if (REJECTED_RESEND_NAMES.has(name)) return 'PROVIDER_REJECTED';
    if (RATE_LIMITED_RESEND_NAMES.has(name)) return 'PROVIDER_RATE_LIMITED';
    if (TRANSIENT_RESEND_NAMES.has(name)) return 'EMAIL_SEND_FAILED';
  }

  if (typeof input.statusCode === 'number') {
    if (input.statusCode === 401) return 'PROVIDER_UNAUTHORIZED';
    if (input.statusCode === 429) return 'PROVIDER_RATE_LIMITED';
    if (input.statusCode === 408 || input.statusCode === 409 || input.statusCode >= 500) {
      return 'EMAIL_SEND_FAILED';
    }
    if (input.statusCode >= 400 && input.statusCode < 500) {
      return 'PROVIDER_REJECTED';
    }
  }

  return sanitiseEmailErrorMessage(input.message ?? undefined);
}

/**
 * Send one invitation through Resend.
 *
 * The idempotency key ties one attempt to one token, so a retry after a
 * response was lost never sends a second email for the same link.
 */
export async function sendInviteEmail(
  content: InviteEmailContent,
  idempotencyKey: string,
): Promise<SendResult> {
  return sendSingleEmail(
    {
      to: content.to,
      subject: buildInviteSubject(content),
      html: buildInviteHtml(content),
      text: buildInviteText(content),
      replyTo: content.replyTo,
    },
    idempotencyKey,
  );
}

/** Send one password reset link email through Resend with an idempotency key. */
export async function sendPasswordResetEmail(
  content: PasswordResetEmailContent,
  idempotencyKey: string,
): Promise<SendResult> {
  return sendSingleEmail(
    {
      to: content.to,
      subject: buildPasswordResetSubject(),
      html: buildPasswordResetHtml(content),
      text: buildPasswordResetText(content),
      replyTo: content.replyTo,
    },
    idempotencyKey,
  );
}

/** Send one password changed confirmation email through Resend with an idempotency key. */
export async function sendPasswordChangedEmail(
  content: PasswordChangedEmailContent,
  idempotencyKey: string,
): Promise<SendResult> {
  return sendSingleEmail(
    {
      to: content.to,
      subject: buildPasswordChangedSubject(),
      html: buildPasswordChangedHtml(content),
      text: buildPasswordChangedText(content),
      replyTo: content.replyTo,
    },
    idempotencyKey,
  );
}

/** Send one public contact message to the support inbox with visitor Reply-To (AC-16). */
export async function sendContactEmail(
  content: ContactEmailContent,
  idempotencyKey: string,
): Promise<SendResult> {
  return sendSingleEmail(
    {
      to: sanitiseEmailHeaderValue(content.to),
      subject: buildContactSubject(content),
      html: buildContactHtml(content),
      text: buildContactText(content),
      replyTo: sanitiseEmailHeaderValue(content.replyTo),
    },
    idempotencyKey,
  );
}

async function sendSingleEmail(
  payload: {
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
  },
  idempotencyKey: string,
): Promise<SendResult> {
  const apiKey = config.RESEND_API_KEY;
  if (!apiKey) return { ok: false, errorCode: EMAIL_NOT_CONFIGURED };

  const resend = getResendClient(apiKey);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('EMAIL_SEND_TIMEOUT');
      controller.abort(err);
      reject(err);
    }, EMAIL_SEND_TIMEOUT_MS);
  });

  try {
    const sendPromise = resend.emails.send(
      {
        from: config.EMAIL_FROM ?? DEFAULT_INVITE_FROM,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        replyTo: payload.replyTo ?? config.EMAIL_REPLY_TO ?? undefined,
      },
      { idempotencyKey, signal: controller.signal },
    );
    // Avoid an unhandled rejection if the underlying SDK rejects after the deadline fires.
    sendPromise.catch(() => undefined);

    const { error } = await Promise.race([sendPromise, timeoutPromise]);

    if (controller.signal.aborted) {
      return { ok: false, errorCode: 'EMAIL_SEND_TIMEOUT' };
    }
    if (error) {
      return { ok: false, errorCode: sanitiseEmailError(error) };
    }
    return { ok: true };
  } catch (error) {
    if (controller.signal.aborted) {
      return { ok: false, errorCode: 'EMAIL_SEND_TIMEOUT' };
    }
    const detail =
      typeof error === 'string' || (typeof error === 'object' && error !== null)
        ? (error as string | ResendErrorLike)
        : undefined;
    return { ok: false, errorCode: sanitiseEmailError(detail) };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
