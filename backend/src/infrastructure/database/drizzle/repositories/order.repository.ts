import { and, asc, desc, eq, gte, inArray, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { getDb } from '../client.js';
import { getTenantId } from '../context.js';
import {
  auditLogs,
  businesses,
  businessOrderCounters,
  customers,
  inventoryTransactions,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  productVariants,
  products,
  users,
} from '../schema.js';
import { toPayment } from './payment.repository.js';
import { isUuid } from '../../../../domain/uuid.js';
import { Customer } from '../../../../domain/entities/customer.entity.js';
import { PaymentKind } from '../../../../domain/entities/financial.entity.js';
import { InventoryTransactionType } from '../../../../domain/entities/inventory.entity.js';
import {
  EDITABLE_ORDER_STATUSES,
  ORDER_TRANSITIONS,
  Order,
  OrderDetail,
  OrderItem,
  OrderStatus,
  OrderStatusHistory,
  OrderSummary,
} from '../../../../domain/entities/order.entity.js';
import {
  assertTotalCoversPaid,
  isOrderClosedForPayment,
} from '../../../../domain/order-payments.js';
import {
  InvalidStatusTransitionError,
  NotFoundError,
  OrderChangedError,
  OrderLockedError,
  ValidationError,
  VariantArchivedError,
} from '../../../../domain/errors.js';
import {
  computeOrderTotals,
  OrderCatalogMap,
  orderItemsChanged,
  resolveCatalogLine,
  resolveCreateOrderLines,
  resolveEditOrderLines,
} from '../../../../domain/order-lines.js';
import {
  IOrderRepository,
  OrderAuditEntry,
  OrderCatalogProduct,
  OrderCatalogVariant,
  OrderCreateData,
  OrderCreateOptions,
  OrderHistoryWrite,
  OrderInitialPaymentWrite,
  OrderListQuery,
  OrderListResult,
  OrderPair,
  OrderStockMove,
  OrderUpdateData,
  OrderUpdateOptions,
  OrderWriteItem,
} from '../../../../domain/repositories/order.repository.js';

type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

/** Escape LIKE metacharacters so search treats them literally. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** `ORD-` followed by at least four digits. */
export function formatOrderNumber(value: number): string {
  return `ORD-${String(value).padStart(4, '0')}`;
}

function pairKey(pair: OrderPair): string {
  return `${pair.productId}:${pair.variantId ?? ''}`;
}

function toOrder(row: typeof orders.$inferSelect): Order {
  return {
    id: row.id,
    customerId: row.customerId,
    orderNumber: row.orderNumber,
    status: row.status,
    customerNameSnapshot: row.customerNameSnapshot,
    customerPhoneSnapshot: row.customerPhoneSnapshot,
    subtotal: row.subtotal,
    deliveryFee: row.deliveryFee,
    discount: row.discount,
    total: row.total,
    paidAmount: row.paidAmount,
    dueAmount: row.dueAmount,
    shippingAddress: row.shippingAddress ?? undefined,
    courierId: row.courierId ?? undefined,
    trackingNumber: row.trackingNumber ?? undefined,
    source: row.source ?? undefined,
    notes: row.notes ?? undefined,
    deliveryDeadline: row.deliveryDeadline ?? undefined,
    idempotencyKey: row.idempotencyKey ?? undefined,
    version: row.version,
    businessId: row.businessId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toItem(row: typeof orderItems.$inferSelect, variantArchived: boolean): OrderItem {
  return {
    id: row.id,
    orderId: row.orderId,
    productId: row.productId,
    variantId: row.variantId ?? undefined,
    productNameSnapshot: row.productNameSnapshot,
    variantLabelSnapshot: row.variantLabelSnapshot ?? undefined,
    variantArchived,
    priceSnapshot: row.priceSnapshot,
    costSnapshot: row.costSnapshot,
    quantity: row.quantity,
    subtotal: row.subtotal,
    position: row.position,
    businessId: row.businessId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function selectOrderItems(
  executor: Pick<DbTransaction, 'select'>,
  businessId: string,
  orderId: string,
): Promise<OrderItem[]> {
  const rows = await executor
    .select({
      item: orderItems,
      variantArchived: sql<boolean>`(${productVariants.archivedAt} IS NOT NULL)`,
    })
    .from(orderItems)
    .leftJoin(
      productVariants,
      and(
        eq(productVariants.id, orderItems.variantId),
        eq(productVariants.businessId, orderItems.businessId),
      ),
    )
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.businessId, businessId)))
    .orderBy(asc(orderItems.position), asc(orderItems.createdAt), asc(orderItems.id));

  return rows.map((row) => toItem(row.item, Boolean(row.variantArchived)));
}

function toHistory(row: typeof orderStatusHistory.$inferSelect): OrderStatusHistory {
  return {
    id: row.id,
    businessId: row.businessId,
    orderId: row.orderId,
    fromStatus: row.fromStatus ?? null,
    toStatus: row.toStatus,
    note: row.note ?? undefined,
    changedByUserId: row.changedByUserId,
    changedByName: row.changedByName,
    createdAt: row.createdAt,
  };
}

export function toSummary(row: {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  customerNameSnapshot: string;
  total: number;
  paidAmount: number;
  dueAmount: number;
  source: string | null;
  deliveryDeadline: string | null;
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
}): OrderSummary {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    status: row.status,
    customerNameSnapshot: row.customerNameSnapshot,
    total: row.total,
    paidAmount: row.paidAmount,
    dueAmount: row.dueAmount,
    source: row.source ?? undefined,
    deliveryDeadline: row.deliveryDeadline ?? undefined,
    itemCount: Number(row.itemCount),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function itemValues(
  businessId: string,
  orderId: string,
  items: OrderWriteItem[],
): (typeof orderItems.$inferInsert)[] {
  return items.map((item) => ({
    businessId,
    orderId,
    productId: item.productId,
    variantId: item.variantId,
    productNameSnapshot: item.productNameSnapshot,
    variantLabelSnapshot: item.variantLabelSnapshot,
    priceSnapshot: item.priceSnapshot,
    costSnapshot: item.costSnapshot,
    quantity: item.quantity,
    subtotal: item.subtotal,
    position: item.position,
  }));
}

export const ORDER_ITEM_COUNT = sql<number>`(
  select count(*)::int from ${orderItems}
  where ${orderItems.orderId} = ${sql.raw('"orders"."id"')}
)`;

export class DrizzleOrderRepository implements IOrderRepository {
  async findDetailById(id: string): Promise<OrderDetail | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return null;

    const orderRows = await getDb()
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.businessId, businessId)));
    if (orderRows.length === 0) return null;

    return this.readDetail(orderRows[0]);
  }

  async findDetailByIdempotencyKey(key: string): Promise<OrderDetail | null> {
    const businessId = getTenantId();
    if (!businessId) return null;

    const rows = await getDb()
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.businessId, businessId),
          eq(orders.idempotencyKey, key),
          sql`${orders.idempotencyKey} IS NOT NULL`,
        ),
      );
    if (rows.length === 0) return null;
    return this.findDetailById(rows[0].id);
  }

  async list(query: OrderListQuery): Promise<OrderListResult> {
    const businessId = getTenantId();
    if (!businessId) return { items: [], hasMore: false };

    const conditions: SQL[] = [eq(orders.businessId, businessId)];

    if (query.statuses.length > 0) {
      conditions.push(inArray(orders.status, query.statuses));
    }

    if (query.paymentStatuses && query.paymentStatuses.length > 0) {
      // Mirrors derivePaymentStatus() in domain/order-payments.ts one to one.
      const derivedPaymentStatusSql = sql`CASE
        WHEN ${orders.status} IN ('CANCELLED', 'RETURNED') THEN
          CASE WHEN ${orders.paidAmount} > 0 THEN 'REFUND_OWED' ELSE 'NONE' END
        WHEN ${orders.paidAmount} >= ${orders.total} THEN 'PAID'
        WHEN ${orders.paidAmount} = 0 THEN 'UNPAID'
        ELSE 'PARTIAL'
      END`;
      conditions.push(inArray(derivedPaymentStatusSql, query.paymentStatuses));
    }

    if (query.q !== '') {
      const pattern = `%${escapeLike(query.q)}%`;
      const searchConditions: SQL[] = [
        sql`${orders.orderNumber} ILIKE ${pattern}`,
        sql`${orders.customerNameSnapshot} ILIKE ${pattern}`,
      ];
      if (query.phoneDigits !== '') {
        searchConditions.push(
          sql`regexp_replace(${orders.customerPhoneSnapshot}, '[^0-9]', '', 'g') LIKE ${`%${query.phoneDigits}%`}`,
        );
      }
      const combined = or(...searchConditions);
      if (combined) conditions.push(combined);
    }

    if (query.createdAt !== undefined && query.id !== undefined && isUuid(query.id)) {
      const cursorCondition = or(
        lt(orders.createdAt, query.createdAt),
        and(eq(orders.createdAt, query.createdAt), lt(orders.id, query.id)),
      );
      if (cursorCondition) conditions.push(cursorCondition);
    }

    const rows = await getDb()
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        customerNameSnapshot: orders.customerNameSnapshot,
        total: orders.total,
        paidAmount: orders.paidAmount,
        dueAmount: orders.dueAmount,
        source: orders.source,
        deliveryDeadline: orders.deliveryDeadline,
        itemCount: ORDER_ITEM_COUNT,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
      })
      .from(orders)
      .where(and(...conditions))
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const items = (hasMore ? rows.slice(0, query.limit) : rows).map(toSummary);
    return { items, hasMore };
  }

  async findDuplicate(customerId: string, pairs: OrderPair[]): Promise<OrderSummary | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(customerId) || pairs.length === 0) return null;

    const rows = await getDb()
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        customerNameSnapshot: orders.customerNameSnapshot,
        total: orders.total,
        paidAmount: orders.paidAmount,
        dueAmount: orders.dueAmount,
        source: orders.source,
        deliveryDeadline: orders.deliveryDeadline,
        createdAt: orders.createdAt,
        updatedAt: orders.updatedAt,
        pairs: sql<string[]>`(
          select coalesce(array_agg(distinct concat(${orderItems.productId}::text, ':', coalesce(${orderItems.variantId}::text, ''))), '{}'::text[])
          from ${orderItems}
          where ${orderItems.orderId} = ${sql.raw('"orders"."id"')}
        )`,
      })
      .from(orders)
      .where(
        and(
          eq(orders.businessId, businessId),
          eq(orders.customerId, customerId),
          ne(orders.status, OrderStatus.CANCELLED),
          gte(orders.createdAt, sql`now() - interval '24 hours'`),
        ),
      )
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(100); // Performance safeguard: limits to 100 most recent orders when a customer has many orders in 24h

    const wanted = new Set(pairs.map(pairKey));
    for (const row of rows) {
      const stored = new Set(row.pairs ?? []);
      if (stored.size !== wanted.size) continue;
      let matches = true;
      for (const key of wanted) {
        if (!stored.has(key)) {
          matches = false;
          break;
        }
      }
      if (matches) {
        return toSummary({ ...row, itemCount: stored.size });
      }
    }
    return null;
  }

  async findCustomer(customerId: string): Promise<Customer | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(customerId)) return null;

    const rows = await getDb()
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.businessId, businessId)));
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      email: row.email ?? undefined,
      address: row.address ?? undefined,
      notes: row.notes ?? undefined,
      archivedAt: row.archivedAt ?? undefined,
      version: row.version,
      businessId: row.businessId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async findCatalogProducts(ids: string[]): Promise<OrderCatalogProduct[]> {
    const businessId = getTenantId();
    const valid = [...new Set(ids.filter((id) => isUuid(id)))];
    if (!businessId || valid.length === 0) return [];

    return await getDb()
      .select({
        id: products.id,
        name: products.name,
        price: products.price,
        cost: products.cost,
        isArchived: products.isArchived,
        options: products.options,
      })
      .from(products)
      .where(and(eq(products.businessId, businessId), inArray(products.id, valid)));
  }

  async findCatalogVariants(ids: string[]): Promise<OrderCatalogVariant[]> {
    const businessId = getTenantId();
    const valid = [...new Set(ids.filter((id) => isUuid(id)))];
    if (!businessId || valid.length === 0) return [];

    return await getDb()
      .select({
        id: productVariants.id,
        productId: productVariants.productId,
        price: productVariants.price,
        cost: productVariants.cost,
        combination: productVariants.combination,
        archivedAt: productVariants.archivedAt,
      })
      .from(productVariants)
      .where(and(eq(productVariants.businessId, businessId), inArray(productVariants.id, valid)));
  }

  /**
   * Lock every referenced product row FOR SHARE in ascending id order inside
   * the order transaction and load the full catalog rows needed to resolve line
   * snapshots, totals, and AC-9 archived checks against the locked revision
   * (AC-11).
   */
  private async lockAndLoadCatalog(
    tx: DbTransaction,
    businessId: string,
    refs: OrderPair[],
    extraLockProductIds: string[] = [],
  ): Promise<OrderCatalogMap> {
    const productIds = Array.from(
      new Set([...refs.map((ref) => ref.productId), ...extraLockProductIds]),
    )
      .filter((productId) => isUuid(productId))
      .sort((left, right) => left.localeCompare(right));

    const lockedProducts =
      productIds.length === 0
        ? []
        : await tx
            .select({
              id: products.id,
              name: products.name,
              price: products.price,
              cost: products.cost,
              isArchived: products.isArchived,
              options: products.options,
            })
            .from(products)
            .where(and(eq(products.businessId, businessId), inArray(products.id, productIds)))
            .orderBy(asc(products.id))
            .for('share');

    const variantIds = Array.from(
      new Set(
        refs
          .map((ref) => ref.variantId)
          .filter((variantId): variantId is string => variantId !== null && isUuid(variantId)),
      ),
    );

    const variantRows =
      variantIds.length === 0
        ? []
        : await tx
            .select({
              id: productVariants.id,
              productId: productVariants.productId,
              price: productVariants.price,
              cost: productVariants.cost,
              combination: productVariants.combination,
              archivedAt: productVariants.archivedAt,
            })
            .from(productVariants)
            .where(
              and(
                eq(productVariants.businessId, businessId),
                inArray(productVariants.id, variantIds),
              ),
            );

    return {
      productById: new Map(lockedProducts.map((row) => [row.id, row])),
      variantById: new Map(variantRows.map((row) => [row.id, row])),
    };
  }

  /**
   * Verify every new catalog reference against the locked catalog map. All 400
   * item checks run before 409 VARIANT_ARCHIVED (AC-9, AC-11).
   */
  private verifyLockedCatalogRefs(refs: OrderPair[], catalog: OrderCatalogMap): void {
    let firstArchivedError: VariantArchivedError | null = null;
    for (const ref of refs) {
      const { archivedError } = resolveCatalogLine(
        ref.productId,
        ref.variantId,
        1,
        undefined,
        catalog,
      );
      if (archivedError && !firstArchivedError) {
        firstArchivedError = archivedError;
      }
    }
    if (firstArchivedError) {
      throw firstArchivedError;
    }
  }

  async findActorName(userId: string): Promise<string | null> {
    if (!isUuid(userId)) return null;
    const rows = await getDb().select({ name: users.name }).from(users).where(eq(users.id, userId));
    return rows.length === 0 ? null : rows[0].name;
  }

  async findBusinessPaymentSettings(): Promise<{ currency: string; timezone: string } | null> {
    const businessId = getTenantId();
    if (!businessId) return null;
    const rows = await getDb()
      .select({ currency: businesses.currency, timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, businessId));
    return rows.length === 0 ? null : rows[0];
  }

  async create(
    data: OrderCreateData,
    items: OrderWriteItem[],
    history: OrderHistoryWrite,
    audit: OrderAuditEntry,
    initialPayment: OrderInitialPaymentWrite | null = null,
    options?: OrderCreateOptions,
  ): Promise<OrderDetail> {
    const businessId = getTenantId();
    if (!businessId) throw new Error('No business context');

    return await getDb().transaction(async (tx) => {
      // Lock referenced product rows FOR SHARE in ascending id order, then
      // resolve line snapshots, totals, archived guards, and initial-payment
      // bounds against the locked rows before taking an order number (AC-9, AC-11).
      const refs: OrderPair[] = (options?.rawItems ?? items).map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
      }));
      const lockedCatalog = await this.lockAndLoadCatalog(tx, businessId, refs);

      let writeItems = items;
      let subtotal = data.subtotal;
      let total = data.total;
      let paidAmount = data.paidAmount;
      let dueAmount = data.dueAmount;

      if (options?.rawItems !== undefined) {
        const resolved = resolveCreateOrderLines(options.rawItems, lockedCatalog);
        const lockedTotals = computeOrderTotals(resolved.items, data.deliveryFee, data.discount);
        if (resolved.archivedError) throw resolved.archivedError;
        if (initialPayment !== null && initialPayment.amount > lockedTotals.total) {
          throw new ValidationError(
            ['initialPayment.amount'],
            'Initial payment cannot exceed the order total',
          );
        }
        writeItems = resolved.items;
        subtotal = lockedTotals.subtotal;
        total = lockedTotals.total;
        paidAmount = initialPayment !== null ? initialPayment.amount : 0;
        dueAmount = total - paidAmount;
      } else {
        this.verifyLockedCatalogRefs(refs, lockedCatalog);
      }

      const now = new Date();
      const counter = await tx
        .insert(businessOrderCounters)
        .values({ businessId, lastNumber: 1, updatedAt: now })
        .onConflictDoUpdate({
          target: businessOrderCounters.businessId,
          set: {
            lastNumber: sql`${businessOrderCounters.lastNumber} + 1`,
            updatedAt: now,
          },
        })
        .returning({ lastNumber: businessOrderCounters.lastNumber });

      const orderNumber = formatOrderNumber(counter[0].lastNumber);

      const orderRows = await tx
        .insert(orders)
        .values({
          businessId,
          customerId: data.customerId,
          orderNumber,
          status: OrderStatus.PENDING,
          customerNameSnapshot: data.customerNameSnapshot,
          customerPhoneSnapshot: data.customerPhoneSnapshot,
          subtotal,
          deliveryFee: data.deliveryFee,
          discount: data.discount,
          total,
          paidAmount,
          dueAmount,
          shippingAddress: data.shippingAddress,
          source: data.source,
          notes: data.notes,
          deliveryDeadline: data.deliveryDeadline,
          idempotencyKey: data.idempotencyKey,
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const order = toOrder(orderRows[0]);

      await tx.insert(orderItems).values(itemValues(businessId, order.id, writeItems));

      const historyRows = await tx
        .insert(orderStatusHistory)
        .values({
          businessId,
          orderId: order.id,
          fromStatus: null,
          toStatus: OrderStatus.PENDING,
          note: history.note,
          changedByUserId: history.changedByUserId,
          changedByName: history.changedByName,
          createdAt: now,
        })
        .returning();

      await tx.insert(auditLogs).values({
        businessId,
        userId: audit.userId,
        action: audit.action,
        entityType: 'ORDER',
        entityId: order.id,
        metadata: JSON.stringify({ orderNumber: order.orderNumber, total: order.total }),
      });

      let insertedPayment: typeof payments.$inferSelect | null = null;
      if (initialPayment !== null) {
        const paymentRows = await tx
          .insert(payments)
          .values({
            businessId,
            orderId: order.id,
            kind: PaymentKind.PAYMENT,
            amount: initialPayment.amount,
            method: initialPayment.method,
            paymentDate: initialPayment.paymentDate,
            referenceNumber: initialPayment.referenceNumber,
            notes: initialPayment.notes,
            recordedByUserId: initialPayment.recordedByUserId,
            recordedByName: initialPayment.recordedByName,
            // Order creation relies on orders.idempotency_key; leave payment key null.
            idempotencyKey: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        insertedPayment = paymentRows[0];

        await tx.insert(auditLogs).values({
          businessId,
          userId: audit.userId,
          action: initialPayment.auditAction,
          entityType: 'PAYMENT',
          entityId: insertedPayment.id,
          metadata: JSON.stringify({
            orderId: order.id,
            orderNumber: order.orderNumber,
            kind: PaymentKind.PAYMENT,
            amount: initialPayment.amount,
            method: initialPayment.method,
          }),
        });
      }

      const createdItems = await selectOrderItems(tx, businessId, order.id);
      return {
        order,
        items: createdItems,
        history: [toHistory(historyRows[0])],
        payments: insertedPayment ? [toPayment(insertedPayment)] : [],
      };
    });
  }

  async update(
    id: string,
    expectedVersion: number,
    changes: OrderUpdateData,
    items: OrderWriteItem[] | null,
    audit: OrderAuditEntry,
    options?: OrderUpdateOptions,
  ): Promise<OrderDetail | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return null;

    return await getDb().transaction(async (tx) => {
      const lockedRows = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.businessId, businessId)))
        .for('update');
      if (lockedRows.length === 0) {
        throw new NotFoundError('Order not found');
      }
      const lockedOrder = lockedRows[0];

      if (!EDITABLE_ORDER_STATUSES.includes(lockedOrder.status)) {
        throw new OrderLockedError();
      }

      // Lock referenced product rows FOR SHARE after locking the order row and
      // re-resolve any new lines and totals against the locked catalog rows
      // before TOTAL_BELOW_PAID and ORDER_CHANGED (AC-9, AC-11).
      const newRefs: OrderPair[] =
        options?.rawItems !== undefined
          ? options.rawItems
              .filter((entry) => entry.lineId === undefined)
              .map((entry) => ({ productId: entry.productId, variantId: entry.variantId }))
          : (options?.newLineRefs ?? []);
      const extraLockProductIds = [
        ...(options?.rawItems !== undefined
          ? options.rawItems.map((entry) => entry.productId)
          : []),
        ...(items ? items.map((item) => item.productId) : []),
      ];
      const lockedCatalog = await this.lockAndLoadCatalog(
        tx,
        businessId,
        newRefs,
        extraLockProductIds,
      );

      let writeChanges: OrderUpdateData = { ...changes };
      let writeItems = items;
      let nextTotal = options?.computedTotal ?? changes.total ?? lockedOrder.total;
      let effectiveNoOp = options?.noOp === true;
      let auditMetadata = audit.metadata ?? null;

      if (options?.rawItems !== undefined) {
        const lockedExistingItems = await selectOrderItems(tx, businessId, id);
        const lockedExistingById = new Map(lockedExistingItems.map((item) => [item.id, item]));
        const allLineIdsStillPresent = options.rawItems.every(
          (entry) => entry.lineId === undefined || lockedExistingById.has(entry.lineId),
        );

        if (lockedOrder.version !== expectedVersion && !allLineIdsStillPresent) {
          this.verifyLockedCatalogRefs(newRefs, lockedCatalog);
          assertTotalCoversPaid(nextTotal, lockedOrder.paidAmount);
          throw new OrderChangedError();
        }

        const effectiveDeliveryFee =
          options.effectiveDeliveryFee ?? changes.deliveryFee ?? lockedOrder.deliveryFee;
        const effectiveDiscount =
          options.effectiveDiscount ?? changes.discount ?? lockedOrder.discount;
        const resolved = resolveEditOrderLines(
          lockedExistingItems,
          options.rawItems,
          lockedCatalog,
        );
        const lockedTotals = computeOrderTotals(
          resolved.items,
          effectiveDeliveryFee,
          effectiveDiscount,
        );
        if (resolved.archivedError) throw resolved.archivedError;
        nextTotal = lockedTotals.total;

        assertTotalCoversPaid(nextTotal, lockedOrder.paidAmount);

        if (lockedOrder.version !== expectedVersion) {
          throw new OrderChangedError();
        }

        options.assertBeforeWrite?.();

        const itemsActuallyChanged = orderItemsChanged(lockedExistingItems, resolved.items);
        const nonItemChangedFields = options.nonItemChangedFields ?? [];
        const lockedChangedFields = [
          ...(itemsActuallyChanged ? ['items'] : []),
          ...nonItemChangedFields,
        ];
        effectiveNoOp = lockedChangedFields.length === 0;
        writeItems = itemsActuallyChanged ? resolved.items : null;
        if (!effectiveNoOp) {
          writeChanges = {
            ...changes,
            subtotal: lockedTotals.subtotal,
            total: lockedTotals.total,
          };
          auditMetadata = JSON.stringify({
            changedFields: lockedChangedFields,
            previousTotal: lockedOrder.total,
            newTotal: lockedTotals.total,
          });
        }
      } else {
        this.verifyLockedCatalogRefs(newRefs, lockedCatalog);
        assertTotalCoversPaid(nextTotal, lockedOrder.paidAmount);

        if (lockedOrder.version !== expectedVersion) {
          throw new OrderChangedError();
        }

        options?.assertBeforeWrite?.();
      }

      if (effectiveNoOp) {
        const [detailItems, historyRows, paymentRows] = await Promise.all([
          selectOrderItems(tx, businessId, id),
          tx
            .select()
            .from(orderStatusHistory)
            .where(
              and(
                eq(orderStatusHistory.orderId, id),
                eq(orderStatusHistory.businessId, businessId),
              ),
            )
            .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
          tx
            .select()
            .from(payments)
            .where(and(eq(payments.orderId, id), eq(payments.businessId, businessId)))
            .orderBy(asc(payments.paymentDate), asc(payments.createdAt), asc(payments.id)),
        ]);

        return {
          order: toOrder(lockedOrder),
          items: detailItems,
          history: historyRows.map(toHistory),
          payments: paymentRows.map(toPayment),
        };
      }

      const now = new Date();
      const setValues: Partial<typeof orders.$inferInsert> = {
        ...writeChanges,
        // Always derive dueAmount from the locked paidAmount so concurrent payments never go stale.
        dueAmount: nextTotal - lockedOrder.paidAmount,
        version: lockedOrder.version + 1,
        updatedAt: now,
      };

      const updated = await tx
        .update(orders)
        .set(setValues)
        .where(and(eq(orders.id, id), eq(orders.businessId, businessId)))
        .returning();

      if (updated.length === 0) return null;

      if (writeItems !== null) {
        const keptIds = writeItems
          .map((item) => item.id)
          .filter((lineId): lineId is string => lineId !== undefined);

        if (keptIds.length === 0) {
          await tx
            .delete(orderItems)
            .where(and(eq(orderItems.orderId, id), eq(orderItems.businessId, businessId)));
        } else {
          await tx
            .delete(orderItems)
            .where(
              and(
                eq(orderItems.orderId, id),
                eq(orderItems.businessId, businessId),
                notInArray(orderItems.id, keptIds),
              ),
            );
        }

        for (const item of writeItems) {
          if (item.id !== undefined) {
            await tx
              .update(orderItems)
              .set({
                variantId: item.variantId,
                productNameSnapshot: item.productNameSnapshot,
                variantLabelSnapshot: item.variantLabelSnapshot,
                priceSnapshot: item.priceSnapshot,
                costSnapshot: item.costSnapshot,
                quantity: item.quantity,
                subtotal: item.subtotal,
                position: item.position,
                updatedAt: now,
              })
              .where(
                and(
                  eq(orderItems.id, item.id),
                  eq(orderItems.orderId, id),
                  eq(orderItems.businessId, businessId),
                ),
              );
          }
        }

        const newItems = writeItems.filter((item) => item.id === undefined);
        if (newItems.length > 0) {
          await tx.insert(orderItems).values(itemValues(businessId, id, newItems));
        }
      }

      await tx.insert(auditLogs).values({
        businessId,
        userId: audit.userId,
        action: audit.action,
        entityType: 'ORDER',
        entityId: id,
        metadata: auditMetadata,
      });

      const [detailItems, historyRows, paymentRows] = await Promise.all([
        selectOrderItems(tx, businessId, id),
        tx
          .select()
          .from(orderStatusHistory)
          .where(
            and(eq(orderStatusHistory.orderId, id), eq(orderStatusHistory.businessId, businessId)),
          )
          .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
        tx
          .select()
          .from(payments)
          .where(and(eq(payments.orderId, id), eq(payments.businessId, businessId)))
          .orderBy(asc(payments.paymentDate), asc(payments.createdAt), asc(payments.id)),
      ]);

      return {
        order: toOrder(updated[0]),
        items: detailItems,
        history: historyRows.map(toHistory),
        payments: paymentRows.map(toPayment),
      };
    });
  }

  async changeStatus(
    id: string,
    expectedVersion: number,
    status: OrderStatus,
    history: OrderHistoryWrite,
    stockMoves: OrderStockMove[] = [],
  ): Promise<OrderDetail | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return null;

    return await getDb().transaction(async (tx) => {
      const lockedRows = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.businessId, businessId)))
        .for('update');
      if (lockedRows.length === 0) {
        throw new NotFoundError('Order not found');
      }
      const lockedOrder = lockedRows[0];

      if (!ORDER_TRANSITIONS[lockedOrder.status].includes(status)) {
        throw new InvalidStatusTransitionError(lockedOrder.status, status);
      }
      if (lockedOrder.version !== expectedVersion) {
        throw new OrderChangedError();
      }

      const now = new Date();
      const nextDueAmount = isOrderClosedForPayment(status)
        ? 0
        : lockedOrder.total - lockedOrder.paidAmount;

      const updated = await tx
        .update(orders)
        .set({
          status,
          dueAmount: nextDueAmount,
          version: lockedOrder.version + 1,
          updatedAt: now,
        })
        .where(and(eq(orders.id, id), eq(orders.businessId, businessId)))
        .returning();

      if (updated.length === 0) return null;

      await tx.insert(orderStatusHistory).values({
        businessId,
        orderId: id,
        fromStatus: lockedOrder.status,
        toStatus: status,
        note: history.note,
        changedByUserId: history.changedByUserId,
        changedByName: history.changedByName,
        createdAt: now,
      });

      if (stockMoves.length > 0) {
        await this.applyStockMoves(tx, businessId, id, stockMoves);
      }

      const [detailItems, historyRows, paymentRows] = await Promise.all([
        selectOrderItems(tx, businessId, id),
        tx
          .select()
          .from(orderStatusHistory)
          .where(
            and(eq(orderStatusHistory.orderId, id), eq(orderStatusHistory.businessId, businessId)),
          )
          .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
        tx
          .select()
          .from(payments)
          .where(and(eq(payments.orderId, id), eq(payments.businessId, businessId)))
          .orderBy(asc(payments.paymentDate), asc(payments.createdAt), asc(payments.id)),
      ]);

      return {
        order: toOrder(updated[0]),
        items: detailItems,
        history: historyRows.map(toHistory),
        payments: paymentRows.map(toPayment),
      };
    });
  }

  private async readDetail(row: typeof orders.$inferSelect): Promise<OrderDetail> {
    const businessId = row.businessId;
    const [detailItems, historyRows, paymentRows] = await Promise.all([
      selectOrderItems(getDb(), businessId, row.id),
      getDb()
        .select()
        .from(orderStatusHistory)
        .where(
          and(
            eq(orderStatusHistory.orderId, row.id),
            eq(orderStatusHistory.businessId, businessId),
          ),
        )
        .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
      getDb()
        .select()
        .from(payments)
        .where(and(eq(payments.orderId, row.id), eq(payments.businessId, businessId)))
        .orderBy(asc(payments.paymentDate), asc(payments.createdAt), asc(payments.id)),
    ]);

    return {
      order: toOrder(row),
      items: detailItems,
      history: historyRows.map(toHistory),
      payments: paymentRows.map(toPayment),
    };
  }

  /**
   * Move stock for every line of a confirmed order inside the status
   * transaction. A sale decrements the stocked level; a restoration credits
   * the same level back by the same amount, so a round trip always nets zero.
   * Locks referenced product rows in ascending id order before updating
   * variants or products so concurrent product edits cannot deadlock (AC-11).
   * Applies even when the variant is archived or set aside (AC-4).
   */
  private async applyStockMoves(
    tx: DbTransaction,
    businessId: string,
    orderId: string,
    moves: OrderStockMove[],
  ): Promise<void> {
    const sortedMoves = [...moves].sort((left, right) => {
      const productDiff = left.productId.localeCompare(right.productId);
      if (productDiff !== 0) return productDiff;
      return (left.variantId ?? '').localeCompare(right.variantId ?? '');
    });

    const productIds = Array.from(new Set(sortedMoves.map((move) => move.productId)))
      .filter((productId) => isUuid(productId))
      .sort((left, right) => left.localeCompare(right));

    if (productIds.length > 0) {
      const updatesProductDirectly = sortedMoves.some((move) => move.variantId === null);
      await tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.businessId, businessId), inArray(products.id, productIds)))
        .orderBy(asc(products.id))
        .for(updatesProductDirectly ? 'no key update' : 'share');
    }

    for (const move of sortedMoves) {
      const delta = move.kind === 'sale' ? -move.quantity : move.quantity;

      // Stock lives at exactly one level per product: on the variant when the
      // line names one, otherwise on the product itself. Adjusting both would
      // let a variant product's unused product level drift away from zero.
      if (move.variantId) {
        await tx
          .update(productVariants)
          .set({ stockCount: sql`greatest(${productVariants.stockCount} + ${delta}, 0)` })
          .where(
            and(eq(productVariants.id, move.variantId), eq(productVariants.businessId, businessId)),
          );
      } else {
        await tx
          .update(products)
          .set({
            stockCount: sql`greatest(${products.stockCount} + ${delta}, 0)`,
            updatedAt: sql`now()`,
          })
          .where(and(eq(products.id, move.productId), eq(products.businessId, businessId)));
      }

      await tx.insert(inventoryTransactions).values({
        businessId,
        productId: move.productId,
        type:
          move.kind === 'sale'
            ? InventoryTransactionType.DEDUCTION
            : InventoryTransactionType.RESTORATION,
        quantity: move.quantity,
        orderId,
        reason: move.kind === 'sale' ? 'Order confirmed' : 'Order cancelled or returned',
      });
    }
  }
}
