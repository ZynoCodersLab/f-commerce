import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { DrizzleAuthRepository } from './auth.repository.js';
import { users } from '../schema.js';
import {
  getTestDb,
  getTestPool,
  resetDatabase,
  startPg,
  stopPg,
} from '../../../../test-support/pg-test-database.js';

// Covers spec 0013 AC-2, AC-3, AC-7: migration 0013 backfill SQL and auth repository name confirmation writes.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_0013_PATH = path.resolve(
  HERE,
  '..',
  '..',
  '..',
  '..',
  '..',
  'drizzle',
  'migrations',
  '0013_user_name_confirmed_at.sql',
);

async function readBackfillStatement(): Promise<string> {
  const sqlText = await fs.readFile(MIGRATION_0013_PATH, 'utf8');
  const statements = sqlText
    .split('--> statement-breakpoint')
    .map((part) => part.trim())
    .filter(Boolean);
  expect(statements.length).toBeGreaterThanOrEqual(2);
  return statements[1];
}

describe('DrizzleAuthRepository and migration 0013 backfill', () => {
  const repository = new DrizzleAuthRepository();

  beforeAll(async () => {
    await startPg();
  });

  afterAll(async () => {
    await stopPg();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('backfills name_confirmed_at only for valid non-prefix names and is idempotent (AC-2)', async () => {
    const db = getTestDb();
    const pool = getTestPool();
    const backfillSql = await readBackfillStatement();

    const createdAt = new Date('2026-10-01T08:00:00.000Z');
    const alreadyConfirmedAt = new Date('2026-11-15T12:30:00.000Z');

    const inserted = await db
      .insert(users)
      .values([
        {
          email: 'Maya@shop.com',
          name: 'maya',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'padded@shop.com',
          name: '  Padded  ',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'blank@shop.com',
          name: '\u00A0\t',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'toolong@shop.com',
          name: 'a'.repeat(121),
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'newline@shop.com',
          name: 'Maya\nAdmin',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'linesep@shop.com',
          name: 'Maya\u2028Admin',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'real@shop.com',
          name: 'Maya Rahman',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'bengali@shop.com',
          name: '\u00A0ফারহানা রহমান\u3000',
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'exact120@shop.com',
          name: `  ${'b'.repeat(120)}  `,
          nameConfirmedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
        {
          email: 'confirmed@shop.com',
          name: 'confirmed',
          nameConfirmedAt: alreadyConfirmedAt,
          createdAt,
          updatedAt: alreadyConfirmedAt,
        },
      ])
      .returning();

    const byEmail = new Map(inserted.map((row) => [row.email, row.id]));

    await pool.query(backfillSql);

    const afterFirst = await db.select().from(users);
    const mapFirst = new Map(afterFirst.map((row) => [row.id, row.nameConfirmedAt]));

    // Stay NULL: prefix match (case-insensitive & padded), Unicode whitespace only, >120 chars, control/line sep
    expect(mapFirst.get(byEmail.get('Maya@shop.com')!)).toBeNull();
    expect(mapFirst.get(byEmail.get('padded@shop.com')!)).toBeNull();
    expect(mapFirst.get(byEmail.get('blank@shop.com')!)).toBeNull();
    expect(mapFirst.get(byEmail.get('toolong@shop.com')!)).toBeNull();
    expect(mapFirst.get(byEmail.get('newline@shop.com')!)).toBeNull();
    expect(mapFirst.get(byEmail.get('linesep@shop.com')!)).toBeNull();

    // Backfilled to created_at: valid non-prefix Latin, Bengali, and exact 120-char after Unicode trim
    expect(mapFirst.get(byEmail.get('real@shop.com')!)?.toISOString()).toBe(
      createdAt.toISOString(),
    );
    expect(mapFirst.get(byEmail.get('bengali@shop.com')!)?.toISOString()).toBe(
      createdAt.toISOString(),
    );
    expect(mapFirst.get(byEmail.get('exact120@shop.com')!)?.toISOString()).toBe(
      createdAt.toISOString(),
    );

    // Already confirmed row keeps its existing timestamp even though name matches prefix
    expect(mapFirst.get(byEmail.get('confirmed@shop.com')!)?.toISOString()).toBe(
      alreadyConfirmedAt.toISOString(),
    );

    // Re-running the backfill is idempotent
    await pool.query(backfillSql);
    const afterSecond = await db.select().from(users);
    for (const row of afterSecond) {
      expect(row.nameConfirmedAt?.toISOString() ?? null).toBe(
        mapFirst.get(row.id)?.toISOString() ?? null,
      );
    }
  });

  it('persists nameConfirmedAt on createUser and updates name atomically for active users only (AC-3, AC-7)', async () => {
    const registeredAt = new Date('2026-12-04T09:00:00.000Z');
    const activeUser = await repository.createUser({
      email: 'owner@shop.com',
      name: 'Farhana Rahman',
      nameConfirmedAt: registeredAt,
      passwordHash: 'hash',
      isActive: true,
    });
    expect(activeUser.nameConfirmedAt?.toISOString()).toBe(registeredAt.toISOString());

    const fetched = await repository.findUserById(activeUser.id);
    expect(fetched?.nameConfirmedAt?.toISOString()).toBe(registeredAt.toISOString());

    const confirmedAt = new Date('2026-12-04T10:15:00.000Z');
    const updated = await repository.updateUserName(activeUser.id, 'Farhana Akter', confirmedAt);
    expect(updated).not.toBeNull();
    expect(updated?.name).toBe('Farhana Akter');
    expect(updated?.nameConfirmedAt?.toISOString()).toBe(confirmedAt.toISOString());
    expect(updated?.updatedAt.toISOString()).toBe(confirmedAt.toISOString());

    // Inactive user returns null and is not updated
    await getTestDb().update(users).set({ isActive: false }).where(eq(users.id, activeUser.id));
    const inactiveResult = await repository.updateUserName(
      activeUser.id,
      'Should Not Apply',
      new Date('2026-12-04T11:00:00.000Z'),
    );
    expect(inactiveResult).toBeNull();
    const stillUnchanged = await repository.findUserById(activeUser.id);
    expect(stillUnchanged?.name).toBe('Farhana Akter');

    // Missing user returns null
    const missingResult = await repository.updateUserName(
      '00000000-0000-4000-8000-000000000000',
      'Nobody',
      confirmedAt,
    );
    expect(missingResult).toBeNull();
  });
});
