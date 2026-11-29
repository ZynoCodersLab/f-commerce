import { describe, expect, it } from 'vitest';
import {
  assertMatrixHasActiveVariant,
  assertNotLastActiveVariant,
  assertVariantCanBeRestored,
  assertVariantNotAlreadyArchived,
  buildSetAsideRestoreHint,
  countActiveVariants,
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
});
