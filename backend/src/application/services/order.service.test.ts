import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OrderCreateRequest,
  OrderStatusChangeRequest,
  OrderUpdateRequest,
} from '@f-commerce/contracts';
import type { OrderDetail, OrderItem } from '../../domain/entities/order.entity.js';
import { OrderStatus } from '../../domain/entities/order.entity.js';
import { ValidationError, VariantArchivedError } from '../../domain/errors.js';
import type { IOrderRepository } from '../../domain/repositories/order.repository.js';
import { toOrderDto } from './order-dto.js';
import { OrderService } from './order.service.js';

// Covers AC-1 to AC-4 at the service boundary: which stock moves are handed to
// the repository, which runs them in the same transaction as the status write.

const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_ID = '22222222-2222-4222-8222-222222222222';

function line(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    id: crypto.randomUUID(),
    businessId: BUSINESS_ID,
    orderId: ORDER_ID,
    productId: crypto.randomUUID(),
    variantId: undefined,
    productNameSnapshot: 'Shirt',
    variantLabelSnapshot: undefined,
    priceSnapshot: 500,
    costSnapshot: 200,
    quantity: 2,
    subtotal: 1000,
    position: 0,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    ...overrides,
  };
}

function detail(status: OrderStatus, items: OrderItem[]): OrderDetail {
  return {
    order: {
      id: ORDER_ID,
      businessId: BUSINESS_ID,
      customerId: null,
      orderNumber: 'ORD-0001',
      status,
      customerNameSnapshot: 'Maya',
      customerPhoneSnapshot: '01700000000',
      subtotal: 1000,
      deliveryFee: 0,
      discount: 0,
      total: 1000,
      paidAmount: 0,
      dueAmount: 1000,
      version: 3,
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
      updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    },
    items,
    history: [],
    payments: [],
  } as unknown as OrderDetail;
}

function repositoryFor(current: OrderDetail): IOrderRepository {
  return {
    findDetailById: vi.fn().mockResolvedValue(current),
    findActorName: vi.fn().mockResolvedValue('Maya'),
    changeStatus: vi.fn().mockResolvedValue(current),
  } as unknown as IOrderRepository;
}

function change(status: OrderStatus): OrderStatusChangeRequest {
  return { status, version: 3, note: null } as unknown as OrderStatusChangeRequest;
}

const actor = { businessId: BUSINESS_ID, userId: crypto.randomUUID() };

function movesOf(repository: IOrderRepository) {
  return vi.mocked(repository.changeStatus).mock.calls[0][4];
}

describe('OrderService.changeStatus stock', () => {
  let lines: OrderItem[];

  beforeEach(() => {
    lines = [line({ quantity: 2 }), line({ quantity: 1, variantId: crypto.randomUUID() })];
  });

  it('takes stock for every line when a pending order is confirmed', async () => {
    const repository = repositoryFor(detail(OrderStatus.PENDING, lines));
    const service = new OrderService(repository);

    await service.changeStatus(ORDER_ID, change(OrderStatus.CONFIRMED), actor);

    expect(movesOf(repository)).toEqual([
      { kind: 'sale', productId: lines[0].productId, variantId: null, quantity: 2 },
      { kind: 'sale', productId: lines[1].productId, variantId: lines[1].variantId, quantity: 1 },
    ]);
  });

  it('puts the same stock back when a confirmed order is cancelled', async () => {
    const repository = repositoryFor(detail(OrderStatus.CONFIRMED, lines));
    const service = new OrderService(repository);

    await service.changeStatus(ORDER_ID, change(OrderStatus.CANCELLED), actor);

    expect(movesOf(repository)).toEqual([
      { kind: 'restoration', productId: lines[0].productId, variantId: null, quantity: 2 },
      {
        kind: 'restoration',
        productId: lines[1].productId,
        variantId: lines[1].variantId,
        quantity: 1,
      },
    ]);
  });

  it('leaves stock alone when an unconfirmed order is cancelled', async () => {
    const repository = repositoryFor(detail(OrderStatus.PENDING, lines));
    const service = new OrderService(repository);

    await service.changeStatus(ORDER_ID, change(OrderStatus.CANCELLED), actor);

    expect(movesOf(repository)).toEqual([]);
  });

  it('puts the same stock back when a shipped order is returned', async () => {
    const repository = repositoryFor(detail(OrderStatus.SHIPPED, lines));
    const service = new OrderService(repository);

    await service.changeStatus(ORDER_ID, change(OrderStatus.RETURNED), actor);

    expect(movesOf(repository)).toEqual([
      { kind: 'restoration', productId: lines[0].productId, variantId: null, quantity: 2 },
      {
        kind: 'restoration',
        productId: lines[1].productId,
        variantId: lines[1].variantId,
        quantity: 1,
      },
    ]);
  });

  it('leaves stock alone while a confirmed order moves through processing', async () => {
    const repository = repositoryFor(detail(OrderStatus.CONFIRMED, lines));
    const service = new OrderService(repository);

    await service.changeStatus(ORDER_ID, change(OrderStatus.PROCESSING), actor);

    expect(movesOf(repository)).toEqual([]);
  });
});

