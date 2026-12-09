import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { eq, sql } from 'drizzle-orm';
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
import { processPasswordResetJob } from '../../application/services/password-reset-worker.js';
import { AuthService } from '../../application/services/auth.service.js';
import { UnauthorizedError } from '../../domain/errors.js';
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
    expect(confirmed.headers['set-cookie']?.[0]).toContain('HttpOnly');
    expect(confirmed.headers['set-cookie']?.[0]).toContain('SameSite=Strict');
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

  // Covers AC-2, AC-4, AC-15: request normalisation, IPv4 mapped IPv6 stripping, UA 512 cap,
  // server clock injection, and VALIDATION_ERROR response headers.
  it('normalises request email, strips ::ffff: IP, caps user agent at 512 chars, uses server clock, and rejects bad email', async () => {
    const fixedNow = new Date('2026-12-08T12:00:00.000Z');
    const clockedApp = express();
    clockedApp.set('trust proxy', 1);
    clockedApp.use(express.json());
    clockedApp.use(
      '/api/auth/password-reset',
      createPasswordResetRouter({
        passwordResetService: service,
        enqueueResetLink,
        now: () => fixedNow,
      }),
    );

    const longUa = 'B'.repeat(700);
    const okRes = await request(clockedApp)
      .post('/api/auth/password-reset/request')
      .set('X-Forwarded-For', '::ffff:203.0.113.10')
      .set('User-Agent', `  ${longUa}  `)
      .send({ email: '  Owner@Example.COM  ' });

    expect(okRes.status).toBe(202);
    expect(enqueueResetLink).toHaveBeenCalledWith({
      kind: 'RESET_LINK',
      email: 'owner@example.com',
      requestIp: '203.0.113.10',
      requestUserAgent: 'B'.repeat(512),
      requestedAt: fixedNow.toISOString(),
    });

    const badRes = await request(clockedApp)
      .post('/api/auth/password-reset/request')
      .send({ email: 'not-an-email' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error).toBe('VALIDATION_ERROR');
    expect(badRes.body.fields.email).toBeTruthy();
    expect(badRes.headers['cache-control']).toBe('no-store');
    expect(badRes.headers['referrer-policy']).toBe('no-referrer');
    expect(badRes.headers['x-robots-tag']).toBe('noindex');
  });

  // Covers AC-5, AC-6, AC-7, AC-8, AC-15, AC-18: reject expired, revoked, used, inactive,
  // passwordless, unknown, and malformed tokens; enforce 129 char password error before token check.
  it('rejects every invalid token lifecycle state on verify and confirm without altering password or refresh tokens', async () => {
    const db = getTestDb();
    const activeUser = await seedUser({
      email: 'states@example.com',
      password: 'old-password-123',
    });
    const session = await authService.login('states@example.com', 'old-password-123');

    const badVerify = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: 'short-token' });
    expect(badVerify.status).toBe(400);
    expect(badVerify.body.error).toBe('RESET_LINK_INVALID');
    expect(badVerify.headers['cache-control']).toBe('no-store');

    const unknownVerify = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: 'C'.repeat(43) });
    expect(unknownVerify.status).toBe(400);
    expect(unknownVerify.body.error).toBe('RESET_LINK_INVALID');

    const expiredToken = generatePasswordResetToken();
    const expiredIssued = await resetRepo.issueToken({
      userId: activeUser.id,
      tokenHash: hashPasswordResetToken(expiredToken),
      ttlMinutes: 60,
      requestIp: null,
      requestUserAgent: null,
    });
    expect(expiredIssued.status).toBe('ISSUED');
    if (expiredIssued.status === 'ISSUED') {
      await db
        .update(passwordResetTokens)
        .set({ expiresAt: new Date(Date.now() - 61 * 60 * 1000) })
        .where(eq(passwordResetTokens.id, expiredIssued.token.id));
    }

    const expiredVerify = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: expiredToken });
    expect(expiredVerify.status).toBe(400);
    expect(expiredVerify.body.error).toBe('RESET_LINK_INVALID');

    const expiredConfirm = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: expiredToken, password: 'new-password-456' });
    expect(expiredConfirm.status).toBe(400);
    expect(expiredConfirm.body.error).toBe('RESET_LINK_INVALID');
    // Old password and refresh token must remain untouched after rejected confirm.
    await expect(authService.login('states@example.com', 'old-password-123')).resolves.toBeTruthy();
    await expect(authService.refresh(session.refreshToken)).resolves.toBeTruthy();

    // Issuing a newer token revokes any earlier live row (AC-6).
    const firstToken = generatePasswordResetToken();
    await resetRepo.issueToken({
      userId: activeUser.id,
      tokenHash: hashPasswordResetToken(firstToken),
      ttlMinutes: 60,
      requestIp: null,
      requestUserAgent: null,
    });
    const secondToken = generatePasswordResetToken();
    await resetRepo.issueToken({
      userId: activeUser.id,
      tokenHash: hashPasswordResetToken(secondToken),
      ttlMinutes: 60,
      requestIp: null,
      requestUserAgent: null,
    });
    const revokedVerify = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: firstToken });
    expect(revokedVerify.status).toBe(400);
    expect(revokedVerify.body.error).toBe('RESET_LINK_INVALID');

    // Overlong 129 char password triggers VALIDATION_ERROR before token validation.
    const tooLongConfirm = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: 'bad', password: 'x'.repeat(129) });
    expect(tooLongConfirm.status).toBe(400);
    expect(tooLongConfirm.body.error).toBe('VALIDATION_ERROR');
    expect(tooLongConfirm.body.fields.password).toBeTruthy();

    // Inactive and passwordless users cannot verify or confirm even if a token row exists.
    const suspendedUser = await seedUser({ email: 'suspended@example.com', isActive: false });
    const suspendedToken = generatePasswordResetToken();
    await db.insert(passwordResetTokens).values({
      userId: suspendedUser.id,
      tokenHash: hashPasswordResetToken(suspendedToken),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const inactiveVerify = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: suspendedToken });
    expect(inactiveVerify.status).toBe(400);
    expect(inactiveVerify.body.error).toBe('RESET_LINK_INVALID');

    const oauthUser = await seedUser({ email: 'oauth@example.com', password: null });
    const oauthToken = generatePasswordResetToken();
    await db.insert(passwordResetTokens).values({
      userId: oauthUser.id,
      tokenHash: hashPasswordResetToken(oauthToken),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const oauthConfirm = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: oauthToken, password: 'new-password-456' });
    expect(oauthConfirm.status).toBe(400);
    expect(oauthConfirm.body.error).toBe('RESET_LINK_INVALID');
  });

  // Covers AC-15: 500 internal error path preserves AC-15 headers and omits exception message.
  it('returns safe 500 JSON with AC-15 headers across request, verify, and confirm when dependencies throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const throwingService = {
      verify: vi.fn(async () => {
        throw new Error('sensitive verify db error');
      }),
      confirm: vi.fn(async () => {
        throw new Error('sensitive confirm db error');
      }),
    } as unknown as PasswordResetService;
    const throwingEnqueue = vi.fn(async () => {
      throw new Error('sensitive redis url leak');
    });

    const errApp = express();
    errApp.use(express.json());
    errApp.use(
      '/api/auth/password-reset',
      createPasswordResetRouter({
        passwordResetService: throwingService,
        enqueueResetLink: throwingEnqueue,
      }),
    );

    const validTok = generatePasswordResetToken();
    const responses = await Promise.all([
      request(errApp).post('/api/auth/password-reset/request').send({ email: 'owner@example.com' }),
      request(errApp).post('/api/auth/password-reset/verify').send({ token: validTok }),
      request(errApp)
        .post('/api/auth/password-reset/confirm')
        .send({ token: validTok, password: 'valid-password-123' }),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(500);
      expect(res.body.error).toBe('INTERNAL_ERROR');
      expect(res.text).not.toContain('sensitive');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-robots-tag']).toBe('noindex');
    }
  });

  // Covers AC-3, AC-4, AC-5, AC-6, AC-8, AC-10, AC-16: DB constraints, TTL, timezone tie breaking,
  // expired/inactive refresh rotation, and structured JSON log allow list audit.
  it('enforces PG constraints, 60 minute TTL, timezone tie breaking, refresh expiry checks, and log allow list', async () => {
    const db = getTestDb();
    const user = await seedUser({ email: 'pg-checks@example.com', password: 'old-password-123' });

    // issueToken sets DB expiry 60 minutes after created_at and skips ineligible states.
    const raw = generatePasswordResetToken();
    const issued = await resetRepo.issueToken({
      userId: user.id,
      tokenHash: hashPasswordResetToken(raw),
      ttlMinutes: 60,
      requestIp: null,
      requestUserAgent: null,
    });
    expect(issued.status).toBe('ISSUED');
    if (issued.status === 'ISSUED') {
      const diffMinutes =
        (issued.token.expiresAt.getTime() - issued.token.createdAt.getTime()) / 60_000;
      expect(diffMinutes).toBeGreaterThanOrEqual(59.9);
      expect(diffMinutes).toBeLessThanOrEqual(60.1);

      // CHECK constraint rejects non null used_at + revoked_at together.
      await expect(
        db
          .update(passwordResetTokens)
          .set({ usedAt: new Date(), revokedAt: new Date() })
          .where(eq(passwordResetTokens.id, issued.token.id)),
      ).rejects.toThrow();

      // Partial unique index rejects inserting a second live row for the same user.
      await expect(
        db.insert(passwordResetTokens).values({
          userId: user.id,
          tokenHash: hashPasswordResetToken(generatePasswordResetToken()),
          expiresAt: new Date(Date.now() + 3600_000),
        }),
      ).rejects.toThrow();
    }

    const inactive = await seedUser({ email: 'skip-inactive@example.com', isActive: false });
    const noPassword = await seedUser({ email: 'skip-nopw@example.com', password: null });
    await expect(
      resetRepo.issueToken({
        userId: inactive.id,
        tokenHash: '1'.repeat(64),
        ttlMinutes: 60,
        requestIp: null,
        requestUserAgent: null,
      }),
    ).resolves.toEqual({ status: 'SKIPPED', reason: 'INACTIVE' });
    await expect(
      resetRepo.issueToken({
        userId: noPassword.id,
        tokenHash: '2'.repeat(64),
        ttlMinutes: 60,
        requestIp: null,
        requestUserAgent: null,
      }),
    ).resolves.toEqual({ status: 'SKIPPED', reason: 'NO_PASSWORD' });
    await expect(
      resetRepo.issueToken({
        userId: '00000000-0000-4000-8000-000000000000',
        tokenHash: '3'.repeat(64),
        ttlMinutes: 60,
        requestIp: null,
        requestUserAgent: null,
      }),
    ).resolves.toEqual({ status: 'SKIPPED', reason: 'NO_ACCOUNT' });

    // Timezone tie breaking by lowest member id when createdAt is equal, plus fallback for bad zone.
    const sameCreatedAt = new Date('2026-04-01T00:00:00.000Z');
    const [bizA] = await db
      .insert(businesses)
      .values({ name: 'Tie A', timezone: 'UTC' })
      .returning();
    const [bizB] = await db
      .insert(businesses)
      .values({ name: 'Tie B', timezone: 'America/Chicago' })
      .returning();
    await db.insert(businessMembers).values([
      {
        id: '00000000-0000-4000-8000-000000000002',
        businessId: bizB.id,
        userId: user.id,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: sameCreatedAt,
      },
      {
        id: '00000000-0000-4000-8000-000000000001',
        businessId: bizA.id,
        userId: user.id,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: sameCreatedAt,
      },
    ]);
    expect(await resetRepo.findPrimaryTimeZone(user.id)).toBe('UTC');

    const badTzUser = await seedUser({ email: 'bad-tz@example.com' });
    const [badBiz] = await db
      .insert(businesses)
      .values({ name: 'Mars', timezone: 'Mars/Olympus' })
      .returning();
    await db.insert(businessMembers).values({
      businessId: badBiz.id,
      userId: badTzUser.id,
      role: 'OWNER',
      status: 'ACTIVE',
    });
    expect(await resetRepo.findPrimaryTimeZone(badTzUser.id)).toBe('Asia/Dhaka');

    // Confirm refresh revocation uses the partial live user index on refresh_tokens.
    const indexRows = await db.execute(
      sql`select indexname, indexdef from pg_indexes where tablename = 'refresh_tokens' and indexname = 'refresh_tokens_user_live_idx'`,
    );
    expect(indexRows.rows).toHaveLength(1);
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      const explained = await tx.execute(
        sql`explain update ${refreshTokens} set revoked = true where user_id = ${user.id} and revoked = false`,
      );
      const planText = (explained.rows ?? [])
        .map((row) => String((row as { 'QUERY PLAN'?: unknown })['QUERY PLAN'] ?? ''))
        .join('\n');
      expect(planText).toContain('refresh_tokens_user_live_idx');
    });

    // rotateRefreshToken rejects expired tokens and inactive users (AC-8).
    await authRepo.createRefreshToken(user.id, 'expired-refresh', new Date(Date.now() - 60_000));
    await expect(
      authRepo.rotateRefreshToken('expired-refresh', 'next-refresh', new Date(Date.now() + 60_000)),
    ).resolves.toEqual({ status: 'INVALID' });

    await authRepo.createRefreshToken(
      inactive.id,
      'inactive-refresh',
      new Date(Date.now() + 60_000),
    );
    await expect(
      authRepo.rotateRefreshToken(
        'inactive-refresh',
        'next-refresh-2',
        new Date(Date.now() + 60_000),
      ),
    ).resolves.toEqual({ status: 'INACTIVE' });

    // Audit structured JSON logs emitted by routes (AC-16).
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await request(app)
      .post('/api/auth/password-reset/request')
      .send({ email: 'pg-checks@example.com' });
    enqueueResetLink.mockResolvedValueOnce(false);
    await request(app)
      .post('/api/auth/password-reset/request')
      .send({ email: 'pg-checks@example.com' });
    await request(app).post('/api/auth/password-reset/verify').send({ token: 'bad' });
    await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: raw, password: 'new-password-456' });

    const allowedKeys = new Set([
      'event',
      'at',
      'userId',
      'tokenId',
      'reason',
      'endpoint',
      'attempt',
      'errorCode',
    ]);
    const logLines = [...infoSpy.mock.calls, ...warnSpy.mock.calls].map((c) => String(c[0]));
    expect(logLines.length).toBeGreaterThanOrEqual(4);
    for (const line of logLines) {
      expect(line).not.toContain('pg-checks@example.com');
      expect(line).not.toContain(raw);
      expect(line).not.toContain(hashPasswordResetToken(raw));
      const parsed = JSON.parse(line) as Record<string, unknown>;
      for (const key of Object.keys(parsed)) {
        expect(allowedKeys.has(key)).toBe(true);
      }
    }
  });

  // Covers AC-6, AC-12: an active late job from a timed out request must neither
  // send an email nor revoke a newer token issued by a successful retry.
  it('prevents an active late job from revoking a newer retry link or sending after 503 (AC-12)', async () => {
    const user = await seedUser({ email: 'late-job@example.com', password: 'old-password-123' });
    const issuedTokens: string[] = [];
    const sendResetLink = vi.fn(async (content: { resetUrl: string }) => {
      const token = content.resetUrl.split('#')[1] ?? '';
      issuedTokens.push(token);
      return { ok: true };
    });

    const t1 = new Date('2026-12-08T10:00:00.000Z');
    const t2 = new Date('2026-12-08T10:00:05.000Z');

    const baseDeps = {
      passwordResetRepository: resetRepo,
      sendResetLink,
      sendPasswordChanged: vi.fn(async () => ({ ok: true })),
      emailReplyTo: undefined,
      buildResetUrl: (tok: string) => `https://shop.example.com/reset-password#${tok}`,
      buildForgotPasswordUrl: () => 'https://shop.example.com/forgot-password',
      isJobApproved: async () => true,
      now: () => t2,
    };

    // Retry succeeds and issues Token B.
    const retryOutcome = await processPasswordResetJob(
      baseDeps,
      {
        kind: 'RESET_LINK',
        email: 'late-job@example.com',
        requestIp: '203.0.113.1',
        requestUserAgent: null,
        requestedAt: t2.toISOString(),
      },
      1,
      vi.fn(async () => undefined),
    );
    expect(retryOutcome).toEqual({ outcome: 'SENT' });
    expect(issuedTokens).toHaveLength(1);
    const tokenB = issuedTokens[0];

    const verifyBefore = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: tokenB });
    expect(verifyBefore.status).toBe(200);

    // Late active job (requested earlier at t1) without an approval key must
    // fail closed without touching PG or sending.
    const approvedKeys = new Set<string>(['password-reset-approved-retry']);
    const fencedOutcome = await processPasswordResetJob(
      {
        ...baseDeps,
        isJobApproved: async (id) => (id ? approvedKeys.has(id) : false),
      },
      {
        kind: 'RESET_LINK',
        email: 'late-job@example.com',
        requestIp: '203.0.113.1',
        requestUserAgent: null,
        requestedAt: t1.toISOString(),
      },
      1,
      vi.fn(async () => undefined),
      'password-reset-late',
    );
    expect(fencedOutcome).toEqual({ outcome: 'IGNORED', reason: 'UNAPPROVED' });
    expect(sendResetLink).toHaveBeenCalledTimes(1);

    // Late active job (requested earlier at t1) without the cancellation fence
    // must still be refused by issueToken so Token B stays live.
    const lateOutcome = await processPasswordResetJob(
      baseDeps,
      {
        kind: 'RESET_LINK',
        email: 'late-job@example.com',
        requestIp: '203.0.113.1',
        requestUserAgent: null,
        requestedAt: t1.toISOString(),
      },
      1,
      vi.fn(async () => undefined),
    );
    expect(lateOutcome).toEqual({ outcome: 'IGNORED', reason: 'STALE_REQUEST' });
    expect(sendResetLink).toHaveBeenCalledTimes(1);

    const verifyAfter = await request(app)
      .post('/api/auth/password-reset/verify')
      .send({ token: tokenB });
    expect(verifyAfter.status).toBe(200);

    const rows = await getTestDb()
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].revokedAt).toBeNull();
  });

  // Covers AC-8: an in-flight old-password login must fail or be revoked when confirmReset commits.
  it('prevents an in-flight old-password login from leaving a usable refresh token after confirm (AC-8)', async () => {
    const db = getTestDb();
    const user = await seedUser({ email: 'login-race@example.com', password: 'old-password-123' });
    const [biz] = await db.insert(businesses).values({ name: 'Race Shop' }).returning();
    await db.insert(businessMembers).values({
      businessId: biz.id,
      userId: user.id,
      role: 'OWNER',
      status: 'ACTIVE',
    });

    const rawToken = generatePasswordResetToken();
    await resetRepo.issueToken({
      userId: user.id,
      tokenHash: hashPasswordResetToken(rawToken),
      ttlMinutes: 60,
      requestIp: null,
      requestUserAgent: null,
    });

    let resolveCompareStarted: () => void = () => undefined;
    const compareStarted = new Promise<void>((resolve) => {
      resolveCompareStarted = resolve;
    });
    let releaseCompare: () => void = () => undefined;
    const compareReleased = new Promise<void>((resolve) => {
      releaseCompare = resolve;
    });

    const realCompare = bcrypt.compare.bind(bcrypt);
    const compareSpy = vi
      .spyOn(bcrypt, 'compare')
      .mockImplementationOnce(async (data, encrypted) => {
        const matched = await realCompare(data, encrypted);
        resolveCompareStarted();
        await compareReleased;
        return matched;
      });

    const inFlightLogin = authService.login('login-race@example.com', 'old-password-123');
    await compareStarted;

    const confirmRes = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({ token: rawToken, password: 'new-password-456' });
    expect(confirmRes.status).toBe(200);

    releaseCompare();
    await expect(inFlightLogin).rejects.toThrow(UnauthorizedError);
    compareSpy.mockRestore();

    const activeAfterInterleave = (
      await db.select().from(refreshTokens).where(eq(refreshTokens.userId, user.id))
    ).filter((row) => !row.revoked);
    expect(activeAfterInterleave).toHaveLength(0);

    // True concurrent PG race between confirm and multiple old-password logins.
    const concurrentUser = await seedUser({
      email: 'login-concurrent@example.com',
      password: 'old-password-123',
    });
    await db.insert(businessMembers).values({
      businessId: biz.id,
      userId: concurrentUser.id,
      role: 'STAFF',
      status: 'ACTIVE',
    });
    const concurrentRaw = generatePasswordResetToken();
    await resetRepo.issueToken({
      userId: concurrentUser.id,
      tokenHash: hashPasswordResetToken(concurrentRaw),
      ttlMinutes: 60,
      requestIp: null,
      requestUserAgent: null,
    });

    const [confirmConcurrent, ...loginAttempts] = await Promise.all([
      request(app)
        .post('/api/auth/password-reset/confirm')
        .send({ token: concurrentRaw, password: 'new-password-789' }),
      authService.login('login-concurrent@example.com', 'old-password-123').then(
        (tokens) => ({ ok: true as const, refreshToken: tokens.refreshToken }),
        () => ({ ok: false as const }),
      ),
      authService.login('login-concurrent@example.com', 'old-password-123').then(
        (tokens) => ({ ok: true as const, refreshToken: tokens.refreshToken }),
        () => ({ ok: false as const }),
      ),
    ]);

    expect(confirmConcurrent.status).toBe(200);
    for (const attempt of loginAttempts) {
      if (attempt.ok) {
        await expect(authService.refresh(attempt.refreshToken)).rejects.toThrow();
      }
    }

    const activeAfterConcurrent = (
      await db.select().from(refreshTokens).where(eq(refreshTokens.userId, concurrentUser.id))
    ).filter((row) => !row.revoked);
    expect(activeAfterConcurrent).toHaveLength(0);
  });
});
