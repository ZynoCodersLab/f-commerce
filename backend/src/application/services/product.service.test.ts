import { describe, expect, it, vi } from 'vitest';
import type { Product, ProductVariant } from '../../domain/entities/product.entity.js';
import {
  DuplicateSkuError,
  LastActiveVariantError,
  ProductArchivedError,
  ProductChangedError,
  ProductNotFoundError,
  ProductVariantArchivedError,
  ValidationError,
  VariantNotArchivedError,
  VariantNotInMatrixError,
} from '../../domain/errors.js';
import type { ICategoryRepository } from '../../domain/repositories/category.repository.js';
import type {
  IProductRepository,
  ProductImageWriteResult,
  VariantTransitionResult,
} from '../../domain/repositories/product.repository.js';
import type { ProductImageStorage } from '../ports/product-image-storage.js';
import { ProductService } from './product.service.js';

const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const PRODUCT_ID = '44444444-4444-4444-8444-444444444444';
const VAR_RED_S = '55555555-5555-4555-8555-555555555551';
const VAR_RED_XL = '55555555-5555-4555-8555-555555555552';
const VAR_BLUE_XL = '55555555-5555-4555-8555-555555555553';

const actor = { businessId: BUSINESS_ID, userId: USER_ID };
const productOptions = [
  { name: 'Color', values: ['Red'] },
  { name: 'Size', values: ['S', 'XL'] },
];
const archivedDate = new Date('2026-11-30T10:00:00.000Z');
const createdAt = new Date('2026-11-01T00:00:00.000Z');
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function makeVariant(overrides: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id: VAR_RED_S,
    combination: { Color: 'Red', Size: 'S' },
    sku: 'TEE-RS',
    price: undefined,
    cost: undefined,
    stockCount: 4,
    imageUrl: undefined,
    position: 0,
    archivedAt: null,
    hasOrders: false,
    ...overrides,
  };
}

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: PRODUCT_ID,
    businessId: BUSINESS_ID,
    name: 'Cotton Tee',
    description: undefined,
    categoryId: CATEGORY_ID,
    sku: 'TEE-BASE',
    price: 1000,
    cost: 500,
    stockCount: 0,
    lowStockThreshold: 5,
    images: [],
    options: [
      { name: 'Color', values: ['Red'] },
      { name: 'Size', values: ['S', 'XL'] },
    ],
    variants: [
      makeVariant({
        id: VAR_RED_S,
        combination: { Color: 'Red', Size: 'S' },
        sku: 'TEE-RS',
        stockCount: 3,
        position: 0,
      }),
      makeVariant({
        id: VAR_RED_XL,
        combination: { Color: 'Red', Size: 'XL' },
        sku: 'TEE-RXL',
        stockCount: 12,
        position: 1,
        archivedAt: archivedDate,
        hasOrders: true,
      }),
    ],
    setAsideVariants: [],
    isArchived: false,
    archivedAt: undefined,
    version: 3,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

