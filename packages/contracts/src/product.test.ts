import { describe, expect, it } from 'vitest';
import {
  CategoryCreateSchema,
  DuplicateSkuErrorSchema,
  imageUrlSchema,
  LastActiveVariantErrorSchema,
  ProductAuditAction,
  ProductCreateSchema,
  ProductErrorCode,
  ProductListQuerySchema,
  ProductSchema,
  ProductUpdateSchema,
  ProductVersionSchema,
  VariantDtoSchema,
  VariantNotArchivedErrorSchema,
  VariantNotInMatrixErrorSchema,
  VariantStateRequestSchema,
} from './index.js';

const CATEGORY_ID = '11111111-1111-4111-8111-111111111111';

const baseProduct = {
  name: 'Tee',
  categoryId: CATEGORY_ID,
  price: 100,
};

describe('product contracts', () => {
  it('defaults the optional arrays and normalizes create text and sku', () => {
    const parsed = ProductCreateSchema.parse({
      ...baseProduct,
      name: '  Oxford Tee  ',
      description: '   ',
      sku: '  tee-1 ',
    });

    expect(parsed.name).toBe('Oxford Tee');
    expect(parsed.description).toBeUndefined();
    expect(parsed.sku).toBe('TEE-1');
    expect(parsed.images).toEqual([]);
    expect(parsed.options).toEqual([]);
    expect(parsed.variants).toEqual([]);
    expect(parsed.stockCount).toBe(0);
    expect(parsed.lowStockThreshold).toBe(5);
  });

  it('treats null optional create text as absent', () => {
    const parsed = ProductCreateSchema.parse({
      ...baseProduct,
      description: null,
      sku: null,
    });

    expect(parsed.description).toBeUndefined();
    expect(parsed.sku).toBeUndefined();
  });

  it('rejects invalid required and optional values', () => {
    expect(ProductCreateSchema.safeParse({ ...baseProduct, name: '   ' }).success).toBe(false);
    expect(ProductCreateSchema.safeParse({ ...baseProduct, price: -1 }).success).toBe(false);
    expect(ProductCreateSchema.safeParse({ ...baseProduct, price: 10.5 }).success).toBe(false);
    expect(
      ProductCreateSchema.safeParse({
        ...baseProduct,
        images: Array.from(
          { length: 6 },
          (_, index) => `https://media.example.com/products/biz-1/${index}.png`,
        ),
      }).success,
    ).toBe(false);
  });

  it('accepts HTTPS image URLs and local loopback HTTP URLs without embedded credentials', () => {
    expect(
      imageUrlSchema.safeParse('https://media.example.com/products/biz-1/tee.png').success,
    ).toBe(true);
    expect(
      imageUrlSchema.safeParse('https://pub-1234567890abcdef.r2.dev/products/biz-1/tee.png')
        .success,
    ).toBe(true);
    expect(
      imageUrlSchema.safeParse('http://localhost:9000/media/products/biz-1/tee.png').success,
    ).toBe(true);
    expect(
      imageUrlSchema.safeParse('http://127.0.0.1:9000/media/products/biz-1/tee.png').success,
    ).toBe(true);
    expect(imageUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(imageUrlSchema.safeParse('data:text/html,<script>alert(1)</script>').success).toBe(
      false,
    );
    expect(imageUrlSchema.safeParse('ftp://example.com/tee.png').success).toBe(false);
    expect(imageUrlSchema.safeParse('http://media.example.com/products/tee.png').success).toBe(
      false,
    );
    expect(
      imageUrlSchema.safeParse('https://user:pass@media.example.com/products/tee.png').success,
    ).toBe(false);
    expect(imageUrlSchema.safeParse('http://user:pass@localhost:9000/media/tee.png').success).toBe(
      false,
    );
    expect(imageUrlSchema.safeParse('').success).toBe(false);
    expect(imageUrlSchema.safeParse('https://').success).toBe(false);
  });

  // The contract only proves the URL is safe to render as an image source. It
  // accepts any HTTPS host on purpose, and the product service narrows the URL
  // to the configured media origin.
  it('does not restrict the image host, leaving the media origin check to the service', () => {
    expect(imageUrlSchema.safeParse('https://evil.example/products/tee.png').success).toBe(true);
    expect(
      imageUrlSchema.safeParse('https://evil.example/media.example.com/products/tee.png').success,
    ).toBe(true);
  });

  it('measures text limits after trimming', () => {
    const description = 'a'.repeat(1000);
    const parsed = ProductCreateSchema.parse({
      ...baseProduct,
      description: `${description}   `,
    });
    expect(parsed.description).toBe(description);

    expect(
      ProductCreateSchema.safeParse({ ...baseProduct, description: 'a'.repeat(1001) }).success,
    ).toBe(false);
  });

  it('distinguishes an omitted edit field from a cleared one', () => {
    const omitted = ProductUpdateSchema.parse({ version: 1 });
    expect(omitted.description).toBeUndefined();
    expect(omitted.sku).toBeUndefined();

    const cleared = ProductUpdateSchema.parse({
      version: 1,
      description: '   ',
      sku: null,
    });
    expect(cleared.description).toBeNull();
    expect(cleared.sku).toBeNull();

    const renamed = ProductUpdateSchema.parse({ version: 1, sku: ' ab-2 ' });
    expect(renamed.sku).toBe('AB-2');
  });

  it('keeps a null variant image as an explicit clear and an omitted one as preserve', () => {
    const baseVariant = { combination: { Size: 'One' }, sku: 'CLEAR-1', stockCount: 1 };

    const omitted = ProductUpdateSchema.parse({ version: 1, variants: [baseVariant] });
    expect(omitted.variants?.[0]?.imageUrl).toBeUndefined();

    const cleared = ProductUpdateSchema.parse({
      version: 1,
      variants: [
        {
          ...baseVariant,
          imageUrl: null,
        },
      ],
    });
    expect(cleared.variants?.[0]?.imageUrl).toBeNull();
  });

  it('requires a whole version of at least 1 for edits and transitions', () => {
    expect(ProductUpdateSchema.safeParse({ version: 0 }).success).toBe(false);
    expect(ProductUpdateSchema.safeParse({ version: 1.5 }).success).toBe(false);
    expect(ProductVersionSchema.safeParse({ version: 2 }).success).toBe(true);
    expect(ProductVersionSchema.safeParse({}).success).toBe(false);
  });

  it('parses list filters, booleans, and a numeric limit string', () => {
    const parsed = ProductListQuerySchema.parse({
      q: ' tee ',
      categoryId: CATEGORY_ID,
      stockStatus: 'lowStock',
      includeArchived: 'true',
      limit: '100',
    });
    expect(parsed).toMatchObject({
      q: ' tee ',
      categoryId: CATEGORY_ID,
      stockStatus: 'lowStock',
      includeArchived: true,
      limit: '100',
    });

    const defaults = ProductListQuerySchema.parse({});
    expect(defaults.includeArchived).toBe(false);

    expect(ProductListQuerySchema.safeParse({ limit: 'ten' }).success).toBe(false);
    expect(ProductListQuerySchema.safeParse({ stockStatus: 'many' }).success).toBe(false);
    expect(ProductListQuerySchema.safeParse({ categoryId: 'not-a-uuid' }).success).toBe(false);
  });

  // covers the response contract: timestamps stay ISO strings, so reject a
  // stored value that would not survive JSON date serialization
  it('rejects product timestamps that are not ISO 8601', () => {
    const product = {
      id: 'product-1',
      name: 'Tee',
      description: null,
      categoryId: CATEGORY_ID,
      categoryName: 'Shirts',
      sku: null,
      price: 100,
      cost: null,
      stockCount: 5,
      lowStockThreshold: 2,
      availableStock: 5,
      stockStatus: 'inStock',
      images: [],
      options: [],
      variants: [],
      setAsideVariants: [],
      isArchived: false,
      archivedAt: null,
      version: 1,
      createdAt: '2026-10-20T10:00:00.000Z',
      updatedAt: '2026-10-20T10:00:00.000Z',
    };

    expect(ProductSchema.safeParse(product).success).toBe(true);
    expect(ProductSchema.safeParse({ ...product, createdAt: '2026-10-20' }).success).toBe(false);
    expect(ProductSchema.safeParse({ ...product, updatedAt: 'not-a-date' }).success).toBe(false);
    expect(ProductSchema.safeParse({ ...product, archivedAt: '2026-10-20' }).success).toBe(false);
  });

  it('trims category names and treats a blank description as absent', () => {
    const parsed = CategoryCreateSchema.parse({ name: '  Clothing ', description: '  ' });
    expect(parsed.name).toBe('Clothing');
    expect(parsed.description).toBeUndefined();
  });

  // covers spec 0011 AC-1, AC-2, AC-3, AC-8: variant state request and variant response fields
  it('validates variant state request and variant archive fields on products', () => {
    expect(VariantStateRequestSchema.safeParse({ version: 1 }).success).toBe(true);
    expect(VariantStateRequestSchema.safeParse({ version: 0 }).success).toBe(false);
    expect(VariantStateRequestSchema.safeParse({}).success).toBe(false);
    expect(ProductErrorCode.VARIANT_ARCHIVED).toBe('VARIANT_ARCHIVED');
    expect(ProductErrorCode.VARIANT_NOT_ARCHIVED).toBe('VARIANT_NOT_ARCHIVED');
    expect(ProductErrorCode.VARIANT_NOT_IN_MATRIX).toBe('VARIANT_NOT_IN_MATRIX');
    expect(ProductErrorCode.LAST_ACTIVE_VARIANT).toBe('LAST_ACTIVE_VARIANT');

    const variant = {
      id: 'var-1',
      combination: { Color: 'Red' },
      sku: 'RED-1',
      price: null,
      cost: null,
      stockCount: 4,
      imageUrl: null,
      stockStatus: 'lowStock',
      archivedAt: '2026-11-30T00:00:00.000Z',
      hasOrders: true,
    };
    const product = {
      id: 'product-1',
      name: 'Tee',
      description: null,
      categoryId: CATEGORY_ID,
      categoryName: 'Shirts',
      sku: null,
      price: 100,
      cost: null,
      stockCount: 0,
      lowStockThreshold: 5,
      availableStock: 0,
      stockStatus: 'outOfStock',
      images: [],
      options: [{ name: 'Color', values: ['Red'] }],
      variants: [{ ...variant, archivedAt: null, hasOrders: false }],
      setAsideVariants: [variant],
      isArchived: false,
      archivedAt: null,
      version: 2,
      createdAt: '2026-10-20T10:00:00.000Z',
      updatedAt: '2026-10-20T10:00:00.000Z',
    };

    expect(ProductSchema.safeParse(product).success).toBe(true);
    expect(
      ProductSchema.safeParse({
        ...product,
        setAsideVariants: [{ ...variant, archivedAt: 'not-a-date' }],
      }).success,
    ).toBe(false);
  });

  // covers spec 0011 AC-2, AC-3: VariantStateRequestSchema rejects non-positive and non-integer versions
  it.each<[string, unknown]>([
    ['negative version', { version: -1 }],
    ['fractional version', { version: 1.5 }],
    ['string version', { version: '1' }],
    ['null version', { version: null }],
  ])('rejects %s in VariantStateRequestSchema', (_label, payload) => {
    expect(VariantStateRequestSchema.safeParse(payload).success).toBe(false);
  });

  // covers spec 0011 AC-5, AC-8: required variant archive fields and stripping archivedAt on PATCH input
  it('requires archivedAt, hasOrders, and setAsideVariants on DTOs and strips archivedAt on PATCH input', () => {
    const validVariant = {
      id: 'var-1',
      combination: { Color: 'Red' },
      sku: 'RED-1',
      price: null,
      cost: null,
      stockCount: 2,
      imageUrl: null,
      stockStatus: 'lowStock',
      archivedAt: null,
      hasOrders: false,
    };
    expect(VariantDtoSchema.safeParse(validVariant).success).toBe(true);
    expect(VariantDtoSchema.safeParse({ ...validVariant, hasOrders: undefined }).success).toBe(
      false,
    );
    expect(VariantDtoSchema.safeParse({ ...validVariant, hasOrders: 'true' }).success).toBe(false);
    expect(VariantDtoSchema.safeParse({ ...validVariant, archivedAt: undefined }).success).toBe(
      false,
    );

    const parsedPatch = ProductUpdateSchema.parse({
      version: 2,
      options: [{ name: 'Color', values: ['Red'] }],
      variants: [
        {
          combination: { Color: 'Red' },
          stockCount: 3,
          archivedAt: '2026-11-30T00:00:00.000Z',
        },
      ],
    });
    expect(parsedPatch.variants?.[0]).not.toHaveProperty('archivedAt');
  });

  // covers spec 0011 AC-2, AC-3, AC-6, AC-7, AC-16: variant error schemas and audit actions
  it('validates variant archiving error payloads and exposes audit action literals', () => {
    expect(ProductAuditAction.VARIANT_ARCHIVED).toBe('VARIANT_ARCHIVED');
    expect(ProductAuditAction.VARIANT_RESTORED).toBe('VARIANT_RESTORED');
    expect(ProductAuditAction.VARIANT_SET_ASIDE).toBe('VARIANT_SET_ASIDE');

    expect(
      DuplicateSkuErrorSchema.safeParse({
        error: ProductErrorCode.DUPLICATE_SKU,
        message: 'SKU already exists',
        existingProductId: 'prod-1',
        existingVariantId: 'var-1',
        archived: true,
      }).success,
    ).toBe(true);
    expect(
      DuplicateSkuErrorSchema.safeParse({
        error: ProductErrorCode.DUPLICATE_SKU,
        message: 'SKU already exists',
        existingProductId: 'prod-1',
        existingVariantId: null,
        archived: false,
      }).success,
    ).toBe(true);
    expect(
      DuplicateSkuErrorSchema.safeParse({
        error: ProductErrorCode.DUPLICATE_SKU,
        message: 'SKU already exists',
        existingProductId: 'prod-1',
        archived: true,
      }).success,
    ).toBe(false);

    expect(
      DuplicateSkuErrorSchema.safeParse({
        error: ProductErrorCode.DUPLICATE_SKU,
        message: 'SKU used more than once',
        existingProductId: 'prod-1',
        existingVariantId: null,
        archived: false,
        field: 'variants',
      }).success,
    ).toBe(true);
    expect(
      DuplicateSkuErrorSchema.safeParse({
        error: ProductErrorCode.DUPLICATE_SKU,
        message: 'SKU used more than once',
        existingProductId: 'prod-1',
        existingVariantId: null,
        archived: false,
        field: 'nope',
      }).success,
    ).toBe(false);

    expect(
      VariantNotArchivedErrorSchema.safeParse({
        error: ProductErrorCode.VARIANT_NOT_ARCHIVED,
        message: 'Variant is not archived',
      }).success,
    ).toBe(true);
    expect(
      VariantNotInMatrixErrorSchema.safeParse({
        error: ProductErrorCode.VARIANT_NOT_IN_MATRIX,
        message: 'Add Red back to Color first',
      }).success,
    ).toBe(true);
    expect(
      LastActiveVariantErrorSchema.safeParse({
        error: ProductErrorCode.LAST_ACTIVE_VARIANT,
        message: 'Cannot archive the last active variant',
      }).success,
    ).toBe(true);
  });
});
