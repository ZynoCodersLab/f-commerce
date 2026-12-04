import { describe, expect, it } from 'vitest';
import {
  hasPostgresCode,
  isForeignKeyViolation,
  isUniqueViolation,
  uniqueViolationConstraint,
} from './database-errors.js';

describe('database error helpers', () => {
  // covers: AC-16
  it('matches direct and Drizzle-wrapped PostgreSQL codes up to cause depth 5 (AC-16)', () => {
    const direct = Object.assign(new Error('timeout'), { code: '57014' });
    expect(hasPostgresCode(direct, '57014')).toBe(true);
    expect(hasPostgresCode(direct, '22023')).toBe(false);

    // Depth 5 (0..5 = 6 nodes visited) matches
    let nested: unknown = Object.assign(new Error('invalid zone'), { code: '22023' });
    for (let i = 0; i < 5; i += 1) {
      nested = new Error(`wrapper-${i}`, { cause: nested });
    }
    expect(hasPostgresCode(nested, '22023')).toBe(true);

    // Depth 6 exceeds the 6-level guard and stops safely
    const tooDeep = new Error('wrapper-too-deep', { cause: nested });
    expect(hasPostgresCode(tooDeep, '22023')).toBe(false);
  });

  // covers: AC-16
  it('returns false safely for null, undefined, primitives, and cyclic cause chains (AC-16)', () => {
    expect(hasPostgresCode(null, '57014')).toBe(false);
    expect(hasPostgresCode(undefined, '57014')).toBe(false);
    expect(hasPostgresCode('57014', '57014')).toBe(false);
    expect(hasPostgresCode(57014, '57014')).toBe(false);

    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    expect(hasPostgresCode(cyclic, '57014')).toBe(false);
  });

  it('detects unique and foreign key violations and extracts the constraint name', () => {
    const uniqueErr = new Error('DrizzleQueryError', {
      cause: Object.assign(new Error('duplicate key'), {
        code: '23505',
        constraint: 'users_email_lower_unq',
      }),
    });
    expect(isUniqueViolation(uniqueErr)).toBe(true);
    expect(uniqueViolationConstraint(uniqueErr)).toBe('users_email_lower_unq');
    expect(isForeignKeyViolation(uniqueErr)).toBe(false);

    const uniqueWithoutConstraint = Object.assign(new Error('duplicate'), {
      code: '23505',
      constraint: 42,
    });
    expect(uniqueViolationConstraint(uniqueWithoutConstraint)).toBeUndefined();

    const fkErr = new Error('DrizzleQueryError', {
      cause: Object.assign(new Error('fk violation'), { code: '23503' }),
    });
    expect(isForeignKeyViolation(fkErr)).toBe(true);
    expect(isUniqueViolation(fkErr)).toBe(false);
    expect(uniqueViolationConstraint(fkErr)).toBeUndefined();
  });
});
