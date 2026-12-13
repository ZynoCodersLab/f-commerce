import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContactErrorCode } from '@f-commerce/contracts';

const envMocks = vi.hoisted(() => ({
  config: {
    NODE_ENV: 'test',
    RATE_LIMIT_DISABLED: false,
  },
}));

vi.mock('../../infrastructure/config.js', () => ({
  config: envMocks.config,
}));

vi.mock('./redis-rate-limit-store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./redis-rate-limit-store.js')>();
  return {
    ...actual,
    getRateLimitRedisClient: () => null,
  };
});

async function loadLimiters() {
  vi.resetModules();
  return import('./contact-rate-limit.middleware.js');
}

describe('contact rate limit middleware (AC-15, AC-18)', () => {
  let infoSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    envMocks.config.NODE_ENV = 'test';
    envMocks.config.RATE_LIMIT_DISABLED = false;
    infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hashes normalised email with SHA-256 so plaintext email never reaches the store and skips missing/non-string/blank emails (AC-15)', async () => {
    const { contactEmailRateLimiter } = await loadLimiters();
    const { RedisRateLimitStore } = await import('./redis-rate-limit-store.js');
    const incrementSpy = vi.spyOn(RedisRateLimitStore.prototype, 'increment');

    const app = express();
    app.use(express.json());
    app.post('/api/contact', contactEmailRateLimiter, (_req, res) => {
      res.status(202).json({ status: 'accepted' });
    });

    await request(app).post('/api/contact').send({ email: '  Amina+Sales@Example.COM  ' });
    const expectedHash = createHash('sha256').update('amina+sales@example.com').digest('hex');
    expect(incrementSpy).toHaveBeenCalledTimes(1);
    expect(incrementSpy).toHaveBeenCalledWith(`email:${expectedHash}`);
    expect(String(incrementSpy.mock.calls[0]?.[0])).not.toContain('amina');

    // Non-string, missing, or blank emails do not invoke the email rate-limit store.
    await request(app).post('/api/contact').send({});
    await request(app).post('/api/contact').send({ email: null });
    await request(app).post('/api/contact').send({ email: 123 });
    await request(app)
      .post('/api/contact')
      .send({ email: ['a@b.com'] });
    await request(app).post('/api/contact').send({ email: '   ' });
    expect(incrementSpy).toHaveBeenCalledTimes(1);
  });

  it('returns no-store, draft-8 headers, and logs contact.rejected rate_limited without PII on 429 (AC-15, AC-18)', async () => {
    const { CONTACT_RATE_LIMITED_MESSAGE, contactIpRateLimiter, setContactSecurityHeaders } =
      await loadLimiters();

    const app = express();
    app.set('trust proxy', 1);
    app.use('/api/contact', setContactSecurityHeaders);
    app.use(express.json());
    app.post('/api/contact', contactIpRateLimiter, (_req, res) => {
      res.status(202).json({ status: 'accepted' });
    });

    const ip = '198.51.100.77';
    for (let i = 0; i < 5; i += 1) {
      const ok = await request(app)
        .post('/api/contact')
        .set('X-Forwarded-For', ip)
        .send({ email: `visitor${i}@example.com` });
      expect(ok.status).toBe(202);
    }

    const blocked = await request(app)
      .post('/api/contact')
      .set('X-Forwarded-For', ip)
      .send({ email: 'visitor-blocked@example.com' });

    expect(blocked.status).toBe(429);
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(blocked.headers['ratelimit']).toBeDefined();
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['x-ratelimit-limit']).toBeUndefined();
    expect(blocked.body).toEqual({
      error: ContactErrorCode.CONTACT_RATE_LIMITED,
      message: CONTACT_RATE_LIMITED_MESSAGE,
    });

    expect(infoSpy).toHaveBeenCalledTimes(1);
    const line = String(infoSpy.mock.calls[0]?.[0]);
    expect(line).not.toContain(ip);
    expect(line).not.toContain('visitor-blocked@example.com');
    expect(JSON.parse(line)).toMatchObject({
      event: 'contact.rejected',
      reason: 'rate_limited',
    });
  });

  it('honours RATE_LIMIT_DISABLED outside production and ignores it in production (AC-15)', async () => {
    envMocks.config.NODE_ENV = 'test';
    envMocks.config.RATE_LIMIT_DISABLED = true;
    const devLimiters = await loadLimiters();

    const devApp = express();
    devApp.set('trust proxy', 1);
    devApp.use(express.json());
    devApp.post(
      '/api/contact',
      devLimiters.contactIpRateLimiter,
      devLimiters.contactEmailRateLimiter,
      (_req, res) => {
        res.status(202).json({ status: 'accepted' });
      },
    );

    for (let i = 0; i < 7; i += 1) {
      const res = await request(devApp)
        .post('/api/contact')
        .set('X-Forwarded-For', '203.0.113.99')
        .send({ email: 'same@example.com' });
      expect(res.status).toBe(202);
    }

    envMocks.config.NODE_ENV = 'production';
    envMocks.config.RATE_LIMIT_DISABLED = true;
    const prodLimiters = await loadLimiters();

    const prodApp = express();
    prodApp.set('trust proxy', 1);
    prodApp.use(express.json());
    prodApp.post(
      '/api/contact',
      prodLimiters.contactIpRateLimiter,
      prodLimiters.contactEmailRateLimiter,
      (_req, res) => {
        res.status(202).json({ status: 'accepted' });
      },
    );

    for (let i = 0; i < 3; i += 1) {
      const ok = await request(prodApp)
        .post('/api/contact')
        .set('X-Forwarded-For', `203.0.113.${10 + i}`)
        .send({ email: 'prod-same@example.com' });
      expect(ok.status).toBe(202);
    }

    const blockedInProd = await request(prodApp)
      .post('/api/contact')
      .set('X-Forwarded-For', '203.0.113.15')
      .send({ email: 'prod-same@example.com' });
    expect(blockedInProd.status).toBe(429);
  });
});
