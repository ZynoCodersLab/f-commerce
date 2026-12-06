import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../infrastructure/config.js', () => ({
  config: {
    NODE_ENV: 'test',
    RATE_LIMIT_DISABLED: false,
    REDIS_URL: 'redis://127.0.0.1:6399',
  },
}));

// Force the shared RedisRateLimitStore into its deterministic in process fallback.
vi.mock('./redis-rate-limit-store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./redis-rate-limit-store.js')>();
  return {
    ...actual,
    getRateLimitRedisClient: () => null,
  };
});

describe('password reset rate limiters (AC-11, AC-15)', () => {
  afterEach(() => {
    vi.resetModules();
  });

  it('caps request at 5/15m per IP, 3/60m per normalised email, skips non-string email, and sets AC-15 headers', async () => {
    const {
      passwordResetRequestEmailRateLimiter,
      passwordResetRequestIpRateLimiter,
      passwordResetTokenIpRateLimiter,
    } = await import('./password-reset-rate-limit.middleware.js');

    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.post(
      '/request',
      passwordResetRequestIpRateLimiter,
      passwordResetRequestEmailRateLimiter,
      (_req, res) => {
        res.status(202).json({ ok: true });
      },
    );
    app.post('/verify', passwordResetTokenIpRateLimiter, (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.post('/confirm', passwordResetTokenIpRateLimiter, (_req, res) => {
      res.status(200).json({ ok: true });
    });

    // 3 requests for the same email (varied casing/spaces) from distinct IPs pass; 4th is 429.
    for (const [index, email] of [
      'Alice@Example.com',
      ' alice@example.com ',
      'ALICE@EXAMPLE.COM',
    ].entries()) {
      const res = await request(app)
        .post('/request')
        .set('X-Forwarded-For', `198.51.100.${index + 1}`)
        .send({ email });
      expect(res.status).toBe(202);
    }

    const emailBlocked = await request(app)
      .post('/request')
      .set('X-Forwarded-For', '198.51.100.99')
      .send({ email: 'alice@example.com' });
    expect(emailBlocked.status).toBe(429);
    expect(emailBlocked.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many attempts. Try again later.',
    });
    expect(emailBlocked.headers['cache-control']).toBe('no-store');
    expect(emailBlocked.headers['referrer-policy']).toBe('no-referrer');
    expect(emailBlocked.headers['x-robots-tag']).toBe('noindex');

    // Non-string email skips email limiter without error; IP limiter still caps at 5.
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post('/request')
        .set('X-Forwarded-For', '203.0.113.10')
        .send(i === 0 ? { email: 123 } : { email: `user-${i}@example.com` });
      expect(res.status).toBe(202);
    }
    const ipBlocked = await request(app)
      .post('/request')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ email: 'user-5@example.com' });
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.headers['cache-control']).toBe('no-store');
    expect(ipBlocked.headers['referrer-policy']).toBe('no-referrer');
    expect(ipBlocked.headers['x-robots-tag']).toBe('noindex');

    // Shared verify + confirm bucket: 6 verifies + 4 confirms pass; 11th returns 429.
    for (let i = 0; i < 6; i += 1) {
      const res = await request(app)
        .post('/verify')
        .set('X-Forwarded-For', '203.0.113.20')
        .send({});
      expect(res.status).toBe(200);
    }
    for (let i = 0; i < 4; i += 1) {
      const res = await request(app)
        .post('/confirm')
        .set('X-Forwarded-For', '203.0.113.20')
        .send({});
      expect(res.status).toBe(200);
    }
    const tokenBlocked = await request(app)
      .post('/confirm')
      .set('X-Forwarded-For', '203.0.113.20')
      .send({});
    expect(tokenBlocked.status).toBe(429);
    expect(tokenBlocked.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many attempts. Try again later.',
    });
    expect(tokenBlocked.headers['referrer-policy']).toBe('no-referrer');
  });
});
