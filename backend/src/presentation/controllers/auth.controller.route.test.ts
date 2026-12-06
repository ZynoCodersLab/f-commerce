import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { eq } from 'drizzle-orm';

vi.mock('../middlewares/rate-limit.middleware.js', () => ({
  nameUpdateRateLimiter: (
    _req: import('express').Request,
    _res: import('express').Response,
    next: import('express').NextFunction,
  ) => next(),
  uploadRateLimiter: (
    _req: import('express').Request,
    _res: import('express').Response,
    next: import('express').NextFunction,
  ) => next(),
}));

vi.mock('../middlewares/invite-rate-limit.middleware.js', () => {
  const passthrough = (
    _req: import('express').Request,
    _res: import('express').Response,
    next: import('express').NextFunction,
  ) => next();
  return {
    inviteAcceptRateLimiter: passthrough,
    inviteAcceptTokenRateLimiter: passthrough,
    invitePreviewRateLimiter: passthrough,
    invitePreviewTokenRateLimiter: passthrough,
    inviteWriteRateLimiter: passthrough,
    teamMutationRateLimiter: passthrough,
  };
});

import { authRouter } from './auth.controller.js';
import { businessRouter } from './business.controller.js';
import { invitationRouter } from './team.controller.js';
import { handleUnhandledError } from '../middlewares/error-handler.middleware.js';
import {
  businesses,
  businessMembers,
  invitations,
  users,
} from '../../infrastructure/database/drizzle/schema.js';
import { hashInviteToken } from '../../domain/invitation-token.js';
import { getTestDb, resetDatabase, startPg, stopPg } from '../../test-support/pg-test-database.js';

// Covers spec 0013 AC-1, AC-3, AC-4, AC-5, AC-6, AC-7 against real PostgreSQL.

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/auth', authRouter);
app.use('/api/business', businessRouter);
app.use('/api/invitations', invitationRouter);
app.use(handleUnhandledError);

