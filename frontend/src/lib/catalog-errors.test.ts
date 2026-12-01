import { describe, expect, it } from 'vitest';
import { CatalogApiError } from './catalog-client';
import { duplicateSkuFromError } from './catalog-errors';

describe('duplicateSkuFromError (spec 0011 AC-7)', () => {
  it('returns null for non-CatalogApiError, other error codes, or missing existingProductId', () => {
    expect(duplicateSkuFromError(new Error('boom'))).toBeNull();
    expect(
      duplicateSkuFromError(
        new CatalogApiError('Changed', 409, 'PRODUCT_CHANGED', [], { error: 'PRODUCT_CHANGED' }),
      ),
    ).toBeNull();
    expect(
      duplicateSkuFromError(
        new CatalogApiError('Duplicate', 409, 'DUPLICATE_SKU', [], { error: 'DUPLICATE_SKU' }),
      ),
    ).toBeNull();
  });

  it('returns existingVariantId as string or null and coerces archived to boolean', () => {
    const archivedVariantErr = new CatalogApiError('SKU taken', 409, 'DUPLICATE_SKU', [], {
      error: 'DUPLICATE_SKU',
      message: 'SKU taken',
      existingProductId: 'prod-1',
      existingVariantId: 'var-1',
      archived: true,
    });
    expect(duplicateSkuFromError(archivedVariantErr)).toEqual({
      message: 'SKU taken',
      existingProductId: 'prod-1',
      existingVariantId: 'var-1',
      archived: true,
      field: null,
    });

    const liveProductErr = new CatalogApiError('SKU taken', 409, 'DUPLICATE_SKU', [], {
      error: 'DUPLICATE_SKU',
      message: 'SKU taken',
      existingProductId: 'prod-2',
    });
    expect(duplicateSkuFromError(liveProductErr)).toEqual({
      message: 'SKU taken',
      existingProductId: 'prod-2',
      existingVariantId: null,
      archived: false,
      field: null,
    });

    // Same product clash: this product owns the SKU, so the notice points inside the form
    const sameProductErr = new CatalogApiError('SKU taken', 409, 'DUPLICATE_SKU', [], {
      error: 'DUPLICATE_SKU',
      message: 'SKU taken',
      existingProductId: 'prod-1',
      existingVariantId: null,
      archived: false,
      field: 'variants',
    });
    expect(duplicateSkuFromError(sameProductErr)).toEqual({
      message: 'SKU taken',
      existingProductId: 'prod-1',
      existingVariantId: null,
      archived: false,
      field: 'variants',
    });
  });
});
