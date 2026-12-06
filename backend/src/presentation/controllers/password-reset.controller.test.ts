import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTestDb, resetDatabase, startPg, stopPg } from '../../test-support/pg-test-database.js';
import {
  businessMembers,
  businesses,
  passwordResetTokens,
  refreshTokens,
  users,
} from '../../infrastructure/database/drizzle/schema.js';
import { DrizzlePasswordResetRepository } from '../../infrastructure/database/drizzle/repositories/password-reset.repository.js';
import { DrizzleAuthRepository } from '../../infrastructure/database/drizzle/repositories/auth.repository.js';
import { PasswordResetService } from '../../application/services/password-reset.service.js';
import { AuthService } from '../../application/services/auth.service.js';
import { createPasswordResetRouter } from './password-reset.controller.js';
import {
  generatePasswordResetToken,
  hashPasswordResetToken,
} from '../../domain/password-reset-token.js';

describe('password reset routes and PostgreSQL concurrency', () => {
  const resetRepo = new DrizzlePasswordResetRepository();
  const authRepo = new DrizzleAuthRepository();
  const authService = new AuthService(authRepo);

  const enqueueResetLink = vi.fn(async () => true);
  const enqueuePasswordChanged = vi.fn(async () => true);

  const service = new PasswordResetService({
    passwordResetRepository: resetRepo,
    enqueuePasswordChanged,
  });

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/api/auth/password-reset',
    createPasswordResetRouter({
      passwordResetService: service,
      enqueueResetLink,
    }),
  );

  beforeAll(async () => {
    await startPg();
  });

  afterAll(async () => {
    await stopPg();
  });

  beforeEach(async () => {
    await resetDatabase();
    vi.clearAllMocks();
    enqueueResetLink.mockResolvedValue(true);
    enqueuePasswordChanged.mockResolvedValue(true);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  async function seedUser(opts: { email: string; password?: string | null; isActive?: boolean }) {
    const db = getTestDb();
    const passwordHash =
      opts.password === null ? null : await bcrypt.hash(opts.password ?? 'old-password-123', 10);
    const [row] = await db
      .insert(users)
      .values({
        email: opts.email,
        name: 'Seller',
        passwordHash,
        isActive: opts.isActive ?? true,
      })
      .returning();
    return row;
  }

  it('answers byte-identical 202 with AC-15 headers for any valid email and 503 when queue rejects', async () => {
    await seedUser({ email: 'active@example.com' });
    await seedUser({ email: 'inactive@example.com', isActive: false });
    await seedUser({ email: 'invited@example.com', password: null });

    const responses = await Promise.all(
      [
        'active@example.com',
        'inactive@example.com',
        'invited@example.com',
        'nobody@example.com',
      ].map((email) => request(app).post('/api/auth/password-reset/request').send({ email })),
    );

    const texts = responses.map((res) => res.text);
    expect(new Set(texts).size).toBe(1);
    for (const res of responses) {
      expect(res.status).toBe(202);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');
    }

    enqueueResetLink.mockResolvedValueOnce(false);
    const unavailable = await request(app)
      .post('/api/auth/password-reset/request')
      .send({ email: 'nobody@example.com' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toEqual({
      error: 'PASSWORD_RESET_UNAVAILABLE',
      message: 'We could not send the email right now. Try again in a minute.',
    });
    expect(unavailable.headers['cache-control']).toBe('no-store');
    expect(unavailable.headers['referrer-policy']).toBe('no-referrer');
    expect(unavailable.headers['x-robots-tag']).toBe('noindex');
  });

  it('validates password before token on confirm and completes reset atomically (AC-7, AC-8, AC-9, AC-10)', async () => {
    const user = await seedUser({ email: 'owner@example.com', password: 'old-password-123' });
    const loginTokens = await authService.login('owner@example.com', 'old-password-123');

    const badBoth = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: 'short', password: 'tiny' });
    expect(badBoth.status).toBe(400);
    expect(badBoth.body.error).toBe('VALIDATION_ERROR');
    expect(badBoth.body.fields.password).toMatch(/at least 8/i);

    const badTokenOnly = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: 'short', password: 'new-password-456' });
    expect(badTokenOnly.status).toBe(400);
    expect(badTokenOnly.body.error).toBe('RESET_LINK_INVALID');

    const rawToken = generatePasswordResetToken();
    const issued = await resetRepo.issueToken({
      userId: user.id,
      tokenHash: hashPasswordResetToken(rawToken),
      ttlMinutes: 60,
      requestIp: '203.0.113.1',
      requestUserAgent: 'Firefox/124.0',
    });
    expect(issued.status).toBe('ISSUED');

    const verified = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: rawToken });
    expect(verified.status).toBe(200);
    expect(verified.body.email).toBe('owner@example.com');

    // Even if PASSWORD_CHANGED enqueue fails, confirm still succeeds (AC-10).
    enqueuePasswordChanged.mockResolvedValueOnce(false);
    const confirmed = await request(app)
      .post('/api/auth/password-reset/confirm')
      .set('Cookie', `refreshToken=${loginTokens.refreshToken}`)
      .send({ token: rawToken, password: 'new-password-456' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toEqual({ success: true });
    expect(confirmed.headers['set-cookie']?.[0]).toContain('refreshToken=;');
    expect(enqueuePasswordChanged).toHaveBeenCalledTimes(1);

    await expect(authService.login('owner@example.com', 'old-password-123')).rejects.toThrow();
    const afterLogin = await authService.login('owner@example.com', 'new-password-456');
    expect(afterLogin.accessToken).toBeTruthy();

    await expect(authService.refresh(loginTokens.refreshToken)).rejects.toThrow();

    const replay = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: rawToken, password: 'another-password-789' });
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe('RESET_LINK_INVALID');
  });

  it('handles parallel issues, parallel confirms, and refresh racing confirm safely (AC-6, AC-8)', async () => {
    const db = getTestDb();
    const user = await seedUser({ email: 'race@example.com', password: 'old-password-123' });

    const tokA = generatePasswordResetToken();
    const tokB = generatePasswordResetToken();
    await Promise.all([
      resetRepo.issueToken({
        userId: user.id,
        tokenHash: hashPasswordResetToken(tokA),
        ttlMinutes: 60,
        requestIp: null,
        requestUserAgent: null,
      }),
      resetRepo.issueToken({
        userId: user.id,
        tokenHash: hashPasswordResetToken(tokB),
        ttlMinutes: 60,
        requestIp: null,
        requestUserAgent: null,
      }),
    ]);

    const rows = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, user.id));
    const liveRows = rows.filter((r) => r.usedAt === null && r.revokedAt === null);
    expect(liveRows).toHaveLength(1);
    const winningToken = liveRows[0].tokenHash === hashPasswordResetToken(tokA) ? tokA : tokB;

    const session = await authService.login('race@example.com', 'old-password-123');
    const [r1, r2] = await Promise.allSettled([
      authService.refresh(session.refreshToken),
      authService.refresh(session.refreshToken),
    ]);
    const fulfilledRefresh = [r1, r2].filter((r) => r.status === 'fulfilled');
    expect(fulfilledRefresh).toHaveLength(1);
    const currentRefresh = fulfilledRefresh[0].value.refreshToken;

    const [c1, c2, racedRefresh] = await Promise.all([
      request(app)
        .post('/api/auth/password-reset/confirm')
        .send({ token: winningToken, password: 'new-password-456' }),
      request(app)
        .post('/api/auth/password-reset/confirm')
        .send({ token: winningToken, password: 'new-password-789' }),
      authService.refresh(currentRefresh).then(
        (res) => ({ ok: true as const, token: res.refreshToken }),
        () => ({ ok: false as const }),
      ),
    ]);

    expect([c1.status, c2.status].sort()).toEqual([200, 400]);

    // If refresh committed before confirm, confirm MUST have revoked the minted token too.
    if (racedRefresh.ok) {
      await expect(authService.refresh(racedRefresh.token)).rejects.toThrow();
    }
    const remainingActive = (
      await db.select().from(refreshTokens).where(eq(refreshTokens.userId, user.id))
    ).filter((row) => !row.revoked);
    expect(remainingActive).toHaveLength(0);
  });

  it('picks primary timezone from earliest ACTIVE membership and falls back to Asia/Dhaka', async () => {
    const db = getTestDb();
    const user = await seedUser({ email: 'tz@example.com' });
    expect(await resetRepo.findPrimaryTimeZone(user.id)).toBe('Asia/Dhaka');

    const [removedBiz] = await db
      .insert(businesses)
      .values({ name: 'Removed', timezone: 'Europe/Paris' })
      .returning();
    const [firstActive] = await db
      .insert(businesses)
      .values({ name: 'First Active', timezone: 'America/New_York' })
      .returning();
    const [secondActive] = await db
      .insert(businesses)
      .values({ name: 'Second Active', timezone: 'Asia/Tokyo' })
      .returning();

    await db.insert(businessMembers).values([
      {
        businessId: removedBiz.id,
        userId: user.id,
        role: 'STAFF',
        status: 'REMOVED',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        businessId: secondActive.id,
        userId: user.id,
        role: 'STAFF',
        status: 'ACTIVE',
        createdAt: new Date('2026-03-01T00:00:00.000Z'),
      },
      {
        businessId: firstActive.id,
        userId: user.id,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    ]);

    expect(await resetRepo.findPrimaryTimeZone(user.id)).toBe('America/New_York');
  });
});
