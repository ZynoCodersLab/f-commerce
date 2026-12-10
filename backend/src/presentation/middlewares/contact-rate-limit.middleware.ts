import { createHash } from 'node:crypto';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Options } from 'express-rate-limit';
import type { Request, RequestHandler, Response } from 'express';
import { ContactErrorCode } from '@f-commerce/contracts';
import { logContactEvent } from '../../application/services/contact-logger.js';
import { normaliseEmail } from '../../domain/email.js';
import { config } from '../../infrastructure/config.js';
import { RedisRateLimitStore, getRateLimitRedisClient } from './redis-rate-limit-store.js';

export const CONTACT_RATE_LIMITED_MESSAGE =
  'Too many messages. Please try again later or email us directly.';

/** Apply Cache-Control: no-store to every /api/contact response (AC-15). */
export function applyContactHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
}

/** Mounted ahead of express.json() so 400 malformed JSON and 413 also carry no-store. */
export const setContactSecurityHeaders: RequestHandler = (_req, res, next) => {
  applyContactHeaders(res);
  next();
};

function rateLimitsDisabled(): boolean {
  return config.RATE_LIMIT_DISABLED && config.NODE_ENV !== 'production';
}

function sendContactRateLimited(_req: Request, res: Response): void {
  applyContactHeaders(res);
  logContactEvent('contact.rejected', { reason: 'rate_limited' });
  res.status(429).json({
    error: ContactErrorCode.CONTACT_RATE_LIMITED,
    message: CONTACT_RATE_LIMITED_MESSAGE,
  });
}

function createContactLimiter(
  name: string,
  options: Partial<Options> & { windowMs: number; limit: number },
): RequestHandler {
  let limiter: RequestHandler | null = null;

  const build = (): RequestHandler => {
    limiter ??= rateLimit({
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skipSuccessfulRequests: false,
      handler: sendContactRateLimited,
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

function shouldSkipContactEmailLimit(req: Request): boolean {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email !== 'string' || email.trim() === '';
}

/** 5 contact messages per hour per IP (spec 0015 AC-15). */
export const contactIpRateLimiter = createContactLimiter('contact-ip', {
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: ipKey,
});

/**
 * 3 contact messages per day per normalised email, keyed by SHA-256 so plain
 * addresses never reach Redis. Skipped when email is missing, non-string, or
 * blank so malformed payloads hit 400 VALIDATION_ERROR instead of sharing one
 * empty-string bucket (spec 0015 AC-15).
 */
export const contactEmailRateLimiter = createContactLimiter('contact-email', {
  windowMs: 24 * 60 * 60 * 1000,
  limit: 3,
  skip: shouldSkipContactEmailLimit,
  keyGenerator: hashedEmailKey,
});
