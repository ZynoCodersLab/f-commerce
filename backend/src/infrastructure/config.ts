import 'dotenv/config';
import { z } from 'zod';

// An empty value means the variable is unset, matching the .env.example files.
const optionalUrl = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().url().optional(),
);

const optionalEmail = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().email().optional(),
);

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional(),
);

const trustProxyHops = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  },
  z
    .union([z.number(), z.string().regex(/^\d+$/)])
    .transform((value) => Number(value))
    .pipe(z.number().int().min(0).max(10))
    .default(1),
);

const DEFAULT_DEV_JWT_SECRET = 'super-secret-jwt-key-replace-in-production';
const DEFAULT_DEV_JWT_REFRESH_SECRET = 'super-secret-jwt-refresh-key-replace-in-production';
const EXAMPLE_DEV_JWT_SECRET = 'replace-with-a-long-development-secret';

const INSECURE_DEV_JWT_SECRETS = new Set([
  DEFAULT_DEV_JWT_SECRET,
  DEFAULT_DEV_JWT_REFRESH_SECRET,
  EXAMPLE_DEV_JWT_SECRET,
]);

/** Cloudflare Turnstile always-pass secret key used outside production when unset. */
export const CLOUDFLARE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';

export const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.string().default('4000'),
  // Number of trusted reverse proxy hops in front of Express. Use 1 for a
  // single host proxy and 2 when a frontend proxy (such as Vercel rewrites)
  // forwards to a second host router (such as Heroku).
  TRUST_PROXY_HOPS: trustProxyHops,
  DATABASE_URL: z
    .string()
    .url()
    .default('postgresql://fcommerce:fcommerce@localhost:5432/fcommerce'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  TEST_DATABASE_URL: optionalUrl,
  JWT_SECRET: z.string().min(32).default(DEFAULT_DEV_JWT_SECRET),
  JWT_REFRESH_SECRET: z.string().min(32).default(DEFAULT_DEV_JWT_REFRESH_SECRET),
  OAUTH_GOOGLE_CLIENT_ID: z.string().optional(),
  OAUTH_FACEBOOK_CLIENT_ID: z.string().optional(),
  R2_ENDPOINT: optionalUrl,
  R2_ACCESS_KEY_ID: optionalNonEmptyString,
  R2_SECRET_ACCESS_KEY: optionalNonEmptyString,
  R2_BUCKET_NAME: optionalNonEmptyString,
  R2_PUBLIC_BASE_URL: optionalUrl,
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  // Public origin of the web app. Invite links are built from it, so a wrong
  // value sends every invitation to the wrong place.
  APP_ORIGIN: z.string().url().default('http://localhost:3000'),
  RESEND_API_KEY: z.string().optional(),
  // The sender line invitations arrive from, for example
  // "F Commerce <team@example.com>". A development machine may leave it unset
  // and fall back to the sandbox sender in resend-email.service.ts; production
  // requires a real one, which productionEmailProblems enforces below. Deliberately
  // no default here, or the value would be filled in before the guard could see
  // it missing and the production check would never fire.
  EMAIL_FROM: z.preprocess((value) => (value === '' ? undefined : value), z.string().optional()),
  EMAIL_REPLY_TO: z.string().optional(),
  // Cloudflare Turnstile secret for POST /api/contact siteverify. Required on
  // API startup in production; standalone workers do not need it (spec 0015 AC-26).
  TURNSTILE_SECRET_KEY: optionalNonEmptyString,
  // Support inbox receiving public contact form messages. Required in
  // production for both API and worker startup (spec 0015 AC-26).
  CONTACT_INBOX_EMAIL: optionalEmail,
  // Test-only escape hatch for end-to-end suites that create many accounts
  // from one IP. The rate-limit middleware ignores it in production.
  RATE_LIMIT_DISABLED: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.format());
  process.exit(1);
}

/**
 * A development machine may run without an email provider, and the worker then
 * records every invitation as skipped. A deployment may not: an invitation that
 * silently never sends is worse than a server that refuses to start.
 */
