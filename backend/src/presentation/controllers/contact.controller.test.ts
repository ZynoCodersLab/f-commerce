import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContactErrorCode } from '@f-commerce/contracts';

// Force RedisRateLimitStore into its deterministic in-process fallback so lazy
// Redis connection startup never splits the first hit from later hits in tests.
vi.mock('../middlewares/redis-rate-limit-store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../middlewares/redis-rate-limit-store.js')>();
  return {
    ...actual,
    getRateLimitRedisClient: () => null,
  };
});

import { ContactService } from '../../application/services/contact-service.js';
import {
  productionContactInboxProblems,
  productionTurnstileProblems,
} from '../../infrastructure/config.js';
import {
  contactEmailRateLimiter,
  contactIpRateLimiter,
  setContactSecurityHeaders,
} from '../middlewares/contact-rate-limit.middleware.js';
import { handleUnhandledError } from '../middlewares/error-handler.middleware.js';
import { createContactRouter } from './contact.controller.js';

const VALID_BODY = {
  name: 'Sadia Khan',
  email: 'sadia@example.com',
  phone: '+880 1700 123456',
  topic: 'SALES',
  message: 'We take 80 orders a day on Facebook and want to try F Commerce Order Desk.',
  turnstileToken: 'cf-token-valid',
};

function buildTestApp(service: ContactService, withLimiters = false) {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/contact', setContactSecurityHeaders);
  app.use(express.json());
  if (withLimiters) {
    app.use('/api/contact', contactIpRateLimiter, contactEmailRateLimiter);
  }
  app.use('/api/contact', createContactRouter({ contactService: service }));
  app.use(handleUnhandledError);
  return app;
}

