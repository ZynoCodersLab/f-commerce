import { and, eq, notInArray, or, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { getTenantId } from '../context.js';
import { businesses, orders } from '../schema.js';
import { OrderStatus } from '../../../../domain/entities/order.entity.js';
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

  async getSnapshot({ timeZone, windows }: DashboardSnapshotQuery): Promise<DashboardSnapshot> {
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
            bookedSalesCurrent: sql<string>`coalesce(sum(case when ${inCurrentWindow} then ${orders.total} else 0 end), 0)::bigint`,
            bookedSalesPrevious: sql<string>`coalesce(sum(case when ${inPreviousWindow} then ${orders.total} else 0 end), 0)::bigint`,
            ordersPlacedCurrent: sql<string>`coalesce(sum(case when ${inCurrentWindow} then 1 else 0 end), 0)::bigint`,
            ordersPlacedPrevious: sql<string>`coalesce(sum(case when ${inPreviousWindow} then 1 else 0 end), 0)::bigint`,
          })
          .from(orders)
          .where(
            and(
              eq(orders.businessId, businessId),
              notInArray(orders.status, CLOSED_STATUSES),
              or(inPreviousWindow, inCurrentWindow),
            ),
          );

        return {
          generatedAt,
          headline: {
            bookedSales: {
              current: Number(orderTotalsRow?.bookedSalesCurrent ?? 0),
              previous: Number(orderTotalsRow?.bookedSalesPrevious ?? 0),
            },
            cashCollected: { current: 0, previous: 0 },
            grossProfit: { current: 0, previous: 0 },
            ordersPlaced: {
              current: Number(orderTotalsRow?.ordersPlacedCurrent ?? 0),
              previous: Number(orderTotalsRow?.ordersPlacedPrevious ?? 0),
            },
            zeroCostLineCount: 0,
          },
          orderQueue: { pending: 0, toShip: 0, shipped: 0, overdue: 0 },
          moneyDue: { totalDue: 0, dueOrderCount: 0, refundOwed: 0, refundOwedOrderCount: 0 },
          inventory: { lowStockCount: 0, outOfStockCount: 0, urgent: [] },
          recentOrders: [],
          gettingStarted: { hasAnyOrder: false, hasAnyActiveProduct: false },
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
