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

  it('normalises ::ffff: IPv4-mapped remote IP, keeps first Zod issue per field, and preserves no-store without PII logs on 413/503 (AC-15, AC-18)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const submitSpy = vi.fn().mockResolvedValue({ status: 'accepted' });
    const customService = { submit: submitSpy } as unknown as ContactService;

    const app = express();
    app.use('/api/contact', setContactSecurityHeaders);
    app.use(express.json({ limit: '100b' }));
    app.use('/api/contact', createContactRouter({ contactService: customService }));
    app.use(handleUnhandledError);

    // Express socket remoteAddress on dual-stack hosts often carries ::ffff: prefix.
    await request(app)
      .post('/api/contact')
      .set('X-Forwarded-For', '::ffff:203.0.113.5')
      .send(VALID_BODY);
    const ipv4MappedApp = express();
    ipv4MappedApp.use((req, _res, next) => {
      Object.defineProperty(req, 'ip', { value: '::ffff:203.0.113.5' });
      next();
    });
    ipv4MappedApp.use(express.json());
    ipv4MappedApp.use('/api/contact', createContactRouter({ contactService: customService }));
    await request(ipv4MappedApp).post('/api/contact').send(VALID_BODY);
    expect(submitSpy).toHaveBeenCalledWith(expect.any(Object), '203.0.113.5');

    // Oversized JSON body returns 413 VALIDATION_ERROR with Cache-Control: no-store.
    const oversized = await request(app)
      .post('/api/contact')
      .send({ ...VALID_BODY, message: 'X'.repeat(300) });
    expect(oversized.status).toBe(413);
    expect(oversized.headers['cache-control']).toBe('no-store');
    expect(oversized.body).toMatchObject({ error: ContactErrorCode.VALIDATION_ERROR });

    // Malformed JSON logs no raw body PII.
    await request(app)
      .post('/api/contact')
      .set('Content-Type', 'application/json')
      .send('{"email":"secret-pii@example.com","name":');

    // Multiple issues on phone keep only the first message per field.
    const multiIssue = await request(ipv4MappedApp)
      .post('/api/contact')
      .send({ ...VALID_BODY, phone: `${'a'.repeat(40)}!` });
    expect(multiIssue.status).toBe(400);
    expect(multiIssue.body.fields.phone).toBe('Phone or WhatsApp must be 32 characters or fewer');

    // Unexpected throw from service returns 503 CONTACT_UNAVAILABLE with no-store and logs error name only.
    submitSpy.mockRejectedValueOnce(new TypeError('Unexpected failure for sadia@example.com'));
    const crashed = await request(ipv4MappedApp).post('/api/contact').send(VALID_BODY);
    expect(crashed.status).toBe(503);
    expect(crashed.headers['cache-control']).toBe('no-store');
    expect(crashed.body).toMatchObject({ error: ContactErrorCode.CONTACT_UNAVAILABLE });

    const loggedText = [...errorSpy.mock.calls, ...warnSpy.mock.calls].flat().map(String).join(' ');
    expect(loggedText).toContain('TypeError');
    expect(loggedText).not.toContain('sadia@example.com');
    expect(loggedText).not.toContain('secret-pii@example.com');
  });
});
