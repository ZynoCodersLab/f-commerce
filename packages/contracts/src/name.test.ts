import { describe, expect, it } from 'vitest';

import {
  BusinessNameSchema,
  BusinessProfileSchema,
  BusinessProfileUpdateSchema,
  DraftSaveSchema,
  InviteAcceptSchema,
  PersonNameSchema,
  RegisterSchema,
  UpdateOwnNameSchema,
} from './index.js';

// Covers spec 0013 AC-1: shared person and business name rules across write contracts.

describe('PersonNameSchema and BusinessNameSchema', () => {
  it('trims outer ASCII and Unicode whitespace and preserves Unicode scripts, spaces, and punctuation', () => {
    expect(PersonNameSchema.parse('  Farhana Rahman  ')).toBe('Farhana Rahman');
    expect(PersonNameSchema.parse('\u00A0ফারহানা রহমান\u3000')).toBe('ফারহানা রহমান');
    expect(PersonNameSchema.parse("  O'Brien-Ali, Jr.  ")).toBe("O'Brien-Ali, Jr.");

    expect(BusinessNameSchema.parse('  Maya Traders & Co.  ')).toBe('Maya Traders & Co.');
    expect(BusinessNameSchema.parse('\uFEFFমায়া ট্রেডার্স\u00A0')).toBe('মায়া ট্রেডার্স');
  });

  it('allows exactly 120 UTF-16 code units after trimming and rejects 121', () => {
    const exact = 'a'.repeat(120);
    expect(PersonNameSchema.parse(`  ${exact}  `)).toBe(exact);
    expect(BusinessNameSchema.parse(`  ${exact}  `)).toBe(exact);

    const tooLong = 'a'.repeat(121);
    const personResult = PersonNameSchema.safeParse(tooLong);
    expect(personResult.success).toBe(false);
    if (!personResult.success) {
      expect(personResult.error.issues[0]?.message).toBe('Name must be 120 characters or fewer');
    }

    const businessResult = BusinessNameSchema.safeParse(tooLong);
    expect(businessResult.success).toBe(false);
    if (!businessResult.success) {
      expect(businessResult.error.issues[0]?.message).toBe(
        'Business name must be 120 characters or fewer',
      );
    }
  });

  it('rejects empty and whitespace-only values with required messages', () => {
    for (const blank of ['', '   ', '\t\n ', '\u00A0', '\u3000\uFEFF']) {
      const personResult = PersonNameSchema.safeParse(blank);
      expect(personResult.success).toBe(false);
      if (!personResult.success) {
        expect(personResult.error.issues[0]?.message).toBe('Name is required');
      }

      const businessResult = BusinessNameSchema.safeParse(blank);
      expect(businessResult.success).toBe(false);
      if (!businessResult.success) {
        expect(businessResult.error.issues[0]?.message).toBe('Business name is required');
      }
    }
  });

  it('rejects C0, DEL, C1 control characters and Unicode line or paragraph separators', () => {
    for (const bad of [
      'Maya\u0000Admin',
      'Maya\u0007Admin',
      'Maya\nAdmin',
      'Maya\rAdmin',
      'Maya\tAdmin',
      'Maya\u001FAdmin',
      'Maya\u007FAdmin',
      'Maya\u0085Admin',
      'Maya\u009FAdmin',
      'Maya\u2028Admin',
      'Maya\u2029Admin',
    ]) {
      const personResult = PersonNameSchema.safeParse(bad);
      expect(personResult.success).toBe(false);
      if (!personResult.success) {
        expect(personResult.error.issues[0]?.message).toBe(
          'Name cannot include control characters or line breaks',
        );
      }

      const businessResult = BusinessNameSchema.safeParse(bad);
      expect(businessResult.success).toBe(false);
      if (!businessResult.success) {
        expect(businessResult.error.issues[0]?.message).toBe(
          'Business name cannot include control characters or line breaks',
        );
      }
    }
  });

  it('checks max length before control characters in deterministic chain order', () => {
    const overLongWithNewline = `${'a'.repeat(100)}\n${'b'.repeat(25)}`;

    const personResult = PersonNameSchema.safeParse(overLongWithNewline);
    expect(personResult.success).toBe(false);
    if (!personResult.success) {
      expect(personResult.error.issues[0]?.message).toBe('Name must be 120 characters or fewer');
    }

    const businessResult = BusinessNameSchema.safeParse(overLongWithNewline);
    expect(businessResult.success).toBe(false);
    if (!businessResult.success) {
      expect(businessResult.error.issues[0]?.message).toBe(
        'Business name must be 120 characters or fewer',
      );
    }
  });
});

describe('write contracts wired to shared name schemas', () => {
  it('validates and trims RegisterSchema name and businessName', () => {
    const parsed = RegisterSchema.parse({
      email: '  Owner@Shop.com ',
      password: 'password123',
      name: '  Farhana Rahman  ',
      businessName: '  Maya Traders  ',
    });

    expect(parsed).toEqual({
      email: 'owner@shop.com',
      password: 'password123',
      name: 'Farhana Rahman',
      businessName: 'Maya Traders',
    });

    expect(
      RegisterSchema.safeParse({
        email: 'owner@shop.com',
        password: 'password123',
        name: '   ',
        businessName: 'Maya Traders',
      }).success,
    ).toBe(false);

    expect(
      RegisterSchema.safeParse({
        email: 'owner@shop.com',
        password: 'password123',
        name: 'Farhana',
        businessName: 'Maya\u2028Traders',
      }).success,
    ).toBe(false);
  });

  it('validates UpdateOwnNameSchema with PersonNameSchema', () => {
    expect(UpdateOwnNameSchema.parse({ name: '  Farhana  ' })).toEqual({ name: 'Farhana' });
    expect(UpdateOwnNameSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(UpdateOwnNameSchema.safeParse({ name: 'Farhana\nRahman' }).success).toBe(false);
  });

  it('validates optional InviteAcceptSchema.name with PersonNameSchema', () => {
    expect(InviteAcceptSchema.parse({})).toEqual({});
    expect(InviteAcceptSchema.parse({ name: '  Sam Staff  ' })).toEqual({ name: 'Sam Staff' });
    expect(InviteAcceptSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(InviteAcceptSchema.safeParse({ name: 'Sam\u2029Staff' }).success).toBe(false);
  });

  it('validates BusinessProfileSchema, BusinessProfileUpdateSchema, and DraftSaveSchema name with BusinessNameSchema', () => {
    const profile = BusinessProfileSchema.parse({
      name: '  Maya Traders  ',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      address: { street: '1 Main Rd', city: 'Dhaka', country: 'Bangladesh' },
    });
    expect(profile.name).toBe('Maya Traders');

    expect(
      BusinessProfileSchema.safeParse({
        name: '   ',
        currency: 'BDT',
        timezone: 'Asia/Dhaka',
        address: { street: '1 Main Rd', city: 'Dhaka', country: 'Bangladesh' },
      }).success,
    ).toBe(false);

    expect(BusinessProfileUpdateSchema.parse({ name: '  New Shop  ' }).name).toBe('New Shop');
    expect(BusinessProfileUpdateSchema.safeParse({ name: 'Shop\nLine' }).success).toBe(false);

    const draft = DraftSaveSchema.parse({ field: 'name', value: '  Draft Shop  ' });
    expect(draft).toEqual({ field: 'name', value: 'Draft Shop' });
    expect(DraftSaveSchema.safeParse({ field: 'name', value: '\u00A0' }).success).toBe(false);
    expect(DraftSaveSchema.safeParse({ field: 'name', value: 'a'.repeat(121) }).success).toBe(
      false,
    );
  });
});
