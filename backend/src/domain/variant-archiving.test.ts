import { describe, expect, it } from 'vitest';
import {
  assertMatrixHasActiveVariant,
  assertNotLastActiveVariant,
  assertVariantCanBeRestored,
  assertVariantNotAlreadyArchived,
  buildSetAsideRestoreHint,
  countActiveVariants,
  formatVariantLabel,
  isActiveVariant,
  isSetAsideVariant,
  variantLifecycleState,
} from './variant-archiving.js';
import {
  LastActiveVariantError,
  ProductVariantArchivedError,
  VariantNotArchivedError,
  VariantNotInMatrixError,
} from './errors.js';

describe('variant archiving domain rules', () => {
  const archivedAt = new Date('2026-11-30T00:00:00.000Z');

  it('classifies active, archived, and set aside variants accurately', () => {
    expect(isActiveVariant({ archivedAt: null })).toBe(true);
    expect(isActiveVariant({ archivedAt })).toBe(false);
    expect(isSetAsideVariant({ archivedAt, position: null })).toBe(true);
    expect(isSetAsideVariant({ archivedAt, position: 0 })).toBe(false);
    expect(variantLifecycleState({ archivedAt: null, position: 0 })).toBe('active');
    expect(variantLifecycleState({ archivedAt, position: 0 })).toBe('archived');
    expect(variantLifecycleState({ archivedAt, position: null })).toBe('setAside');
    expect(countActiveVariants([{ archivedAt: null }, { archivedAt }, {}])).toBe(2);
  });

  it('enforces archive and restore guards', () => {
    expect(() => assertVariantNotAlreadyArchived({ archivedAt: null })).not.toThrow();
    expect(() => assertVariantNotAlreadyArchived({ archivedAt })).toThrow(
      ProductVariantArchivedError,
    );

    expect(() => assertNotLastActiveVariant(2)).not.toThrow();
    expect(() => assertNotLastActiveVariant(1)).toThrow(LastActiveVariantError);

    expect(() => assertMatrixHasActiveVariant(0, 0)).not.toThrow();
    expect(() => assertMatrixHasActiveVariant(2, 1)).not.toThrow();
    expect(() => assertMatrixHasActiveVariant(2, 0)).toThrow(LastActiveVariantError);

    expect(() =>
      assertVariantCanBeRestored({ archivedAt: null, position: 0, combination: { Color: 'Red' } }, [
        { name: 'Color', values: ['Red'] },
      ]),
    ).toThrow(VariantNotArchivedError);

    expect(() =>
      assertVariantCanBeRestored({ archivedAt, position: 0, combination: { Color: 'Red' } }, [
        { name: 'Color', values: ['Red'] },
      ]),
    ).not.toThrow();

    expect(() =>
      assertVariantCanBeRestored({ archivedAt, position: null, combination: { Color: 'Red' } }, [
        { name: 'Color', values: ['Blue'] },
      ]),
    ).toThrow(VariantNotInMatrixError);
  });

  it('builds AC-13 set aside hints with case-insensitive matching and precedence', () => {
    // Missing single value
    expect(
      buildSetAsideRestoreHint({ Color: 'Red', Size: 'XL' }, [
        { name: 'color', values: ['Blue'] },
        { name: 'Size', values: ['xl', 'M'] },
      ]),
    ).toBe('Add Red back to color first');

    // Multiple missing values and missing option name joined with "; "
    expect(
      buildSetAsideRestoreHint({ Color: 'Red', Size: 'XL' }, [{ name: 'Color', values: ['Blue'] }]),
    ).toBe('Add Red back to Color first; Add the Size option back first');

    // Empty options (switched to non-variant)
    expect(buildSetAsideRestoreHint({ Color: 'Red', Size: 'XL' }, [])).toBe(
      'Add the Color option back first; Add the Size option back first',
    );

    // Added option supersedes missing values and options
    expect(
      buildSetAsideRestoreHint({ Color: 'Red' }, [
        { name: 'Color', values: ['Blue'] },
        { name: 'Material', values: ['Cotton'] },
        { name: 'Fit', values: ['Slim'] },
      ]),
    ).toBe("This variant was set aside before Material was added, so it can't come back");
  });

  // covers spec 0011 AC-1, AC-2, AC-3, AC-6: guard boundaries and exact set-aside error messages
  it('enforces lifecycle guard boundaries and attaches the AC-13 hint to VariantNotInMatrixError', () => {
    expect(isSetAsideVariant({ archivedAt: null, position: null })).toBe(false);
    expect(() => assertNotLastActiveVariant(0)).toThrow(LastActiveVariantError);

    expect(() => assertMatrixHasActiveVariant(1, 0)).toThrow(
      'A variant product must keep at least one active variant. Archive the product instead',
    );
    expect(() => assertMatrixHasActiveVariant(0, 1)).not.toThrow();

    expect(() =>
      assertVariantCanBeRestored(
        { archivedAt, position: null, combination: { Color: 'Red', Size: 'XL' } },
        [
          { name: 'Color', values: ['Blue'] },
          { name: 'Size', values: ['XL'] },
        ],
      ),
    ).toThrow('Add Red back to Color first');
  });

  // covers spec 0011 AC-9, AC-13: formatVariantLabel follows option order and retains unmatched stored values
  it('formats variant labels in option order, matches case-insensitively, and retains unmatched stored values', () => {
    expect(
      formatVariantLabel([{ name: 'Size' }, { name: 'Color' }], { Color: 'Red', Size: 'XL' }),
    ).toBe('XL / Red');

    // Case-only option rename keeps full ordered label
    expect(
      formatVariantLabel([{ name: 'color' }, { name: 'SIZE' }], { Color: 'Red', Size: 'XL' }),
    ).toBe('Red / XL');

    // Partial option removal retains unmatched values so distinct rows never collapse to the same label
    expect(formatVariantLabel([{ name: 'Size' }], { Color: 'Red', Size: 'XL' })).toBe('XL / Red');
    expect(formatVariantLabel([{ name: 'Size' }], { Color: 'Blue', Size: 'XL' })).toBe('XL / Blue');

    // Deterministic fallback order regardless of stored key order
    expect(formatVariantLabel([], { Color: 'Red', Size: 'XL' })).toBe('Red / XL');
    expect(formatVariantLabel([], { Size: 'XL', Color: 'Red' })).toBe('Red / XL');
    expect(formatVariantLabel([{ name: 'Material' }], { Size: 'XL', Color: 'Red' })).toBe(
      'Red / XL',
    );
    expect(formatVariantLabel([{ name: 'Color' }], { Color: '', Size: 'XL' })).toBe('XL');
    expect(formatVariantLabel([], {})).toBeNull();
    expect(formatVariantLabel([], { Color: '' })).toBeNull();
  });

  // covers spec 0011 AC-13: case-insensitive option matching does not misclassify as gained option
  it('handles case-insensitive option matching and empty fallback in buildSetAsideRestoreHint', () => {
    expect(buildSetAsideRestoreHint({ color: 'Red' }, [{ name: 'COLOR', values: ['Blue'] }])).toBe(
      'Add Red back to COLOR first',
    );

    expect(buildSetAsideRestoreHint({}, [])).toBe('Add the missing option values back first');
    expect(buildSetAsideRestoreHint({ Color: 'Red' }, [{ name: 'Color', values: ['Red'] }])).toBe(
      'Add the missing option values back first',
    );
  });
});
