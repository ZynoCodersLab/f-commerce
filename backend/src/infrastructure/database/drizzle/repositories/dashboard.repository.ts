import { and, asc, desc, eq, isNull, notInArray, or, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { getTenantId } from '../context.js';
import { businesses, orderItems, orders, payments, productVariants, products } from '../schema.js';
import { activeVariantExists, stockStatusCondition } from '../stock-status-sql.js';
import { ORDER_ITEM_COUNT, toSummary } from './order.repository.js';
import { OrderStatus } from '../../../../domain/entities/order.entity.js';
import { StockStatus } from '../../../../domain/entities/product.entity.js';
import { NotFoundError } from '../../../../domain/errors.js';
import { isUuid } from '../../../../domain/uuid.js';
import type {
  DashboardBusinessZone,
  DashboardSnapshot,
  DashboardSnapshotQuery,
  IDashboardRepository,
} from '../../../../application/ports/dashboard.repository.js';

const CLOSED_STATUSES: OrderStatus[] = [OrderStatus.CANCELLED, OrderStatus.RETURNED];

export class DrizzleDashboardRepository implements IDashboardRepository {
  async findBusinessTimeZone(): Promise<DashboardBusinessZone | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(businessId)) return null;

    const rows = await getDb()
      .select({ id: businesses.id, timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);

    if (rows.length === 0) return null;
    return {
      businessId: rows[0].id,
      timezone: rows[0].timezone ?? null,
    };
  }

  async getSnapshot({
    timeZone,
    today,
    windows,
  }: DashboardSnapshotQuery): Promise<DashboardSnapshot> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(businessId)) {
      throw new NotFoundError('Business not found');
    }

    return getDb().transaction(
      async (tx) => {
        const generatedAt = new Date().toISOString();
        await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);

        const currentStart = sql`(${windows.from}::date)::timestamp AT TIME ZONE ${timeZone}`;
        const currentEnd = sql`((${windows.to}::date) + 1)::timestamp AT TIME ZONE ${timeZone}`;
        const previousStart = sql`(${windows.previousFrom}::date)::timestamp AT TIME ZONE ${timeZone}`;
        const previousEnd = sql`((${windows.previousTo}::date) + 1)::timestamp AT TIME ZONE ${timeZone}`;

        const inCurrentWindow = sql`${orders.createdAt} >= ${currentStart} AND ${orders.createdAt} < ${currentEnd}`;
        const inPreviousWindow = sql`${orders.createdAt} >= ${previousStart} AND ${orders.createdAt} < ${previousEnd}`;

        const [orderTotalsRow] = await tx
          .select({
            bookedSalesCurrent: sql<string>`coalesce(sum(case when ${inCurrentWindow} then ${orders.total}::bigint else 0 end), 0)::bigint`,
            bookedSalesPrevious: sql<string>`coalesce(sum(case when ${inPreviousWindow} then ${orders.total}::bigint else 0 end), 0)::bigint`,
            ordersPlacedCurrent: sql<string>`coalesce(sum(case when ${inCurrentWindow} then 1 else 0 end), 0)::bigint`,
            ordersPlacedPrevious: sql<string>`coalesce(sum(case when ${inPreviousWindow} then 1 else 0 end), 0)::bigint`,
            netRevenueCurrent: sql<string>`coalesce(sum(case when ${inCurrentWindow} then (${orders.subtotal}::bigint - ${orders.discount}::bigint) else 0 end), 0)::bigint`,
            netRevenuePrevious: sql<string>`coalesce(sum(case when ${inPreviousWindow} then (${orders.subtotal}::bigint - ${orders.discount}::bigint) else 0 end), 0)::bigint`,
          })
          .from(orders)
          .where(
            and(
              eq(orders.businessId, businessId),
              notInArray(orders.status, CLOSED_STATUSES),
              or(inPreviousWindow, inCurrentWindow),
            ),
          );

        // Aggregate order items in a separate query so multi-line orders never
        // fan out or multiply order-level totals above.
        const [itemCostRow] = await tx
          .select({
            costCurrent: sql<string>`coalesce(sum(case when ${inCurrentWindow} then (${orderItems.costSnapshot}::bigint * ${orderItems.quantity}::bigint) else 0 end), 0)::bigint`,
            costPrevious: sql<string>`coalesce(sum(case when ${inPreviousWindow} then (${orderItems.costSnapshot}::bigint * ${orderItems.quantity}::bigint) else 0 end), 0)::bigint`,
            zeroCostLineCount: sql<string>`coalesce(sum(case when ${inCurrentWindow} and ${orderItems.costSnapshot} = 0 then 1 else 0 end), 0)::bigint`,
          })
          .from(orderItems)
          .innerJoin(
            orders,
            and(eq(orders.id, orderItems.orderId), eq(orders.businessId, orderItems.businessId)),
          )
          .where(
            and(
              eq(orders.businessId, businessId),
              eq(orderItems.businessId, businessId),
              notInArray(orders.status, CLOSED_STATUSES),
              or(inPreviousWindow, inCurrentWindow),
            ),
          );

        const inCurrentPayment = sql`${payments.paymentDate} >= ${windows.from} AND ${payments.paymentDate} <= ${windows.to}`;
        const inPreviousPayment = sql`${payments.paymentDate} >= ${windows.previousFrom} AND ${payments.paymentDate} <= ${windows.previousTo}`;

        const [cashRow] = await tx
          .select({
            current: sql<string>`coalesce(sum(case when ${inCurrentPayment} then case when ${payments.kind} = 'PAYMENT' then ${payments.amount}::bigint when ${payments.kind} = 'REFUND' then -(${payments.amount}::bigint) else 0 end else 0 end), 0)::bigint`,
            previous: sql<string>`coalesce(sum(case when ${inPreviousPayment} then case when ${payments.kind} = 'PAYMENT' then ${payments.amount}::bigint when ${payments.kind} = 'REFUND' then -(${payments.amount}::bigint) else 0 end else 0 end), 0)::bigint`,
          })
          .from(payments)
          .where(
            and(
              eq(payments.businessId, businessId),
              isNull(payments.voidedAt),
              or(inPreviousPayment, inCurrentPayment),
            ),
          );

        // Live operational order queue and money due totals (ignore the date window).
        const [liveOrderRow] = await tx
          .select({
            pending: sql<string>`coalesce(sum(case when ${orders.status} = 'PENDING' then 1 else 0 end), 0)::bigint`,
            toShip: sql<string>`coalesce(sum(case when ${orders.status} in ('CONFIRMED', 'PROCESSING') then 1 else 0 end), 0)::bigint`,
            shipped: sql<string>`coalesce(sum(case when ${orders.status} = 'SHIPPED' then 1 else 0 end), 0)::bigint`,
            overdue: sql<string>`coalesce(sum(case when ${orders.deliveryDeadline} is not null and ${orders.deliveryDeadline} < ${today} and ${orders.status} in ('PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED') then 1 else 0 end), 0)::bigint`,
            totalDue: sql<string>`coalesce(sum(case when ${orders.status} not in ('CANCELLED', 'RETURNED') and ${orders.dueAmount} > 0 then ${orders.dueAmount}::bigint else 0 end), 0)::bigint`,
            dueOrderCount: sql<string>`coalesce(sum(case when ${orders.status} not in ('CANCELLED', 'RETURNED') and ${orders.dueAmount} > 0 then 1 else 0 end), 0)::bigint`,
            refundOwed: sql<string>`coalesce(sum(case when ${orders.status} in ('CANCELLED', 'RETURNED') and ${orders.paidAmount} > 0 then ${orders.paidAmount}::bigint else 0 end), 0)::bigint`,
            refundOwedOrderCount: sql<string>`coalesce(sum(case when ${orders.status} in ('CANCELLED', 'RETURNED') and ${orders.paidAmount} > 0 then 1 else 0 end), 0)::bigint`,
          })
          .from(orders)
          .where(eq(orders.businessId, businessId));

        // Stock alert counts and top 5 urgent non-archived products using the shared SQL rule.
        const outOfStockCond = stockStatusCondition(StockStatus.OUT_OF_STOCK, businessId);
        const lowStockCond = stockStatusCondition(StockStatus.LOW_STOCK, businessId);
        const hasActiveVariants = activeVariantExists(businessId);
        const availableStockExpr = sql<string>`(case when ${hasActiveVariants} then coalesce((select sum(${productVariants.stockCount})::bigint from ${productVariants} where ${productVariants.businessId} = ${businessId} and ${productVariants.productId} = ${products.id} and ${productVariants.archivedAt} is null), 0)::bigint else ${products.stockCount}::bigint end)`;

        const [stockCountsRow] = await tx
          .select({
            outOfStockCount: sql<string>`coalesce(sum(case when ${outOfStockCond} then 1 else 0 end), 0)::bigint`,
            lowStockCount: sql<string>`coalesce(sum(case when ${lowStockCond} then 1 else 0 end), 0)::bigint`,
          })
          .from(products)
          .where(and(eq(products.businessId, businessId), eq(products.isArchived, false)));

        const urgentStockRows = await tx
          .select({
            id: products.id,
            name: products.name,
            isOutOfStock: sql<boolean>`${outOfStockCond}`,
            availableStock: availableStockExpr,
          })
          .from(products)
          .where(
            and(
              eq(products.businessId, businessId),
              eq(products.isArchived, false),
              or(outOfStockCond, lowStockCond),
            ),
          )
          .orderBy(
            sql`case when ${outOfStockCond} then 0 else 1 end asc`,
            sql`${availableStockExpr} asc`,
            sql`lower(${products.name}) asc`,
            asc(products.id),
          )
          .limit(5);

        const recentOrderRows = await tx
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
          .where(eq(orders.businessId, businessId))
          .orderBy(desc(orders.createdAt), desc(orders.id))
          .limit(5);

        const [gettingStartedRow] = await tx
          .select({
            hasAnyOrder: sql<boolean>`exists (select 1 from ${orders} where ${orders.businessId} = ${businessId})`,
            hasAnyActiveProduct: sql<boolean>`exists (select 1 from ${products} where ${products.businessId} = ${businessId} and ${products.isArchived} = false)`,
          })
          .from(businesses)
          .where(eq(businesses.id, businessId))
          .limit(1);

        const netRevenueCurrent = Number(orderTotalsRow?.netRevenueCurrent ?? 0);
        const netRevenuePrevious = Number(orderTotalsRow?.netRevenuePrevious ?? 0);
        const costCurrent = Number(itemCostRow?.costCurrent ?? 0);
        const costPrevious = Number(itemCostRow?.costPrevious ?? 0);

        return {
          generatedAt,
          headline: {
            bookedSales: {
              current: Number(orderTotalsRow?.bookedSalesCurrent ?? 0),
              previous: Number(orderTotalsRow?.bookedSalesPrevious ?? 0),
            },
            cashCollected: {
              current: Number(cashRow?.current ?? 0),
              previous: Number(cashRow?.previous ?? 0),
            },
            grossProfit: {
              current: netRevenueCurrent - costCurrent,
              previous: netRevenuePrevious - costPrevious,
            },
            ordersPlaced: {
              current: Number(orderTotalsRow?.ordersPlacedCurrent ?? 0),
              previous: Number(orderTotalsRow?.ordersPlacedPrevious ?? 0),
            },
            zeroCostLineCount: Number(itemCostRow?.zeroCostLineCount ?? 0),
          },
          orderQueue: {
            pending: Number(liveOrderRow?.pending ?? 0),
            toShip: Number(liveOrderRow?.toShip ?? 0),
            shipped: Number(liveOrderRow?.shipped ?? 0),
            overdue: Number(liveOrderRow?.overdue ?? 0),
          },
          moneyDue: {
            totalDue: Number(liveOrderRow?.totalDue ?? 0),
            dueOrderCount: Number(liveOrderRow?.dueOrderCount ?? 0),
            refundOwed: Number(liveOrderRow?.refundOwed ?? 0),
            refundOwedOrderCount: Number(liveOrderRow?.refundOwedOrderCount ?? 0),
          },
          inventory: {
            lowStockCount: Number(stockCountsRow?.lowStockCount ?? 0),
            outOfStockCount: Number(stockCountsRow?.outOfStockCount ?? 0),
            urgent: urgentStockRows.map((row) => ({
              id: row.id,
              name: row.name,
              stockStatus: row.isOutOfStock ? ('outOfStock' as const) : ('lowStock' as const),
              availableStock: Number(row.availableStock),
            })),
          },
          recentOrders: recentOrderRows.map(toSummary),
          gettingStarted: {
            hasAnyOrder: Boolean(gettingStartedRow?.hasAnyOrder),
            hasAnyActiveProduct: Boolean(gettingStartedRow?.hasAnyActiveProduct),
          },
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
