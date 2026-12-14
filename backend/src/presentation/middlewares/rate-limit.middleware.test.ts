import type { Server } from 'node:http';
import express from 'express';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { config } from '../../infrastructure/config.js';
import { closeRateLimitStore, getRateLimitRedisClient } from './redis-rate-limit-store.js';
import { clearGeneralRateLimitKeys } from './rate-limit.test-helpers.js';
import {
  globalRateLimiter,
  loginAccountRateLimiter,
  loginIpRateLimiter,
  nameUpdateRateLimiter,
  registerRateLimiter,
  uploadRateLimiter,
} from './rate-limit.middleware.js';

let server: Server;
let redis: Redis | null = null;
let redisUp = false;

/** TEST-NET-3 addresses keep each test's limiter keys isolated. */
let nextIp = 1;
function uniqueIp(): string {
  const ip = `198.51.100.${nextIp}`;
  nextIp += 1;
  return ip;
}

beforeAll(async () => {
  redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 1_000 });
  redis.on('error', () => {
    // Offline runs exercise the in process fallback; silence connection errors.
  });
  redisUp = await redis
    .ping()
    .then(() => true)
    .catch(() => false);
  if (redisUp) {
    const sharedClient = getRateLimitRedisClient();
    if (sharedClient.status !== 'ready') {
      await new Promise<void>((resolve) => sharedClient.once('ready', () => resolve()));
    }
    if (redis) await clearGeneralRateLimitKeys(redis);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(globalRateLimiter);

  app.get('/health', (_request, response) => {
    response.status(200).json({ ok: true });
  });

  app.post('/api/contact', (_request, response) => {
    response.status(202).json({ status: 'accepted' });
  });

  app.post('/api/contact/', (_request, response) => {
    response.status(202).json({ status: 'accepted' });
  });

  app.get('/limited', (_request, response) => {
    response.status(200).json({ ok: true });
  });

  app.post('/login', loginIpRateLimiter, loginAccountRateLimiter, (request, response) => {
    const isValid = request.body?.password === 'correct';
    response.status(isValid ? 200 : 401).json({ ok: isValid });
  });

  app.post('/register', registerRateLimiter, (_request, response) => {
    response.status(201).json({ ok: true });
  });

  app.post(
    '/upload',
    (request, _response, next) => {
      request.user = {
        userId: String(request.header('x-test-user') ?? 'anonymous'),
        memberships: [],
      };
      next();
    },
    uploadRateLimiter,
    (_request, response) => {
      response.status(200).json({ ok: true });
    },
  );

  app.patch(
    '/me/name',
    (request, _response, next) => {
      request.user = {
        userId: String(request.header('x-test-user') ?? 'anonymous'),
        memberships: [],
      };
      next();
    },
    nameUpdateRateLimiter,
    (_request, response) => {
      response.status(200).json({ ok: true });
    },
  );

  server = app.listen(0);
});

beforeEach(async () => {
  if (redis && redisUp) await clearGeneralRateLimitKeys(redis);
});

