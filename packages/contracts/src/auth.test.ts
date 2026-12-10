import { describe, expect, it } from 'vitest';
import {
  InviteAcceptSchema,
  LoginSchema,
  NewPasswordSchema,
  OAuthLoginSchema,
  PASSWORD_RESET_TTL_MINUTES,
  PasswordResetConfirmSchema,
  PasswordResetErrorCode,
  PasswordResetRequestSchema,
  PasswordResetVerifyResponseSchema,
  PasswordResetVerifySchema,
  RegisterSchema,
} from './index.js';

// Covers AC-18: every path that accepts an email trims and lowercases it before
// the value reaches the database.

const PADDED = '  Test@Example.COM  ';
const VALID_RESET_TOKEN = 'A'.repeat(43);

describe('auth email normalization', () => {
  it('normalizes a registration email', () => {
    const parsed = RegisterSchema.parse({
      email: PADDED,
      password: 'long-enough',
      name: 'Test User',
      businessName: 'Test Biz',
    });

    expect(parsed.email).toBe('test@example.com');
  });

  it('normalizes a login email', () => {
    expect(LoginSchema.parse({ email: PADDED, password: 'pass' }).email).toBe('test@example.com');
  });

  it('normalizes an oauth email', () => {
    const parsed = OAuthLoginSchema.parse({
      email: PADDED,
      name: 'Test User',
      providerId: 'provider-1',
    });

    expect(parsed.email).toBe('test@example.com');
  });

  it('normalizes a password reset request email', () => {
    expect(PasswordResetRequestSchema.parse({ email: PADDED }).email).toBe('test@example.com');
  });

  it('still rejects an invalid address after trimming', () => {
    expect(LoginSchema.safeParse({ email: '  not-an-email  ', password: 'pass' }).success).toBe(
      false,
    );
  });
});

describe('NewPasswordSchema and password reset contracts', () => {
  it('exports the 60 minute password reset TTL', () => {
    expect(PASSWORD_RESET_TTL_MINUTES).toBe(60);
  });

  it('accepts 8 and 128 character passwords and rejects 7 and 129 across all three schemas', () => {
    const tooShort = 'a'.repeat(7);
    const minOk = 'a'.repeat(8);
    const maxOk = 'a'.repeat(128);
    const tooLong = 'a'.repeat(129);

    expect(NewPasswordSchema.safeParse(tooShort).success).toBe(false);
    expect(NewPasswordSchema.safeParse(minOk).success).toBe(true);
    expect(NewPasswordSchema.safeParse(maxOk).success).toBe(true);
    expect(NewPasswordSchema.safeParse(tooLong).success).toBe(false);

    for (const password of [tooShort, tooLong]) {
      expect(
        RegisterSchema.safeParse({
          email: 'owner@example.com',
          password,
          name: 'Owner',
          businessName: 'Shop',
        }).success,
      ).toBe(false);
      expect(InviteAcceptSchema.safeParse({ password }).success).toBe(false);
      expect(
        PasswordResetConfirmSchema.safeParse({ token: VALID_RESET_TOKEN, password }).success,
      ).toBe(false);
    }

    for (const password of [minOk, maxOk]) {
      expect(
        RegisterSchema.safeParse({
          email: 'owner@example.com',
          password,
          name: 'Owner',
          businessName: 'Shop',
        }).success,
      ).toBe(true);
      expect(InviteAcceptSchema.safeParse({ password }).success).toBe(true);
      expect(
        PasswordResetConfirmSchema.safeParse({ token: VALID_RESET_TOKEN, password }).success,
      ).toBe(true);
    }

    expect(InviteAcceptSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a 43 char base64url reset token and rejects malformed ones', () => {
    expect(
      PasswordResetVerifySchema.safeParse({
        token: 'abcDEF0123456789-_abcDEF0123456789-_abcDEF0',
      }).success,
    ).toBe(true);
    expect(PasswordResetVerifySchema.safeParse({ token: 'A'.repeat(42) }).success).toBe(false);
    expect(PasswordResetVerifySchema.safeParse({ token: 'A'.repeat(44) }).success).toBe(false);
    expect(PasswordResetVerifySchema.safeParse({ token: `${'A'.repeat(42)}=` }).success).toBe(
      false,
    );
    expect(PasswordResetVerifySchema.safeParse({ token: `${'A'.repeat(42)}+` }).success).toBe(
      false,
    );
  });

  // Covers AC-2: invalid request emails fail schema validation.
  it('rejects empty, whitespace only, and malformed emails in PasswordResetRequestSchema', () => {
    expect(PasswordResetRequestSchema.safeParse({ email: '' }).success).toBe(false);
    expect(PasswordResetRequestSchema.safeParse({ email: '   ' }).success).toBe(false);
    expect(PasswordResetRequestSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });

  // Covers AC-5, AC-7: tokens outside strict 43 char base64url are rejected.
  it('rejects slash characters and padded whitespace on reset tokens', () => {
    expect(PasswordResetVerifySchema.safeParse({ token: `${'A'.repeat(42)}/` }).success).toBe(
      false,
    );
    expect(PasswordResetVerifySchema.safeParse({ token: ` ${'A'.repeat(43)} ` }).success).toBe(
      false,
    );
  });

  // Covers AC-7: verify response requires email and strict ISO datetime expiresAt.
  it('validates PasswordResetVerifyResponseSchema with ISO datetime expiresAt', () => {
    expect(
      PasswordResetVerifyResponseSchema.safeParse({
        email: 'owner@example.com',
        expiresAt: '2026-12-07T09:05:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      PasswordResetVerifyResponseSchema.safeParse({
        email: 'owner@example.com',
        expiresAt: 'not-a-date',
      }).success,
    ).toBe(false);
    expect(
      PasswordResetVerifyResponseSchema.safeParse({
        expiresAt: '2026-12-07T09:05:00.000Z',
      }).success,
    ).toBe(false);
  });

  // Covers AC-18: passwords keep leading and trailing spaces intact.
  it('preserves leading and trailing spaces on passwords without trimming', () => {
    const parsed = PasswordResetConfirmSchema.parse({
      token: VALID_RESET_TOKEN,
      password: '   abcde',
    });
    expect(parsed.password).toBe('   abcde');
    expect(
      RegisterSchema.parse({
        email: 'owner@example.com',
        password: 'abcde   ',
        name: 'Owner',
        businessName: 'Shop',
      }).password,
    ).toBe('abcde   ');
  });

  // Covers AC-15: pins shared password reset error codes.
  it('exports all four password reset error codes', () => {
    expect(PasswordResetErrorCode).toEqual({
      VALIDATION_ERROR: 'VALIDATION_ERROR',
      RESET_LINK_INVALID: 'RESET_LINK_INVALID',
      RATE_LIMITED: 'RATE_LIMITED',
      PASSWORD_RESET_UNAVAILABLE: 'PASSWORD_RESET_UNAVAILABLE',
    });
  });
});