describe('OrderService archived variant rules and DTO mapping (spec 0011)', () => {
  const CUSTOMER_ID = '33333333-3333-4333-8333-333333333333';
  const PRODUCT_ID = '44444444-4444-4444-8444-444444444444';
  const ARCHIVED_VAR_1 = '55555555-5555-4555-8555-555555555551';
  const ARCHIVED_VAR_2 = '55555555-5555-4555-8555-555555555552';
  const ACTIVE_VAR = '55555555-5555-4555-8555-555555555553';

  // covers spec 0011 AC-17: toOrderDto coerces variantArchived boolean cleanly
  it('maps variantArchived true, false, and undefined to boolean on OrderDto items', () => {
    const orderDetail = detail(OrderStatus.PENDING, [
      line({ variantId: ARCHIVED_VAR_1, variantArchived: true }),
      line({ variantId: ACTIVE_VAR, variantArchived: false }),
      line({ variantId: undefined, variantArchived: undefined }),
    ]);

    const dto = toOrderDto(orderDetail);
    expect(dto.items.map((item) => item.variantArchived)).toEqual([true, false, false]);
  });

  // covers spec 0011 AC-9: create reports first archived variant with formatted label and falls back to 'Variant'
  it('throws VariantArchivedError for the first archived variant on create with fallback label', async () => {
    const repository = {
      findCustomer: vi.fn().mockResolvedValue({
        id: CUSTOMER_ID,
        name: 'Maya',
        phone: '01700000000',
        isArchived: false,
      }),
      findCatalogProducts: vi.fn().mockResolvedValue([
        {
          id: PRODUCT_ID,
          name: 'Oxford Shirt',
          price: 1200,
          cost: 600,
          isArchived: false,
          options: [
            { name: 'Size', values: ['S', 'XL'] },
            { name: 'Color', values: ['Red'] },
          ],
        },
      ]),
      findCatalogVariants: vi.fn().mockResolvedValue([
        {
          id: ARCHIVED_VAR_1,
          productId: PRODUCT_ID,
          price: null,
          cost: null,
          combination: { Color: 'Red', Size: 'XL' },
          archivedAt: new Date('2026-11-30T00:00:00.000Z'),
        },
        {
          id: ARCHIVED_VAR_2,
          productId: PRODUCT_ID,
          price: null,
          cost: null,
          combination: {},
          archivedAt: new Date('2026-11-30T00:00:00.000Z'),
        },
      ]),
    } as unknown as IOrderRepository;

    const service = new OrderService(repository);

    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1 },
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_2, quantity: 1 },
          ],
          deliveryFee: 0,
          discount: 0,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toEqual(new VariantArchivedError(PRODUCT_ID, ARCHIVED_VAR_1, 'XL / Red'));

    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [{ productId: PRODUCT_ID, variantId: ARCHIVED_VAR_2, quantity: 1 }],
          deliveryFee: 0,
          discount: 0,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toEqual(new VariantArchivedError(PRODUCT_ID, ARCHIVED_VAR_2, 'Variant'));
  });

  // covers spec 0011 AC-9, AC-10: update accepts existing archived lineId alongside a new active line and passes only newLineRefs
  it('passes only new line references to repository.update when editing an order with an existing archived line', async () => {
    const existingLine = line({
      productId: PRODUCT_ID,
      variantId: ARCHIVED_VAR_1,
      variantLabelSnapshot: 'Red / XL',
      variantArchived: true,
      quantity: 1,
      priceSnapshot: 1200,
      subtotal: 1200,
    });
    const current = detail(OrderStatus.PENDING, [existingLine]);
    const repository = {
      findDetailById: vi.fn().mockResolvedValue(current),
      findCatalogProducts: vi.fn().mockResolvedValue([
        {
          id: PRODUCT_ID,
          name: 'Oxford Shirt',
          price: 1200,
          cost: 600,
          isArchived: false,
          options: [{ name: 'Color', values: ['Blue'] }],
        },
      ]),
      findCatalogVariants: vi.fn().mockResolvedValue([
        {
          id: ACTIVE_VAR,
          productId: PRODUCT_ID,
          price: 1300,
          cost: 650,
          combination: { Color: 'Blue' },
          archivedAt: null,
        },
      ]),
      update: vi.fn().mockResolvedValue(current),
    } as unknown as IOrderRepository;

    const service = new OrderService(repository);
    await service.update(
      ORDER_ID,
      {
        version: 3,
        items: [
          {
            lineId: existingLine.id,
            productId: PRODUCT_ID,
            variantId: ARCHIVED_VAR_1,
            quantity: 2,
          },
          { productId: PRODUCT_ID, variantId: ACTIVE_VAR, quantity: 1 },
        ],
      } as OrderUpdateRequest,
      actor,
    );

    expect(repository.update).toHaveBeenCalledTimes(1);
    const optionsArg = vi.mocked(repository.update).mock.calls[0][5];
    expect(optionsArg?.newLineRefs).toEqual([{ productId: PRODUCT_ID, variantId: ACTIVE_VAR }]);
  });

  // covers spec 0011 AC-9: merge and total 400 validations run before 409 VARIANT_ARCHIVED on create and edit
  it('throws 400 ValidationError before VariantArchivedError when merge or total rules fail on create and edit', async () => {
    const extraProductIds = Array.from(
      { length: 50 },
      (_, index) => `66666666-6666-4666-8666-${String(index + 1).padStart(12, '0')}`,
    );
    const existingLine = line({
      productId: PRODUCT_ID,
      variantId: ACTIVE_VAR,
      variantLabelSnapshot: 'Blue',
      variantArchived: false,
      quantity: 1,
      priceSnapshot: 1000,
      subtotal: 1000,
    });
    const current = detail(OrderStatus.PENDING, [existingLine]);

    const repository = {
      findDetailById: vi.fn().mockResolvedValue(current),
      findCustomer: vi.fn().mockResolvedValue({
        id: CUSTOMER_ID,
        name: 'Maya',
        phone: '01700000000',
        archivedAt: undefined,
      }),
      findCatalogProducts: vi.fn().mockImplementation(async (ids: string[]) =>
        ids.map((id) => ({
          id,
          name: id === PRODUCT_ID ? 'Oxford Shirt' : `Item ${id}`,
          price: 1000,
          cost: 500,
          isArchived: false,
          options: id === PRODUCT_ID ? [{ name: 'Color', values: ['Red', 'Blue'] }] : [],
        })),
      ),
      findCatalogVariants: vi.fn().mockResolvedValue([
        {
          id: ARCHIVED_VAR_1,
          productId: PRODUCT_ID,
          price: 1000,
          cost: 500,
          combination: { Color: 'Red' },
          archivedAt: new Date('2026-11-30T00:00:00.000Z'),
        },
      ]),
    } as unknown as IOrderRepository;

    const service = new OrderService(repository);

    // Create: merged quantity > 1000 beats VARIANT_ARCHIVED
    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 600 },
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 600 },
          ],
          deliveryFee: 0,
          discount: 0,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toThrow(ValidationError);

    // Create: conflicting unit prices on same pair beats VARIANT_ARCHIVED
    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1, unitPrice: 1000 },
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1, unitPrice: 1200 },
          ],
          deliveryFee: 0,
          discount: 0,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toThrow(ValidationError);

    // Create: > 50 distinct merged lines beats VARIANT_ARCHIVED
    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1 },
            ...extraProductIds.map((productId) => ({ productId, quantity: 1 })),
          ],
          deliveryFee: 0,
          discount: 0,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toThrow(ValidationError);

    // Create: excessive discount beats VARIANT_ARCHIVED
    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [{ productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1 }],
          deliveryFee: 0,
          discount: 5000,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toMatchObject({ fields: ['discount'] });

    // Create: total overflow (> 2_000_000_000) beats VARIANT_ARCHIVED
    await expect(
      service.create(
        {
          customerId: CUSTOMER_ID,
          source: 'DIRECT',
          items: [
            {
              productId: PRODUCT_ID,
              variantId: ARCHIVED_VAR_1,
              quantity: 1000,
              unitPrice: 2_000_000,
            },
          ],
          deliveryFee: 100,
          discount: 0,
          confirmDuplicate: false,
        } as OrderCreateRequest,
        actor,
        null,
      ),
    ).rejects.toMatchObject({ fields: ['total'] });

    // Edit: merged quantity > 1000 beats VARIANT_ARCHIVED
    await expect(
      service.update(
        ORDER_ID,
        {
          version: 3,
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 600 },
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 600 },
          ],
        } as OrderUpdateRequest,
        actor,
      ),
    ).rejects.toThrow(ValidationError);

    // Edit: conflicting unit prices beats VARIANT_ARCHIVED
    await expect(
      service.update(
        ORDER_ID,
        {
          version: 3,
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1, unitPrice: 1000 },
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1, unitPrice: 1200 },
          ],
        } as OrderUpdateRequest,
        actor,
      ),
    ).rejects.toThrow(ValidationError);

    // Edit: > 50 distinct merged lines beats VARIANT_ARCHIVED
    await expect(
      service.update(
        ORDER_ID,
        {
          version: 3,
          items: [
            { productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1 },
            ...extraProductIds.map((productId) => ({ productId, quantity: 1 })),
          ],
        } as OrderUpdateRequest,
        actor,
      ),
    ).rejects.toThrow(ValidationError);

    // Edit: excessive discount beats VARIANT_ARCHIVED
    await expect(
      service.update(
        ORDER_ID,
        {
          version: 3,
          discount: 5000,
          items: [{ productId: PRODUCT_ID, variantId: ARCHIVED_VAR_1, quantity: 1 }],
        } as OrderUpdateRequest,
        actor,
      ),
    ).rejects.toMatchObject({ fields: ['discount'] });
  });
});