afterAll(async () => {
  if (redis && redisUp) await clearGeneralRateLimitKeys(redis);
  redis?.disconnect();
  await closeRateLimitStore();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe('rate limiting', () => {
  it('blocks repeated failed logins from one IP', async () => {
    const ip = uniqueIp();
    const email = `ip-${ip}@example.com`;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(server)
        .post('/login')
        .set('X-Forwarded-For', ip)
        .send({ email, password: 'wrong' });

      expect(response.status).toBe(401);
    }

    const blocked = await request(server)
      .post('/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: 'wrong' });

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    });
    expect(blocked.headers['ratelimit']).toBeDefined();
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['x-ratelimit-limit']).toBeUndefined();
  });

  it('blocks distributed failures against one account without blocking another', async () => {
    const email = `target-${uniqueIp()}@example.com`;

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const response = await request(server)
        .post('/login')
        .set('X-Forwarded-For', uniqueIp())
        .send({ email, password: 'wrong' });

      expect(response.status).toBe(401);
    }

    const blocked = await request(server)
      .post('/login')
      .set('X-Forwarded-For', uniqueIp())
      .send({ email, password: 'wrong' });

    expect(blocked.status).toBe(429);

    const otherAccount = await request(server)
      .post('/login')
      .set('X-Forwarded-For', uniqueIp())
      .send({ email: `other-${uniqueIp()}@example.com`, password: 'wrong' });

    expect(otherAccount.status).toBe(401);
  });

  it('does not count successful sign-ins against the login allowance', async () => {
    const ip = uniqueIp();
    const email = `success-${ip}@example.com`;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const response = await request(server)
        .post('/login')
        .set('X-Forwarded-For', ip)
        .send({ email, password: 'correct' });

      expect(response.status).toBe(200);
      // skipSuccessfulRequests decrements on the response finish event.
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  });

  it('blocks rapid registration from one IP', async () => {
    const ip = uniqueIp();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(server).post('/register').set('X-Forwarded-For', ip).send({});

      expect(response.status).toBe(201);
    }

    const blocked = await request(server).post('/register').set('X-Forwarded-For', ip).send({});

    expect(blocked.status).toBe(429);
  });

  it('limits uploads per authenticated user instead of per IP', async () => {
    const firstUser = `user-${uniqueIp()}`;
    const secondUser = `user-${uniqueIp()}`;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(server)
        .post('/upload')
        .set('X-Forwarded-For', uniqueIp())
        .set('x-test-user', firstUser)
        .send();

      expect(response.status).toBe(200);
    }

    const blocked = await request(server)
      .post('/upload')
      .set('X-Forwarded-For', uniqueIp())
      .set('x-test-user', firstUser)
      .send();

    expect(blocked.status).toBe(429);

    const otherUser = await request(server)
      .post('/upload')
      .set('X-Forwarded-For', uniqueIp())
      .set('x-test-user', secondUser)
      .send();

    expect(otherUser.status).toBe(200);
  });

  // covers spec 0013 AC-8: 10 requests per 15 minutes per userId for PATCH /api/auth/me/name
  it('limits display name updates per authenticated user without blocking another user', async () => {
    const firstUser = `name-user-${uniqueIp()}`;
    const secondUser = `name-user-${uniqueIp()}`;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(server)
        .patch('/me/name')
        .set('X-Forwarded-For', uniqueIp())
        .set('x-test-user', firstUser)
        .send({ name: 'Farhana Rahman' });

      expect(response.status).toBe(200);
    }

    const blocked = await request(server)
      .patch('/me/name')
      .set('X-Forwarded-For', uniqueIp())
      .set('x-test-user', firstUser)
      .send({ name: 'Farhana Rahman' });

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    });
    expect(blocked.headers['ratelimit']).toBeDefined();
    expect(blocked.headers['retry-after']).toBeDefined();

    const otherUser = await request(server)
      .patch('/me/name')
      .set('X-Forwarded-For', uniqueIp())
      .set('x-test-user', secondUser)
      .send({ name: 'Other Owner' });

    expect(otherUser.status).toBe(200);
  });

  it('limits the API per IP while leaving health probes alone', async () => {
    const ip = uniqueIp();

    for (let requestCount = 0; requestCount < 100; requestCount += 1) {
      const response = await request(server).get('/limited').set('X-Forwarded-For', ip);
      expect(response.status).toBe(200);
    }

    const blocked = await request(server).get('/limited').set('X-Forwarded-For', ip);
    expect(blocked.status).toBe(429);

    // The platform probe must still pass after the IP has exhausted its API quota.
    const health = await request(server).get('/health').set('X-Forwarded-For', ip);
    expect(health.status).toBe(200);

    // Spec 0015 AC-15: /api/contact has its own limiters and must be skipped by globalRateLimiter.
    const contactPost = await request(server)
      .post('/api/contact')
      .set('X-Forwarded-For', ip)
      .send({});
    expect(contactPost.status).toBe(202);
    const contactSlash = await request(server)
      .post('/api/contact/')
      .set('X-Forwarded-For', ip)
      .send({});
    expect(contactSlash.status).toBe(202);
  });

  it('isolates distinct visitors behind a two-hop proxy chain when trust proxy is 2', async () => {
    const twoHopApp = express();
    twoHopApp.set('trust proxy', 2);
    twoHopApp.use(express.json());
    twoHopApp.post('/register', registerRateLimiter, (_request, response) => {
      response.status(201).json({ ok: true });
    });

    const twoHopServer = twoHopApp.listen(0);
    const sharedVercelEgressIp = uniqueIp();
    const firstVisitorIp = uniqueIp();
    const secondVisitorIp = uniqueIp();

    try {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await request(twoHopServer)
          .post('/register')
          .set('X-Forwarded-For', `${firstVisitorIp}, ${sharedVercelEgressIp}`)
          .send({});
        expect(response.status).toBe(201);
      }

      const firstVisitorBlocked = await request(twoHopServer)
        .post('/register')
        .set('X-Forwarded-For', `${firstVisitorIp}, ${sharedVercelEgressIp}`)
        .send({});
      expect(firstVisitorBlocked.status).toBe(429);

      // A different visitor sharing the same Vercel egress IP keeps their own bucket.
      const secondVisitor = await request(twoHopServer)
        .post('/register')
        .set('X-Forwarded-For', `${secondVisitorIp}, ${sharedVercelEgressIp}`)
        .send({});
      expect(secondVisitor.status).toBe(201);
    } finally {
      await new Promise<void>((resolve, reject) => {
        twoHopServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