export function productionEmailProblems(env: {
  NODE_ENV: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];
  if (!env.RESEND_API_KEY?.trim()) {
    problems.push('RESEND_API_KEY is required in production.');
  }
  if (!env.EMAIL_FROM?.trim()) {
    problems.push('EMAIL_FROM is required in production.');
  }
  return problems;
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

/**
 * Invite links are built from APP_ORIGIN, so a deployment that forgot it would
 * email a link nobody can open while every request still looks healthy. Require
 * an explicit, non localhost origin in production; development and test keep the
 * localhost default.
 */
export function productionAppOriginProblems(env: {
  NODE_ENV: string;
  APP_ORIGIN: string;
}): string[] {
  if (env.NODE_ENV !== 'production') return [];
  let hostname: string;
  try {
    hostname = new URL(env.APP_ORIGIN).hostname;
  } catch {
    return ['APP_ORIGIN must be a valid URL in production.'];
  }
  if (isLocalHostname(hostname)) {
    return ['APP_ORIGIN must not point at localhost in production.'];
  }
  return [];
}

/**
 * Image uploads run in the HTTP API only, so server.ts calls this check while
 * standalone workers do not require Cloudflare R2 credentials.
 */
export function productionStorageProblems(env: {
  NODE_ENV: string;
  R2_ENDPOINT?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_BASE_URL?: string;
}): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];

  if (!env.R2_ENDPOINT?.trim()) {
    problems.push('R2_ENDPOINT is required in production.');
  } else {
    try {
      const endpoint = new URL(env.R2_ENDPOINT);
      if (endpoint.protocol !== 'https:' || isLocalHostname(endpoint.hostname)) {
        problems.push('R2_ENDPOINT must be a non-localhost HTTPS URL in production.');
      }
    } catch {
      problems.push('R2_ENDPOINT must be a valid URL in production.');
    }
  }

  if (!env.R2_ACCESS_KEY_ID?.trim()) {
    problems.push('R2_ACCESS_KEY_ID is required in production.');
  }
  if (!env.R2_SECRET_ACCESS_KEY?.trim()) {
    problems.push('R2_SECRET_ACCESS_KEY is required in production.');
  }
  if (!env.R2_BUCKET_NAME?.trim()) {
    problems.push('R2_BUCKET_NAME is required in production.');
  }

  if (!env.R2_PUBLIC_BASE_URL?.trim()) {
    problems.push('R2_PUBLIC_BASE_URL is required in production.');
  } else {
    try {
      const publicBase = new URL(env.R2_PUBLIC_BASE_URL);
      if (publicBase.protocol !== 'https:' || isLocalHostname(publicBase.hostname)) {
        problems.push('R2_PUBLIC_BASE_URL must be a non-localhost HTTPS URL in production.');
      }
    } catch {
      problems.push('R2_PUBLIC_BASE_URL must be a valid URL in production.');
    }
  }

  return problems;
}

/**
 * Contact form emails need a destination inbox in production, checked by both
 * API and worker startup (spec 0015 AC-26).
 */
export function productionContactInboxProblems(env: {
  NODE_ENV: string;
  CONTACT_INBOX_EMAIL?: string;
}): string[] {
  if (env.NODE_ENV !== 'production') return [];
  if (!env.CONTACT_INBOX_EMAIL?.trim()) {
    return ['CONTACT_INBOX_EMAIL is required in production.'];
  }
  return [];
}

/**
 * Turnstile verification runs in the HTTP API only, so server.ts calls this
 * check while standalone workers never require TURNSTILE_SECRET_KEY (AC-26).
 */
export function productionTurnstileProblems(env: {
  NODE_ENV: string;
  TURNSTILE_SECRET_KEY?: string;
}): string[] {
  if (env.NODE_ENV !== 'production') return [];
  if (!env.TURNSTILE_SECRET_KEY?.trim()) {
    return ['TURNSTILE_SECRET_KEY is required in production.'];
  }
  return [];
}

/**
 * Resolves the Turnstile secret key, falling back to Cloudflare's always-pass
 * test secret outside production (spec 0015 AC-26).
 */
export function resolveTurnstileSecretKey(
  env: { NODE_ENV: string; TURNSTILE_SECRET_KEY?: string } = config,
): string {
  const configured = env.TURNSTILE_SECRET_KEY?.trim();
  if (configured) return configured;
  if (env.NODE_ENV === 'production') return '';
  return CLOUDFLARE_TEST_SECRET_KEY;
}

/**
 * Development and test environments keep built in JWT secret defaults so local
 * setups work without manual secrets. Production must never start with those
 * public defaults, the tracked .env.example placeholder, or identical access
 * and refresh secrets.
 */
export function productionJwtSecretProblems(env: {
  NODE_ENV: string;
  JWT_SECRET?: string;
  JWT_REFRESH_SECRET?: string;
}): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];
  const jwtSecret = env.JWT_SECRET?.trim() ?? '';
  const jwtRefreshSecret = env.JWT_REFRESH_SECRET?.trim() ?? '';

  if (jwtSecret.length < 32 || INSECURE_DEV_JWT_SECRETS.has(jwtSecret)) {
    problems.push(
      'JWT_SECRET must be set to a unique random secret (at least 32 characters) in production.',
    );
  }
  if (jwtRefreshSecret.length < 32 || INSECURE_DEV_JWT_SECRETS.has(jwtRefreshSecret)) {
    problems.push(
      'JWT_REFRESH_SECRET must be set to a unique random secret (at least 32 characters) in production.',
    );
  }
  if (jwtSecret.length >= 32 && jwtRefreshSecret.length >= 32 && jwtSecret === jwtRefreshSecret) {
    problems.push('JWT_SECRET and JWT_REFRESH_SECRET must be different values in production.');
  }
  return problems;
}

const problems = [
  ...productionJwtSecretProblems(parsed.data),
  ...productionEmailProblems(parsed.data),
  ...productionAppOriginProblems(parsed.data),
  ...productionContactInboxProblems(parsed.data),
];

if (problems.length > 0) {
  console.error('Invalid environment variables:', problems.join(' '));
  process.exit(1);
}

export const config = parsed.data;
