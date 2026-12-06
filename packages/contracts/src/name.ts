import { z } from 'zod';

/**
 * Matches ASCII C0 controls, DEL, C1 controls, and Unicode line/paragraph
 * separators (spec 0013 AC-1).
 */
// eslint-disable-next-line no-control-regex -- intentionally rejects C0/C1 control characters and Unicode line breaks
const CONTROL_OR_LINE_BREAK_PATTERN = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;

export const NAME_MAX_LENGTH = 120;

/**
 * Shared validator for a person's display name (owner or staff). Trims outer
 * whitespace, requires 1 to 120 UTF-16 code units, allows Unicode scripts,
 * internal spaces, and punctuation, and rejects control characters and Unicode
 * line breaks in deterministic chain order.
 */
export const PersonNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(NAME_MAX_LENGTH, 'Name must be 120 characters or fewer')
  .refine(
    (value) => !CONTROL_OR_LINE_BREAK_PATTERN.test(value),
    'Name cannot include control characters or line breaks',
  );

/**
 * Shared validator for a business name on write paths. Enforces the same
 * whitespace, length, and control/line break rules as `PersonNameSchema`.
 */
export const BusinessNameSchema = z
  .string()
  .trim()
  .min(1, 'Business name is required')
  .max(NAME_MAX_LENGTH, 'Business name must be 120 characters or fewer')
  .refine(
    (value) => !CONTROL_OR_LINE_BREAK_PATTERN.test(value),
    'Business name cannot include control characters or line breaks',
  );
