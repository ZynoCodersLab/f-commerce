import { z } from 'zod';
import { IsoDateSchema, IsoDateTimeSchema } from './datetime.js';
import { OrderSummarySchema } from './order.js';

export const DASHBOARD_RANGES = ['today', '7d', 'month'] as const;
export const DashboardRangeSchema = z.enum(DASHBOARD_RANGES);

export const DashboardQuerySchema = z.object({
  range: DashboardRangeSchema.default('today'),
});

export const DashboardErrorCode = {
  DASHBOARD_TIMEOUT: 'DASHBOARD_TIMEOUT',
} as const;

const Count = z.number().int().min(0);

export const DashboardMetricSchema = z.object({
  current: z.number().int(),
  previous: z.number().int(),
});

export const DashboardUrgentStockItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  stockStatus: z.enum(['lowStock', 'outOfStock']),
  availableStock: z.number().int(),
});

export const DashboardSchema = z.object({
  range: DashboardRangeSchema,
  // Presence check only so a response schema can still read a legacy or fallback zone value.
  timeZone: z.string(),
  today: IsoDateSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
  previousFrom: IsoDateSchema,
  previousTo: IsoDateSchema,
  generatedAt: IsoDateTimeSchema,
  headline: z.object({
    bookedSales: DashboardMetricSchema,
    cashCollected: DashboardMetricSchema,
    grossProfit: DashboardMetricSchema,
    ordersPlaced: DashboardMetricSchema,
    zeroCostLineCount: Count,
  }),
  orderQueue: z.object({
    pending: Count,
    toShip: Count,
    shipped: Count,
    overdue: Count,
  }),
  moneyDue: z.object({
    totalDue: Count,
    dueOrderCount: Count,
    refundOwed: Count,
    refundOwedOrderCount: Count,
  }),
  inventory: z.object({
    lowStockCount: Count,
    outOfStockCount: Count,
    urgent: z.array(DashboardUrgentStockItemSchema).max(5),
  }),
  recentOrders: z.array(OrderSummarySchema).max(5),
  gettingStarted: z.object({
    hasAnyOrder: z.boolean(),
    hasAnyActiveProduct: z.boolean(),
  }),
});

export type DashboardRange = z.infer<typeof DashboardRangeSchema>;
export type DashboardQuery = z.infer<typeof DashboardQuerySchema>;
export type DashboardMetricDto = z.infer<typeof DashboardMetricSchema>;
export type DashboardUrgentStockItemDto = z.infer<typeof DashboardUrgentStockItemSchema>;
export type DashboardDto = z.infer<typeof DashboardSchema>;