function createMocks(product: Product = makeProduct()) {
  const repository = {
    findById: vi.fn().mockResolvedValue({ product, categoryName: 'Shirts' }),
    insert: vi.fn(),
    update: vi.fn().mockResolvedValue({ ...product, version: product.version + 1 }),
    search: vi.fn(),
    findSkuOwners: vi.fn().mockResolvedValue(new Map()),
    checkSkuAvailability: vi.fn().mockResolvedValue(new Map()),
    countOrderItems: vi.fn().mockResolvedValue(0),
    appendImages: vi.fn(),
    removeImageAt: vi.fn(),
    setVariantImage: vi
      .fn()
      .mockResolvedValue({ status: 'ok', product } satisfies ProductImageWriteResult),
    archiveWithAudit: vi.fn(),
    restoreWithAudit: vi.fn(),
    deleteWithAudit: vi.fn(),
    variantExists: vi.fn().mockResolvedValue(true),
    archiveVariantWithAudit: vi.fn(),
    restoreVariantWithAudit: vi.fn(),
  } as unknown as IProductRepository;

  const categoryRepository = {
    findById: vi.fn().mockResolvedValue({ id: CATEGORY_ID, name: 'Shirts' }),
  } as unknown as ICategoryRepository;

  const imageStorage = {
    uploadProductImage: vi.fn().mockResolvedValue({
      url: 'https://media.example.com/products/biz-1/variants/var.png',
      publicId: 'products/biz-1/variants/var.png',
    }),
    deleteProductImage: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProductImageStorage;

  const service = new ProductService(repository, categoryRepository, imageStorage);
  return { service, repository, categoryRepository, imageStorage };
}

describe('ProductService variant archiving rules (spec 0011)', () => {
  // covers spec 0011 AC-2, AC-3: ensureVariantExists rejects unknown product/variant before body parsing
  it('throws ProductNotFoundError from ensureVariantExists when variant does not exist', async () => {
    const { service, repository } = createMocks();
    vi.mocked(repository.variantExists).mockResolvedValueOnce(false);

    await expect(service.ensureVariantExists(PRODUCT_ID, VAR_RED_S)).rejects.toThrow(
      ProductNotFoundError,
    );
  });

  // covers spec 0011 AC-2, AC-3, AC-13: maps every VariantTransitionResult status to its domain error or DTO
  it('maps all archiveVariant and restoreVariant transition outcomes accurately', async () => {
    const product = makeProduct();
    const { service, repository } = createMocks(product);

    vi.mocked(repository.archiveVariantWithAudit).mockResolvedValueOnce({
      status: 'ok',
      product,
      categoryName: 'Shirts',
    });
    const okDto = await service.archiveVariant(PRODUCT_ID, VAR_RED_S, 3, actor);
    expect(okDto.id).toBe(PRODUCT_ID);
    expect(okDto.availableStock).toBe(3);

    const archiveErrors: [VariantTransitionResult, new (...args: never[]) => Error][] = [
      [{ status: 'notFound' }, ProductNotFoundError],
      [{ status: 'productArchived' }, ProductArchivedError],
      [{ status: 'variantArchived' }, ProductVariantArchivedError],
      [{ status: 'changed' }, ProductChangedError],
      [{ status: 'lastActive' }, LastActiveVariantError],
    ];
    for (const [result, ErrorCtor] of archiveErrors) {
      vi.mocked(repository.archiveVariantWithAudit).mockResolvedValueOnce(result);
      await expect(service.archiveVariant(PRODUCT_ID, VAR_RED_S, 3, actor)).rejects.toThrow(
        ErrorCtor,
      );
    }

    vi.mocked(repository.restoreVariantWithAudit).mockResolvedValueOnce({
      status: 'variantNotArchived',
    });
    await expect(service.restoreVariant(PRODUCT_ID, VAR_RED_S, 3, actor)).rejects.toThrow(
      VariantNotArchivedError,
    );

    vi.mocked(repository.restoreVariantWithAudit).mockResolvedValueOnce({
      status: 'variantNotInMatrix',
      variant: makeVariant({
        id: VAR_BLUE_XL,
        combination: { Color: 'Blue', Size: 'XL' },
        position: null,
        archivedAt: archivedDate,
      }),
      options: product.options,
    });
    await expect(service.restoreVariant(PRODUCT_ID, VAR_BLUE_XL, 3, actor)).rejects.toThrow(
      new VariantNotInMatrixError('Add Blue back to Color first'),
    );
  });

  // covers spec 0011 AC-4, AC-8: DTO mapping excludes archived/set-aside stock and falls back for non-variant products
  it('maps active-only stock totals, per-variant statuses, archivedAt, hasOrders, and non-variant fallback', async () => {
    const setAside = makeVariant({
      id: VAR_BLUE_XL,
      combination: { Color: 'Blue', Size: 'XL' },
      sku: 'TEE-BXL',
      stockCount: 20,
      position: null,
      archivedAt: archivedDate,
      hasOrders: true,
    });
    const variantProduct = makeProduct({ setAsideVariants: [setAside] });
    const { service } = createMocks(variantProduct);

    const dto = await service.get(PRODUCT_ID);
    expect(dto.availableStock).toBe(3);
    expect(dto.stockStatus).toBe('lowStock');
    expect(dto.variants[1].stockStatus).toBe('inStock');
    expect(dto.variants[1].archivedAt).toBe(archivedDate.toISOString());
    expect(dto.variants[1].hasOrders).toBe(true);
    expect(dto.setAsideVariants).toHaveLength(1);
    expect(dto.setAsideVariants[0].stockStatus).toBe('inStock');
    expect(dto.setAsideVariants[0].archivedAt).toBe(archivedDate.toISOString());

    const nonVariantWithSetAside = makeProduct({
      options: [],
      variants: [],
      stockCount: 9,
      lowStockThreshold: 5,
      setAsideVariants: [setAside],
    });
    const { service: nonVarService } = createMocks(nonVariantWithSetAside);
    const nonVarDto = await nonVarService.get(PRODUCT_ID);
    expect(nonVarDto.availableStock).toBe(9);
    expect(nonVarDto.stockStatus).toBe('inStock');
    expect(nonVarDto.setAsideVariants).toHaveLength(1);
  });

  // covers spec 0011 AC-7: same-product effective SKU reservation for dropped ordered rows and returning set-aside rows
  it('rejects assigning a dropped ordered variant SKU to the product or a returning set-aside SKU to a new row', async () => {
    const orderedDropped = makeVariant({
      id: VAR_RED_XL,
      combination: { Color: 'Red', Size: 'XL' },
      sku: 'TEE-RXL',
      stockCount: 5,
      position: 1,
      archivedAt: null,
      hasOrders: true,
    });
    const existingSetAside = makeVariant({
      id: VAR_BLUE_XL,
      combination: { Color: 'Blue', Size: 'XL' },
      sku: 'TEE-BXL',
      stockCount: 8,
      position: null,
      archivedAt: archivedDate,
      hasOrders: true,
    });
    const product = makeProduct({
      variants: [
        makeVariant({
          id: VAR_RED_S,
          combination: { Color: 'Red', Size: 'S' },
          sku: 'TEE-RS',
          position: 0,
        }),
        orderedDropped,
      ],
      setAsideVariants: [existingSetAside],
    });
    const { service } = createMocks(product);

    // Dropping active ordered Red / XL while assigning its SKU to product.sku -> archived: false (AC-7)
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: 'TEE-RXL',
          options: [
            { name: 'Color', values: ['Red'] },
            { name: 'Size', values: ['S'] },
          ],
          variants: [{ combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-RS', stockCount: 3 }],
        },
        actor,
      ),
    ).rejects.toMatchObject({
      existingProductId: PRODUCT_ID,
      existingVariantId: VAR_RED_XL,
      archived: false,
    });

    // Dropping an already-archived ordered variant while assigning its SKU to product.sku -> archived: true (AC-7)
    const archivedOrderedProduct = makeProduct({
      variants: [
        makeVariant({
          id: VAR_RED_S,
          combination: { Color: 'Red', Size: 'S' },
          sku: 'TEE-RS',
          position: 0,
        }),
        makeVariant({
          id: VAR_RED_XL,
          combination: { Color: 'Red', Size: 'XL' },
          sku: 'TEE-RXL',
          stockCount: 5,
          position: 1,
          archivedAt: archivedDate,
          hasOrders: true,
        }),
      ],
      setAsideVariants: [],
    });
    const { service: archivedService } = createMocks(archivedOrderedProduct);
    await expect(
      archivedService.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: 'TEE-RXL',
          options: [
            { name: 'Color', values: ['Red'] },
            { name: 'Size', values: ['S'] },
          ],
          variants: [{ combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-RS', stockCount: 3 }],
        },
        actor,
      ),
    ).rejects.toMatchObject({
      existingProductId: PRODUCT_ID,
      existingVariantId: VAR_RED_XL,
      archived: true,
    });

    // Bringing back Blue / XL while assigning its stored SKU to a newly added Blue / S row
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          options: [
            { name: 'Color', values: ['Red', 'Blue'] },
            { name: 'Size', values: ['S', 'XL'] },
          ],
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-RS', stockCount: 3 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RXL', stockCount: 5 },
            { combination: { Color: 'Blue', Size: 'S' }, sku: 'TEE-BXL', stockCount: 2 },
            { combination: { Color: 'Blue', Size: 'XL' }, sku: 'IGNORED', stockCount: 0 },
          ],
        },
        actor,
      ),
    ).rejects.toMatchObject({
      existingProductId: PRODUCT_ID,
      existingVariantId: VAR_BLUE_XL,
      archived: true,
    });
  });

  // covers spec 0011 AC-5, AC-6, AC-7: PATCH leaving only archived + returning set-aside rows fails AC-6, no-op skips write, 23505 maps to DuplicateSkuError
  it('enforces AC-6 for archived plus returning rows, skips no-op matrix PATCH, and maps unique index violations', async () => {
    const returningSetAside = makeVariant({
      id: VAR_BLUE_XL,
      combination: { Color: 'Blue', Size: 'XL' },
      sku: 'TEE-BXL',
      position: null,
      archivedAt: archivedDate,
      hasOrders: true,
    });
    const product = makeProduct({
      setAsideVariants: [returningSetAside],
    });
    const { service, repository } = createMocks(product);

    // Dropping active Red / S so matrix has only archived Red / XL + returning archived Blue / XL -> AC-6
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          options: [
            { name: 'Color', values: ['Red', 'Blue'] },
            { name: 'Size', values: ['XL'] },
          ],
          variants: [
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RXL', stockCount: 12 },
            { combination: { Color: 'Blue', Size: 'XL' }, sku: '', stockCount: 0 },
          ],
        },
        actor,
      ),
    ).rejects.toThrow(LastActiveVariantError);

    // Unchanged matrix including archived matrix row is a no-op (does not write or bump version)
    const unchanged = await service.update(
      PRODUCT_ID,
      {
        version: 3,
        description: undefined,
        sku: undefined,
        options: product.options,
        variants: [
          { combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-RS', stockCount: 3 },
          { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RXL', stockCount: 12 },
        ],
      },
      actor,
    );
    expect(unchanged.version).toBe(3);
    expect(repository.update).not.toHaveBeenCalled();

    // Unique index race (23505) on update falls back to DuplicateSkuError with archived variant owner
    vi.mocked(repository.update).mockRejectedValueOnce({ code: '23505' });
    vi.mocked(repository.findSkuOwners).mockResolvedValueOnce(
      new Map([['TAKEN-SKU', { productId: 'other-prod', variantId: 'other-var', archived: true }]]),
    );
    await expect(
      service.update(PRODUCT_ID, { version: 3, description: undefined, sku: 'TAKEN-SKU' }, actor),
    ).rejects.toEqual(new DuplicateSkuError('other-prod', 'other-var', true));
  });

  // covers spec 0011 AC-7: a SKU repeated inside the payload returns DUPLICATE_SKU owned by this product
  it('returns DUPLICATE_SKU for payload-internal SKU clashes instead of a 400 validation error', async () => {
    const { service, repository } = createMocks();

    // Two incoming rows share a SKU (Red / S already holds TEE-RS in the stored product)
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-RS', stockCount: 3 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RS', stockCount: 12 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(
      new DuplicateSkuError(
        PRODUCT_ID,
        null,
        false,
        'SKU "TEE-RS" is used more than once. Each variant needs a unique SKU',
        'variants',
      ),
    );

    // A row reuses the product level SKU
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: 'TEE-BASE',
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-BASE', stockCount: 3 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RXL', stockCount: 12 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(
      new DuplicateSkuError(
        PRODUCT_ID,
        null,
        false,
        'SKU "TEE-BASE" is used by both the product and a variant. Each SKU must be unique',
        'sku',
      ),
    );
    expect(repository.update).not.toHaveBeenCalled();
  });

  // covers spec 0011 AC-7: two new rows sharing a SKU on create, product+variant clash on create, and two rows sharing the product's own SKU on update
  it('returns DUPLICATE_SKU for two new rows sharing a SKU on create and two rows sharing the product SKU on update', async () => {
    const { service, repository } = createMocks();

    // Two brand-new rows sharing each other's SKU on create -> existingProductId '' and field 'variants'
    await expect(
      service.create(
        {
          name: 'New Tee',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: 'NEW-BASE',
          price: 900,
          stockCount: 0,
          lowStockThreshold: 5,
          images: [],
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'NEW-DUP', stockCount: 2 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'NEW-DUP', stockCount: 4 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(
      new DuplicateSkuError(
        '',
        null,
        false,
        'SKU "NEW-DUP" is used more than once. Each variant needs a unique SKU',
        'variants',
      ),
    );

    // One new row reusing the product SKU on create -> existingProductId '' and field 'sku'
    await expect(
      service.create(
        {
          name: 'New Tee 2',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: 'NEW-BASE',
          price: 900,
          stockCount: 0,
          lowStockThreshold: 5,
          images: [],
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'NEW-BASE', stockCount: 2 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'NEW-XL', stockCount: 4 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(
      new DuplicateSkuError(
        '',
        null,
        false,
        'SKU "NEW-BASE" is used by both the product and a variant. Each SKU must be unique',
        'sku',
      ),
    );

    // Two rows both sharing the product's own SKU on update -> variant-duplicate check fires first with field 'variants'
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: 'TEE-BASE',
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'TEE-BASE', stockCount: 3 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-BASE', stockCount: 12 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(
      new DuplicateSkuError(
        PRODUCT_ID,
        null,
        false,
        'SKU "TEE-BASE" is used more than once. Each variant needs a unique SKU',
        'variants',
      ),
    );

    expect(repository.insert).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  // covers spec 0011 AC-7: a repeated incoming SKU owned by another product surfaces that external owner first
  it('reports an external SKU owner before a payload-internal clash on create and update', async () => {
    const { service, repository } = createMocks();

    // Create: two incoming variants repeat a SKU held by an archived variant of another product
    vi.mocked(repository.checkSkuAvailability).mockResolvedValueOnce(
      new Map([['EXT-ARCH', { productId: 'other-prod', variantId: 'other-var', archived: true }]]),
    );
    await expect(
      service.create(
        {
          name: 'Duplicate External Create',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: 'NEW-BASE',
          price: 900,
          stockCount: 0,
          lowStockThreshold: 5,
          images: [],
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'EXT-ARCH', stockCount: 2 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'EXT-ARCH', stockCount: 4 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(new DuplicateSkuError('other-prod', 'other-var', true));

    // Update: two incoming variants repeat a SKU held by an archived variant of another product
    vi.mocked(repository.checkSkuAvailability).mockResolvedValueOnce(
      new Map([['EXT-ARCH', { productId: 'other-prod', variantId: 'other-var', archived: true }]]),
    );
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: 'TEE-BASE',
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'EXT-ARCH', stockCount: 3 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'EXT-ARCH', stockCount: 12 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(new DuplicateSkuError('other-prod', 'other-var', true));

    // Update: product SKU and a variant SKU repeat an active external product SKU
    vi.mocked(repository.checkSkuAvailability).mockResolvedValueOnce(
      new Map([['EXT-ACTIVE', { productId: 'other-prod', variantId: null, archived: false }]]),
    );
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: 'EXT-ACTIVE',
          options: productOptions,
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'EXT-ACTIVE', stockCount: 3 },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RXL', stockCount: 12 },
          ],
        },
        actor,
      ),
    ).rejects.toEqual(new DuplicateSkuError('other-prod', null, false));

    expect(repository.insert).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  // covers spec 0011 AC-5, AC-7: padded returning set-aside combinations match stored rows so their ignored incoming SKU never triggers a false duplicate
  it('ignores a returning set-aside row incoming SKU even when its combination has padded whitespace', async () => {
    const setAsideBlueXl = makeVariant({
      id: VAR_BLUE_XL,
      combination: { Color: 'Blue', Size: 'XL' },
      sku: 'TEE-BXL',
      stockCount: 8,
      position: null,
      archivedAt: archivedDate,
      hasOrders: true,
    });
    const product = makeProduct({
      options: [
        { name: 'Color', values: ['Red'] },
        { name: 'Size', values: ['XL'] },
      ],
      variants: [
        makeVariant({
          id: VAR_RED_XL,
          combination: { Color: 'Red', Size: 'XL' },
          sku: 'SHARED',
          stockCount: 5,
          position: 0,
        }),
      ],
      setAsideVariants: [setAsideBlueXl],
    });
    const { service, repository } = createMocks(product);

    // 1) Ignored incoming SKU duplicates another row's effective SKU ('SHARED')
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          options: [
            { name: 'Color', values: ['Red', 'Blue'] },
            { name: 'Size', values: ['XL'] },
          ],
          variants: [
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'SHARED', stockCount: 5 },
            {
              combination: { ' Color ': ' Blue ', ' Size ': ' XL ' },
              sku: 'SHARED',
              stockCount: 0,
            },
          ],
        },
        actor,
      ),
    ).resolves.toBeDefined();

    // 2) Ignored incoming SKU duplicates an externally owned SKU ('EXT-TAKEN')
    vi.mocked(repository.checkSkuAvailability).mockImplementationOnce(async (skus) =>
      skus.includes('EXT-TAKEN')
        ? new Map([['EXT-TAKEN', { productId: 'other-prod', variantId: null, archived: false }]])
        : new Map(),
    );
    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          options: [
            { name: 'Color', values: ['Red', 'Blue'] },
            { name: 'Size', values: ['XL'] },
          ],
          variants: [
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'SHARED', stockCount: 5 },
            {
              combination: { ' Color ': ' Blue ', ' Size ': ' XL ' },
              sku: 'EXT-TAKEN',
              stockCount: 0,
            },
          ],
        },
        actor,
      ),
    ).resolves.toBeDefined();
    expect(repository.update).toHaveBeenCalledTimes(2);
  });

  // covers spec 0011 AC-12: setVariantImage bounds exclude set-aside rows and discard uploads on race errors
  it('rejects setVariantImage past matrix length when set-aside rows exist and discards uploads on non-ok writes', async () => {
    const product = makeProduct({
      setAsideVariants: [
        makeVariant({
          id: VAR_BLUE_XL,
          combination: { Color: 'Blue', Size: 'XL' },
          position: null,
          archivedAt: archivedDate,
        }),
      ],
    });
    const { service, repository, imageStorage } = createMocks(product);

    // variants.length is 2 (indexes 0 and 1); index 2 must fail even with 1 set-aside row
    await expect(service.setVariantImage(PRODUCT_ID, 2, TINY_PNG, actor, 3)).rejects.toThrow(
      ValidationError,
    );
    expect(imageStorage.uploadProductImage).not.toHaveBeenCalled();

    // Index 1 (archived matrix row) is allowed; if repository reports range/changed/archived, uploaded image is deleted
    for (const [status, ErrorCtor] of [
      ['range', ValidationError],
      ['changed', ProductChangedError],
      ['archived', ProductArchivedError],
    ] as const) {
      vi.mocked(repository.setVariantImage).mockResolvedValueOnce({ status });
      await expect(service.setVariantImage(PRODUCT_ID, 1, TINY_PNG, actor, 3)).rejects.toThrow(
        ErrorCtor,
      );
    }
    expect(imageStorage.deleteProductImage).toHaveBeenCalledTimes(3);
  });

  it('rejects product and variant image URLs outside the configured media origin', async () => {
    const product = makeProduct();
    const { repository, categoryRepository, imageStorage } = createMocks(product);
    const service = new ProductService(
      repository,
      categoryRepository,
      imageStorage,
      'https://media.example.com',
    );

    await expect(
      service.create(
        {
          name: 'Blocked Image Tee',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: undefined,
          price: 500,
          stockCount: 5,
          lowStockThreshold: 2,
          images: ['https://evil.example/products/biz-1/tee.png'],
          options: [],
          variants: [],
        },
        actor,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          variants: [
            {
              combination: { Color: 'Red', Size: 'S' },
              sku: 'TEE-RS',
              stockCount: 3,
              imageUrl: 'https://evil.example/products/biz-1/var.png',
            },
            { combination: { Color: 'Red', Size: 'XL' }, sku: 'TEE-RXL', stockCount: 12 },
          ],
        },
        actor,
      ),
    ).rejects.toThrow(ValidationError);

    expect(repository.insert).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('reports the field that holds the off-origin product image URL', async () => {
    const { repository, categoryRepository, imageStorage } = createMocks(makeProduct());
    const service = new ProductService(
      repository,
      categoryRepository,
      imageStorage,
      'https://media.example.com',
    );

    const error = await service
      .create(
        {
          name: 'Blocked Image Tee',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: undefined,
          price: 500,
          stockCount: 5,
          lowStockThreshold: 2,
          images: ['https://evil.example/products/biz-1/tee.png'],
          options: [],
          variants: [],
        },
        actor,
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({
      fields: ['images'],
      message: 'Image URL must belong to the configured media origin',
    });
  });

  it('reports the variants field when only a variant image is off-origin', async () => {
    const { repository, categoryRepository, imageStorage } = createMocks(makeProduct());
    const service = new ProductService(
      repository,
      categoryRepository,
      imageStorage,
      'https://media.example.com',
    );

    const error = await service
      .update(
        PRODUCT_ID,
        {
          version: 3,
          description: undefined,
          sku: undefined,
          variants: [
            {
              combination: { Color: 'Red', Size: 'S' },
              sku: 'TEE-RS',
              stockCount: 3,
              imageUrl: 'https://evil.example/products/biz-1/var.png',
            },
          ],
        },
        actor,
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({
      fields: ['variants'],
      message: 'Variant image URL must belong to the configured media origin',
    });
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('accepts media origin URLs as products and variants', async () => {
    const product = makeProduct();
    const { repository, categoryRepository, imageStorage } = createMocks(product);
    const service = new ProductService(
      repository,
      categoryRepository,
      imageStorage,
      'https://media.example.com',
    );
    vi.mocked(repository.insert).mockResolvedValueOnce(product);

    await expect(
      service.create(
        {
          name: 'Media Origin Tee',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: undefined,
          price: 500,
          stockCount: 5,
          lowStockThreshold: 2,
          images: ['https://media.example.com/products/biz-1/tee.png'],
          options: [],
          variants: [],
        },
        actor,
      ),
    ).resolves.toBeDefined();
    expect(repository.insert).toHaveBeenCalledTimes(1);
  });

  it('allows any HTTPS image URL when no media origin is configured for local development', async () => {
    const product = makeProduct();
    const { repository, categoryRepository, imageStorage } = createMocks(product);
    const service = new ProductService(repository, categoryRepository, imageStorage);
    vi.mocked(repository.insert).mockResolvedValueOnce(product);

    await expect(
      service.create(
        {
          name: 'Local Development Tee',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: undefined,
          price: 500,
          stockCount: 5,
          lowStockThreshold: 2,
          images: ['https://pub-abc.r2.dev/products/biz-1/tee.png'],
          options: [],
          variants: [],
        },
        actor,
      ),
    ).resolves.toBeDefined();
    expect(repository.insert).toHaveBeenCalledTimes(1);
  });

  it('accepts local loopback HTTP media URLs when allowedImageBaseUrl points to local object storage', async () => {
    const product = makeProduct();
    const { repository, categoryRepository, imageStorage } = createMocks(product);
    const service = new ProductService(
      repository,
      categoryRepository,
      imageStorage,
      'http://localhost:9000/media',
    );
    vi.mocked(repository.insert).mockResolvedValueOnce(product);

    await expect(
      service.create(
        {
          name: 'Local MinIO Tee',
          description: undefined,
          categoryId: CATEGORY_ID,
          sku: undefined,
          price: 500,
          stockCount: 5,
          lowStockThreshold: 2,
          images: ['http://localhost:9000/media/products/biz-1/tee.png'],
          options: [],
          variants: [],
        },
        actor,
      ),
    ).resolves.toBeDefined();
    expect(repository.insert).toHaveBeenCalledTimes(1);
  });
});
