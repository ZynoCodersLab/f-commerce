import { createHash } from 'node:crypto';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Options } from 'express-rate-limit';
import type { Request, RequestHandler, Response } from 'express';
import { PasswordResetErrorCode } from '@f-commerce/contracts';
import { normaliseEmail } from '../../domain/email.js';
import { config } from '../../infrastructure/config.js';
import { RedisRateLimitStore, getRateLimitRedisClient } from './redis-rate-limit-store.js';

export const RESET_RATE_LIMITED_MESSAGE = 'Too many attempts. Try again later.';

/** Apply the three AC-15 privacy and caching headers to any password reset response. */
export function applyPasswordResetHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');
}

/** Ensures every `/api/auth/password-reset/*` response carries the AC-15 headers. */
export const setPasswordResetSecurityHeaders: RequestHandler = (_req, res, next) => {
  applyPasswordResetHeaders(res);
  next();
};

function rateLimitsDisabled(): boolean {
  return config.RATE_LIMIT_DISABLED && config.NODE_ENV !== 'production';
}

function sendTooMany(_req: Request, res: Response): void {
  applyPasswordResetHeaders(res);
  res.status(429).json({
    error: PasswordResetErrorCode.RATE_LIMITED,
    message: RESET_RATE_LIMITED_MESSAGE,
  });
}

function createResetLimiter(
  name: string,
  options: Partial<Options> & { windowMs: number; limit: number },
): RequestHandler {
  let limiter: RequestHandler | null = null;

  const build = (): RequestHandler => {
    limiter ??= rateLimit({
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skipSuccessfulRequests: false,
      handler: sendTooMany,
      store: new RedisRateLimitStore(getRateLimitRedisClient(), name),
      validate: { creationStack: false },
      ...options,
    });
    return limiter;
  };

  return (req, res, next) => {
    if (rateLimitsDisabled()) {
      next();
      return;
    }
    build()(req, res, next);
  };
}

const ipKey = (req: Request): string => `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;

const hashedEmailKey = (req: Request): string => {
  const email = (req.body as { email: string }).email;
  const digest = createHash('sha256').update(normaliseEmail(email)).digest('hex');
  return `email:${digest}`;
};

/** 5 reset requests per 15 minutes per IP (spec 0014 AC-11). */
export const passwordResetRequestIpRateLimiter = createResetLimiter('password-reset-request-ip', {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: ipKey,
});

/**
 * 3 reset requests per 60 minutes per normalised email, keyed by SHA 256 so
 * plain email addresses never reach Redis or the fallback map (AC-11).
 */
export const passwordResetRequestEmailRateLimiter = createResetLimiter(
  'password-reset-request-email',
  {
    windowMs: 60 * 60 * 1000,
    limit: 3,
    skip: (req) => typeof (req.body as { email?: unknown } | undefined)?.email !== 'string',
    keyGenerator: hashedEmailKey,
  },
);

/** 10 verify and confirm attempts combined per 15 minutes per IP (AC-11). */
export const passwordResetTokenIpRateLimiter = createResetLimiter('password-reset-token-ip', {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: ipKey,
});
