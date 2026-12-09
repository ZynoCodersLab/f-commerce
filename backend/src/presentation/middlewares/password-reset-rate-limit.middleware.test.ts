import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hoistedConfig = vi.hoisted(() => ({
  NODE_ENV: 'test',
  RATE_LIMIT_DISABLED: false,
  REDIS_URL: 'redis://127.0.0.1:6399',
}));

vi.mock('../../infrastructure/config.js', () => ({
  config: hoistedConfig,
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

  it('keys email limits by SHA 256 digest rather than plain email (AC-11)', async () => {
    const { RedisRateLimitStore } = await import('./redis-rate-limit-store.js');
    const incrementSpy = vi.spyOn(RedisRateLimitStore.prototype, 'increment');
    const { passwordResetRequestEmailRateLimiter } =
      await import('./password-reset-rate-limit.middleware.js');

    const app = express();
    app.use(express.json());
    app.post('/request', passwordResetRequestEmailRateLimiter, (_req, res) => {
      res.status(202).json({ ok: true });
    });

    await request(app).post('/request').send({ email: '  Seller@Example.COM  ' });

    const expectedDigest = createHash('sha256').update('seller@example.com').digest('hex');
    expect(incrementSpy).toHaveBeenCalledWith(`email:${expectedDigest}`);
    expect(incrementSpy.mock.calls.flat().join(' ')).not.toContain('seller@example.com');
  });

  it('ignores RATE_LIMIT_DISABLED in production while honoring it in test (AC-11)', async () => {
    hoistedConfig.RATE_LIMIT_DISABLED = true;
    hoistedConfig.NODE_ENV = 'test';
    const testMod = await import('./password-reset-rate-limit.middleware.js');
    const testApp = express();
    testApp.use(express.json());
    testApp.post('/request', testMod.passwordResetRequestIpRateLimiter, (_req, res) => {
      res.status(202).json({ ok: true });
    });
    for (let i = 0; i < 6; i += 1) {
      const res = await request(testApp)
        .post('/request')
        .send({ email: `ok-${i}@example.com` });
      expect(res.status).toBe(202);
    }

    vi.resetModules();
    hoistedConfig.RATE_LIMIT_DISABLED = true;
    hoistedConfig.NODE_ENV = 'production';
    const prodMod = await import('./password-reset-rate-limit.middleware.js');
    const prodApp = express();
    prodApp.set('trust proxy', 1);
    prodApp.use(express.json());
    prodApp.post('/request', prodMod.passwordResetRequestIpRateLimiter, (_req, res) => {
      res.status(202).json({ ok: true });
    });
    for (let i = 0; i < 5; i += 1) {
      const res = await request(prodApp)
        .post('/request')
        .set('X-Forwarded-For', '198.51.100.55')
        .send({ email: `prod-${i}@example.com` });
      expect(res.status).toBe(202);
    }
    const blocked = await request(prodApp)
      .post('/request')
      .set('X-Forwarded-For', '198.51.100.55')
      .send({ email: 'prod-5@example.com' });
    expect(blocked.status).toBe(429);

    hoistedConfig.RATE_LIMIT_DISABLED = false;
    hoistedConfig.NODE_ENV = 'test';
  });

  it('keeps AC-15 headers when setPasswordResetSecurityHeaders runs before malformed JSON errors', async () => {
    const { setPasswordResetSecurityHeaders } =
      await import('./password-reset-rate-limit.middleware.js');
    const app = express();
    app.use('/api/auth/password-reset', setPasswordResetSecurityHeaders);
    app.use(express.json());

    const res = await request(app)
      .post('/api/auth/password-reset/request')
      .set('Content-Type', 'application/json')
      .send('{bad-json');

    expect(res.status).toBe(400);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-robots-tag']).toBe('noindex');
  });

  it('uses reset 429 copy and AC-15 headers when globalRateLimiter rejects password reset routes', async () => {
    const { globalRateLimiter } = await import('./rate-limit.middleware.js');
    const {
      passwordResetRequestIpRateLimiter,
      passwordResetTokenIpRateLimiter,
      setPasswordResetSecurityHeaders,
    } = await import('./password-reset-rate-limit.middleware.js');

    const app = express();
    app.set('trust proxy', 1);
    app.use('/api/auth/password-reset', setPasswordResetSecurityHeaders);
    app.use(express.json());
    app.use(globalRateLimiter);
    app.post('/api/auth/password-reset/request', passwordResetRequestIpRateLimiter, (_req, res) => {
      res.status(202).json({ ok: true });
    });
    app.post('/api/auth/password-reset/verify', passwordResetTokenIpRateLimiter, (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.get('/api/other', (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const ip = '198.51.100.77';
    for (let i = 0; i < 100; i += 1) {
      const ok = await request(app).get('/api/other').set('X-Forwarded-For', ip);
      expect(ok.status).toBe(200);
    }

    const resetRequestLimited = await request(app)
      .post('/api/auth/password-reset/request')
      .set('X-Forwarded-For', ip)
      .send({ email: 'seller@example.com' });
    expect(resetRequestLimited.status).toBe(429);
    expect(resetRequestLimited.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many attempts. Try again later.',
    });
    expect(resetRequestLimited.headers['cache-control']).toBe('no-store');
    expect(resetRequestLimited.headers['referrer-policy']).toBe('no-referrer');
    expect(resetRequestLimited.headers['x-robots-tag']).toBe('noindex');

    const resetVerifyLimited = await request(app)
      .post('/api/auth/password-reset/verify')
      .set('X-Forwarded-For', ip)
      .send({ token: 'tok' });
    expect(resetVerifyLimited.status).toBe(429);
    expect(resetVerifyLimited.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many attempts. Try again later.',
    });
    expect(resetVerifyLimited.headers['cache-control']).toBe('no-store');
    expect(resetVerifyLimited.headers['referrer-policy']).toBe('no-referrer');
    expect(resetVerifyLimited.headers['x-robots-tag']).toBe('noindex');

    const otherLimited = await request(app).get('/api/other').set('X-Forwarded-For', ip);
    expect(otherLimited.status).toBe(429);
    expect(otherLimited.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    });
  });
});