describe('Owner name registration & confirmation routes (PostgreSQL)', () => {
  beforeAll(async () => {
    await startPg();
  });

  afterAll(async () => {
    await stopPg();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('registers with trimmed owner and business names, sets name_confirmed_at, and writes zero rows on 400 (AC-1, AC-3, AC-4, AC-6)', async () => {
    const db = getTestDb();

    // Invalid name returns 400 with fields and creates no rows
    const badRes = await request(app).post('/api/auth/register').send({
      email: 'owner@shop.com',
      password: 'password123',
      name: '   ',
      businessName: 'Maya\nTraders',
    });
    expect(badRes.status).toBe(400);
    expect(badRes.body).toMatchObject({
      error: 'Invalid input',
      message: 'Name is required',
      fields: {
        name: 'Name is required',
        businessName: 'Business name cannot include control characters or line breaks',
      },
    });
    expect(badRes.body.details).toBeDefined();
    expect(await db.select().from(users)).toHaveLength(0);
    expect(await db.select().from(businesses)).toHaveLength(0);
    expect(await db.select().from(businessMembers)).toHaveLength(0);

    // A repeat registration with the same email is rejected without creating extra rows.
    const initialRes = await request(app).post('/api/auth/register').send({
      email: '  Owner@Shop.com ',
      password: 'password123',
      name: 'Farhana Rahman',
      businessName: 'Maya Traders',
    });
    expect(initialRes.status).toBe(201);

    const duplicateRes = await request(app).post('/api/auth/register').send({
      email: 'OWNER@SHOP.COM',
      password: 'differentpassword',
      name: 'Another Owner',
      businessName: 'Another Shop',
    });
    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body).toEqual({ error: 'Email already exists' });
    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(businesses)).toHaveLength(1);
    expect(await db.select().from(businessMembers)).toHaveLength(1);

    const okRes = await request(app).post('/api/auth/register').send({
      email: 'fresh@shop.com',
      password: 'password123',
      name: '  Farhana Rahman  ',
      businessName: '  Maya Traders  ',
    });
    expect(okRes.status).toBe(201);
    const { accessToken, businessId } = okRes.body;

    const [savedUser] = await db.select().from(users).where(eq(users.email, 'fresh@shop.com'));
    const [savedBiz] = await db.select().from(businesses).where(eq(businesses.id, businessId));
    expect(savedUser.name).toBe('Farhana Rahman');
    expect(savedUser.nameConfirmedAt).toBeInstanceOf(Date);
    expect(savedBiz.name).toBe('Maya Traders');

    // Complete onboarding so GET /api/business/me is accessible
    await db
      .update(businesses)
      .set({ onboardingComplete: true })
      .where(eq(businesses.id, businessId));

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.name).toBe('Farhana Rahman');
    expect(meRes.body.user.nameConfirmedAt).toBe(savedUser.nameConfirmedAt?.toISOString());

    const bizMeRes = await request(app)
      .get('/api/business/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('x-business-id', businessId);
    expect(bizMeRes.status).toBe(200);
    expect(bizMeRes.body.data.userName).toBe('Farhana Rahman');
    expect(bizMeRes.body.data.needsNameConfirmation).toBe(false);
  });

  it('prompts unconfirmed OWNER, confirms via PATCH /api/auth/me/name without x-business-id, protects against IDOR, and never prompts STAFF (AC-6, AC-7)', async () => {
    const db = getTestDb();

    // Register owner and simulate legacy unconfirmed state
    const regOwner = await request(app).post('/api/auth/register').send({
      email: 'maya@shop.com',
      password: 'password123',
      name: 'maya',
      businessName: 'Maya Traders',
    });
    expect(regOwner.status).toBe(201);
    const ownerToken = regOwner.body.accessToken as string;
    const ownerBizId = regOwner.body.businessId as string;

    const regOther = await request(app).post('/api/auth/register').send({
      email: 'other@shop.com',
      password: 'password123',
      name: 'Other Owner',
      businessName: 'Other Shop',
    });
    expect(regOther.status).toBe(201);
    const [otherUser] = await db.select().from(users).where(eq(users.email, 'other@shop.com'));
    const [ownerUser] = await db.select().from(users).where(eq(users.email, 'maya@shop.com'));

    await db.update(users).set({ nameConfirmedAt: null }).where(eq(users.id, ownerUser.id));
    await db
      .update(businesses)
      .set({ onboardingComplete: true })
      .where(eq(businesses.id, ownerBizId));

    // Unconfirmed OWNER gets needsNameConfirmation: true
    const beforeConfirm = await request(app)
      .get('/api/business/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-business-id', ownerBizId);
    expect(beforeConfirm.status).toBe(200);
    expect(beforeConfirm.body.data.needsNameConfirmation).toBe(true);

    // Unauthenticated PATCH -> 401
    const unauth = await request(app).patch('/api/auth/me/name').send({ name: 'Hacker' });
    expect(unauth.status).toBe(401);

    // Valid PATCH without x-business-id and with forged userId -> updates only authenticated user
    const confirmRes = await request(app)
      .patch('/api/auth/me/name')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: '  ফারহানা রহমান  ', userId: otherUser.id });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.name).toBe('ফারহানা রহমান');
    expect(typeof confirmRes.body.nameConfirmedAt).toBe('string');

    const [updatedOwner] = await db.select().from(users).where(eq(users.id, ownerUser.id));
    const [untouchedOther] = await db.select().from(users).where(eq(users.id, otherUser.id));
    expect(updatedOwner.name).toBe('ফারহানা রহমান');
    expect(updatedOwner.nameConfirmedAt?.toISOString()).toBe(confirmRes.body.nameConfirmedAt);
    expect(updatedOwner.updatedAt.toISOString()).toBe(confirmRes.body.nameConfirmedAt);
    expect(untouchedOther.name).toBe('Other Owner');

    // Safe to retry with the same name -> 200
    const retryRes = await request(app)
      .patch('/api/auth/me/name')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'ফারহানা রহমান' });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.name).toBe('ফারহানা রহমান');

    // Now GET /api/business/me returns needsNameConfirmation: false
    const afterConfirm = await request(app)
      .get('/api/business/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-business-id', ownerBizId);
    expect(afterConfirm.status).toBe(200);
    expect(afterConfirm.body.data.userName).toBe('ফারহানা রহমান');
    expect(afterConfirm.body.data.needsNameConfirmation).toBe(false);

    // Inactive user returns 404 NOT_FOUND
    await db.update(users).set({ isActive: false }).where(eq(users.id, ownerUser.id));
    const inactiveRes = await request(app)
      .patch('/api/auth/me/name')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Still Me' });
    expect(inactiveRes.status).toBe(404);
    expect(inactiveRes.body).toEqual({ error: 'NOT_FOUND', message: 'User not found' });

    // Unconfirmed active STAFF always receives needsNameConfirmation: false
    const staffToken = 'staff-invite-token';
    await db.insert(invitations).values({
      businessId: ownerBizId,
      email: 'staff@shop.com',
      role: 'STAFF',
      tokenHash: hashInviteToken(staffToken),
      invitedByUserId: ownerUser.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    const staffAccept = await request(app)
      .post(`/api/invitations/${staffToken}/accept`)
      .send({ password: 'password123' });
    expect(staffAccept.status).toBe(200);

    const [staffRow] = await db.select().from(users).where(eq(users.email, 'staff@shop.com'));
    expect(staffRow.nameConfirmedAt).toBeNull();

    const staffBizMe = await request(app)
      .get('/api/business/me')
      .set('Authorization', `Bearer ${staffAccept.body.data.accessToken}`)
      .set('x-business-id', ownerBizId);
    expect(staffBizMe.status).toBe(200);
    expect(staffBizMe.body.data.role).toBe('STAFF');
    expect(staffBizMe.body.data.needsNameConfirmation).toBe(false);
  });

  it('prevents an invite acceptance from renaming an existing passworded account (AC-5)', async () => {
    const db = getTestDb();

    // Existing confirmed passworded user
    const regUser = await request(app).post('/api/auth/register').send({
      email: 'existing@shop.com',
      password: 'password123',
      name: 'Existing Person',
      businessName: 'First Shop',
    });
    expect(regUser.status).toBe(201);
    const existingToken = regUser.body.accessToken as string;
    const [existingBefore] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'existing@shop.com'));

    // Second business invites existing@shop.com
    const regOwner2 = await request(app).post('/api/auth/register').send({
      email: 'owner2@shop.com',
      password: 'password123',
      name: 'Second Owner',
      businessName: 'Second Shop',
    });
    const [owner2] = await db.select().from(users).where(eq(users.email, 'owner2@shop.com'));
    const biz2Id = regOwner2.body.businessId as string;

    const inviteToken = 'existing-user-invite-token';
    await db.insert(invitations).values({
      businessId: biz2Id,
      email: 'existing@shop.com',
      role: 'STAFF',
      tokenHash: hashInviteToken(inviteToken),
      invitedByUserId: owner2.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    // Unauthenticated attempt -> 401 SIGN_IN_REQUIRED
    const unauthAccept = await request(app)
      .post(`/api/invitations/${inviteToken}/accept`)
      .send({ name: 'Hijacked Name', password: 'newpassword123' });
    expect(unauthAccept.status).toBe(401);

    // Authenticated passworded account supplies a different name -> ignored, original name & timestamp kept
    const authAccept = await request(app)
      .post(`/api/invitations/${inviteToken}/accept`)
      .set('Authorization', `Bearer ${existingToken}`)
      .send({ name: 'Ignored Rename' });
    expect(authAccept.status).toBe(200);

    const [existingAfter] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'existing@shop.com'));
    expect(existingAfter.name).toBe('Existing Person');
    expect(existingAfter.nameConfirmedAt?.toISOString()).toBe(
      existingBefore.nameConfirmedAt?.toISOString(),
    );
  });
});
