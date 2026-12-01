import { afterEach, describe, expect, it, vi } from 'vitest';

const { apiFetchMock } = vi.hoisted(() => ({
  apiFetchMock: vi.fn(),
}));

vi.mock('./auth-client', () => ({
  apiFetch: apiFetchMock,
}));

import { CatalogApiError, archiveVariant, createProduct, restoreVariant } from './catalog-client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  apiFetchMock.mockReset();
});

describe('catalog-client variant archiving and duplicate SKU parsing (spec 0011)', () => {
  // covers spec 0011 AC-2, AC-3: archiveVariant and restoreVariant request shape
  it('calls POST archive and restore variant endpoints with version body', async () => {
    const product = { id: 'prod-1', version: 2, variants: [], setAsideVariants: [] };
    apiFetchMock
      .mockResolvedValueOnce(jsonResponse({ success: true, data: product }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { ...product, version: 3 } }));

    const archived = await archiveVariant('prod-1', 'var-1', 1);
    const restored = await restoreVariant('prod-1', 'var-1', 2);

    expect(archived.version).toBe(2);
    expect(restored.version).toBe(3);
    expect(apiFetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/products/prod-1/variants/var-1/archive',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 1 }),
      }),
    );
    expect(apiFetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/products/prod-1/variants/var-1/restore',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 2 }),
      }),
    );
  });

  // covers spec 0011 AC-7: parseResponse preserves existingVariantId (string or null) and archived boolean
  it('parses existingVariantId and archived flag on 409 DUPLICATE_SKU errors', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: 'DUPLICATE_SKU',
            message: 'SKU already belongs to an archived variant',
            existingProductId: 'prod-1',
            existingVariantId: 'var-9',
            archived: true,
          },
          409,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: 'DUPLICATE_SKU',
            message: 'SKU belongs to an archived product',
            existingProductId: 'prod-2',
            existingVariantId: 123,
            archived: true,
          },
          409,
        ),
      );

    await expect(
      createProduct({
        name: 'Shirt',
        description: undefined,
        categoryId: 'cat-1',
        sku: undefined,
        price: 500,
        stockCount: 5,
        lowStockThreshold: 5,
        images: [],
        options: [],
        variants: [],
      }),
    ).rejects.toMatchObject({
      name: 'CatalogApiError',
      status: 409,
      code: 'DUPLICATE_SKU',
      body: {
        existingProductId: 'prod-1',
        existingVariantId: 'var-9',
        archived: true,
      },
    });

    try {
      await createProduct({
        name: 'Shirt 2',
        description: undefined,
        categoryId: 'cat-1',
        sku: undefined,
        price: 500,
        stockCount: 5,
        lowStockThreshold: 5,
        images: [],
        options: [],
        variants: [],
      });
      expect.unreachable('Expected CatalogApiError');
    } catch (error) {
      expect(error).toBeInstanceOf(CatalogApiError);
      const apiErr = error as CatalogApiError;
      expect(apiErr.body.existingVariantId).toBeNull();
      expect(apiErr.body.archived).toBe(true);
    }
  });

  // covers spec 0011 AC-7: parseResponse preserves same-product payload clash field ('sku' | 'variants') and ignores unknown values
  it('parses field on same-product 409 DUPLICATE_SKU errors and drops unknown field values', async () => {
    apiFetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: 'DUPLICATE_SKU',
            message: 'SKU "DUP" is used more than once. Each variant needs a unique SKU',
            existingProductId: 'prod-1',
            existingVariantId: null,
            archived: false,
            field: 'variants',
          },
          409,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: 'DUPLICATE_SKU',
            message:
              'SKU "BASE" is used by both the product and a variant. Each SKU must be unique',
            existingProductId: '',
            existingVariantId: null,
            archived: false,
            field: 'sku',
          },
          409,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: 'DUPLICATE_SKU',
            message: 'SKU taken',
            existingProductId: 'prod-2',
            existingVariantId: null,
            archived: false,
            field: 'unknown',
          },
          409,
        ),
      );

    const payload = {
      name: 'Shirt',
      description: undefined,
      categoryId: 'cat-1',
      sku: undefined,
      price: 500,
      stockCount: 5,
      lowStockThreshold: 5,
      images: [],
      options: [],
      variants: [],
    };

    const err1 = (await createProduct(payload).catch((e: unknown) => e)) as CatalogApiError;
    expect(err1.body.field).toBe('variants');

    const err2 = (await createProduct(payload).catch((e: unknown) => e)) as CatalogApiError;
    expect(err2.body.field).toBe('sku');

    const err3 = (await createProduct(payload).catch((e: unknown) => e)) as CatalogApiError;
    expect(err3.body.field).toBeUndefined();
  });
});