describe('POST /api/contact', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 202 accepted with Cache-Control: no-store on valid request (AC-15)', async () => {
    const service = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'passed' }) },
      queue: { enqueue: vi.fn().mockResolvedValue({ ok: true, jobId: 'contact-1' }) },
    });

    const res = await request(buildTestApp(service)).post('/api/contact').send(VALID_BODY);

    expect(res.status).toBe(202);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ status: 'accepted' });
  });

  it('returns 400 VALIDATION_ERROR with Cache-Control: no-store on malformed JSON and invalid fields (AC-15)', async () => {
    const service = new ContactService({
      verifier: { verify: vi.fn() },
      queue: { enqueue: vi.fn() },
    });
    const app = buildTestApp(service);

    const malformed = await request(app)
      .post('/api/contact')
      .set('Content-Type', 'application/json')
      .send('{"name":');
    expect(malformed.status).toBe(400);
    expect(malformed.headers['cache-control']).toBe('no-store');
    expect(malformed.body).toMatchObject({ error: ContactErrorCode.VALIDATION_ERROR });

    const invalid = await request(app).post('/api/contact').send({
      name: '',
      email: 'bad',
      topic: '',
      message: 'short',
      turnstileToken: '',
    });
    expect(invalid.status).toBe(400);
    expect(invalid.headers['cache-control']).toBe('no-store');
    expect(invalid.body.error).toBe(ContactErrorCode.VALIDATION_ERROR);
    expect(invalid.body.fields).toMatchObject({
      name: expect.any(String),
      email: expect.any(String),
      topic: expect.any(String),
      message: expect.any(String),
      turnstileToken: expect.any(String),
    });
  });

  it('returns 403 on challenge failure and 503 when Turnstile or queue is unavailable (AC-15)', async () => {
    const failedApp = buildTestApp(
      new ContactService({
        verifier: { verify: vi.fn().mockResolvedValue({ status: 'failed' }) },
        queue: { enqueue: vi.fn() },
      }),
    );
    const failedRes = await request(failedApp).post('/api/contact').send(VALID_BODY);
    expect(failedRes.status).toBe(403);
    expect(failedRes.headers['cache-control']).toBe('no-store');
    expect(failedRes.body).toMatchObject({ error: ContactErrorCode.CONTACT_CHALLENGE_FAILED });

    const unavailableApp = buildTestApp(
      new ContactService({
        verifier: { verify: vi.fn().mockResolvedValue({ status: 'unavailable' }) },
        queue: { enqueue: vi.fn() },
      }),
    );
    const unavailableRes = await request(unavailableApp).post('/api/contact').send(VALID_BODY);
    expect(unavailableRes.status).toBe(503);
    expect(unavailableRes.headers['cache-control']).toBe('no-store');
    expect(unavailableRes.body).toMatchObject({ error: ContactErrorCode.CONTACT_UNAVAILABLE });
  });

  it('enforces per-IP (5/hr) and per-email (3/day) limits while skipping blank emails (AC-15)', async () => {
    const service = new ContactService({
      verifier: { verify: vi.fn().mockResolvedValue({ status: 'passed' }) },
      queue: { enqueue: vi.fn().mockResolvedValue({ ok: true, jobId: 'contact-rl' }) },
    });
    const app = buildTestApp(service, true);

    // 3 requests for the same email from distinct IPs pass; 4th hits 429 CONTACT_RATE_LIMITED.
    const uniqueEmail = `rl-${Date.now()}@example.com`;
    for (let i = 1; i <= 3; i += 1) {
      const ok = await request(app)
        .post('/api/contact')
        .set('X-Forwarded-For', `198.51.100.${i}`)
        .send({ ...VALID_BODY, email: i === 2 ? uniqueEmail.toUpperCase() : uniqueEmail });
      expect(ok.status).toBe(202);
    }

    const fourthEmail = await request(app)
      .post('/api/contact')
      .set('X-Forwarded-For', '198.51.100.4')
      .send({ ...VALID_BODY, email: uniqueEmail });
    expect(fourthEmail.status).toBe(429);
    expect(fourthEmail.headers['cache-control']).toBe('no-store');
    expect(fourthEmail.body).toMatchObject({ error: ContactErrorCode.CONTACT_RATE_LIMITED });

    // 4 blank-email invalid requests from distinct IPs all hit 400 (never sharing a blank email bucket).
    for (let i = 10; i < 14; i += 1) {
      const blankRes = await request(app)
        .post('/api/contact')
        .set('X-Forwarded-For', `198.51.100.${i}`)
        .send({ ...VALID_BODY, email: '   ' });
      expect(blankRes.status).toBe(400);
    }

    // 5 requests from one IP with distinct emails pass; 6th hits 429 CONTACT_RATE_LIMITED.
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
    for (let i = 1; i <= 5; i += 1) {
      const ok = await request(app)
        .post('/api/contact')
        .set('X-Forwarded-For', ip)
        .send({ ...VALID_BODY, email: `ip-user-${Date.now()}-${i}@example.com` });
      expect(ok.status).toBe(202);
    }

    const sixthIp = await request(app)
      .post('/api/contact')
      .set('X-Forwarded-For', ip)
      .send({ ...VALID_BODY, email: `ip-user-${Date.now()}-6@example.com` });
    expect(sixthIp.status).toBe(429);
    expect(sixthIp.headers['cache-control']).toBe('no-store');
    expect(sixthIp.body).toMatchObject({ error: ContactErrorCode.CONTACT_RATE_LIMITED });
  });

  it('requires CONTACT_INBOX_EMAIL and TURNSTILE_SECRET_KEY only in production (AC-26)', () => {
    expect(productionContactInboxProblems({ NODE_ENV: 'development' })).toEqual([]);
    expect(productionContactInboxProblems({ NODE_ENV: 'production' })).toEqual([
      'CONTACT_INBOX_EMAIL is required in production.',
    ]);
    expect(
      productionContactInboxProblems({
        NODE_ENV: 'production',
        CONTACT_INBOX_EMAIL: 'support@example.com',
      }),
    ).toEqual([]);

    expect(productionTurnstileProblems({ NODE_ENV: 'development' })).toEqual([]);
    expect(productionTurnstileProblems({ NODE_ENV: 'production' })).toEqual([
      'TURNSTILE_SECRET_KEY is required in production.',
    ]);
    expect(
      productionTurnstileProblems({
        NODE_ENV: 'production',
        TURNSTILE_SECRET_KEY: '0x4AAAAAA_live',
      }),
    ).toEqual([]);
  });
});
