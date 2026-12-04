import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_RANGES,
  DashboardErrorCode,
  DashboardMetricSchema,
  DashboardQuerySchema,
  DashboardRangeSchema,
  DashboardSchema,
  DashboardUrgentStockItemSchema,
} from './dashboard.js';
import * as contractsBarrel from './index.js';

describe('dashboard contracts', () => {
  // covers: AC-2
  it('re-exports dashboard schemas and constants from the contracts barrel (AC-2, AC-16)', () => {
    expect(contractsBarrel.DASHBOARD_RANGES).toBe(DASHBOARD_RANGES);
    expect(contractsBarrel.DashboardRangeSchema).toBe(DashboardRangeSchema);
    expect(contractsBarrel.DashboardQuerySchema).toBe(DashboardQuerySchema);
    expect(contractsBarrel.DashboardErrorCode).toBe(DashboardErrorCode);
    expect(contractsBarrel.DashboardMetricSchema).toBe(DashboardMetricSchema);
    expect(contractsBarrel.DashboardUrgentStockItemSchema).toBe(DashboardUrgentStockItemSchema);
    expect(contractsBarrel.DashboardSchema).toBe(DashboardSchema);
  });

  // covers: AC-2
  it('defaults range to today when omitted or undefined and accepts valid ranges (AC-2)', () => {
    expect(DashboardQuerySchema.parse({})).toEqual({ range: 'today' });
    expect(DashboardQuerySchema.parse({ range: undefined })).toEqual({ range: 'today' });
    for (const range of DASHBOARD_RANGES) {
      expect(DashboardQuerySchema.parse({ range })).toEqual({ range });
    }
  });

  // covers: AC-2
  it('rejects unknown, empty, non-string, and duplicate array range values (AC-2)', () => {
    expect(DashboardQuerySchema.safeParse({ range: 'year' }).success).toBe(false);
    expect(DashboardQuerySchema.safeParse({ range: '' }).success).toBe(false);
    expect(DashboardQuerySchema.safeParse({ range: 7 }).success).toBe(false);
    expect(DashboardQuerySchema.safeParse({ range: ['today', '7d'] }).success).toBe(false);
  });

  // covers: AC-2, AC-4, AC-5, AC-9, AC-16
  it('validates a complete dashboard payload including negative cash and gross profit (AC-2, AC-4, AC-5, AC-16)', () => {
    const payload = {
      range: '7d',
      timeZone: 'Asia/Dhaka',
      today: '2026-04-14',
      from: '2026-04-08',
      to: '2026-04-14',
      previousFrom: '2026-04-01',
      previousTo: '2026-04-07',
      generatedAt: '2026-04-14T10:00:00.000Z',
      headline: {
        bookedSales: { current: 12000, previous: 9000 },
        cashCollected: { current: -500, previous: 4000 },
        grossProfit: { current: -200, previous: 1500 },
        ordersPlaced: { current: 5, previous: 3 },
        zeroCostLineCount: 2,
      },
      orderQueue: { pending: 2, toShip: 1, shipped: 1, overdue: 1 },
      moneyDue: { totalDue: 3000, dueOrderCount: 2, refundOwed: 500, refundOwedOrderCount: 1 },
      inventory: {
        lowStockCount: 1,
        outOfStockCount: 1,
        urgent: [
          { id: 'prod-1', name: 'Silk Scarf', stockStatus: 'outOfStock', availableStock: 0 },
          { id: 'prod-2', name: 'Cotton Kurta', stockStatus: 'lowStock', availableStock: 2 },
        ],
      },
      recentOrders: [],
      gettingStarted: { hasAnyOrder: true, hasAnyActiveProduct: true },
    };

    expect(DashboardSchema.parse(payload)).toEqual(payload);
    expect(DashboardErrorCode.DASHBOARD_TIMEOUT).toBe('DASHBOARD_TIMEOUT');
  });

  // covers: AC-9
  it('rejects more than 5 urgent stock items or inStock status in urgent list (AC-9)', () => {
    const base = {
      range: 'today',
      timeZone: 'Asia/Dhaka',
      today: '2026-04-14',
      from: '2026-04-14',
      to: '2026-04-14',
      previousFrom: '2026-04-13',
      previousTo: '2026-04-13',
      generatedAt: '2026-04-14T10:00:00.000Z',
      headline: {
        bookedSales: { current: 0, previous: 0 },
        cashCollected: { current: 0, previous: 0 },
        grossProfit: { current: 0, previous: 0 },
        ordersPlaced: { current: 0, previous: 0 },
        zeroCostLineCount: 0,
      },
      orderQueue: { pending: 0, toShip: 0, shipped: 0, overdue: 0 },
      moneyDue: { totalDue: 0, dueOrderCount: 0, refundOwed: 0, refundOwedOrderCount: 0 },
      inventory: { lowStockCount: 0, outOfStockCount: 0, urgent: [] },
      recentOrders: [],
      gettingStarted: { hasAnyOrder: false, hasAnyActiveProduct: false },
    };

    const sixItems = Array.from({ length: 6 }, (_, index) => ({
      id: `p-${index}`,
      name: `Product ${index}`,
      stockStatus: 'outOfStock',
      availableStock: 0,
    }));

    expect(
      DashboardSchema.safeParse({
        ...base,
        inventory: { lowStockCount: 0, outOfStockCount: 6, urgent: sixItems },
      }).success,
    ).toBe(false);

    expect(
      DashboardSchema.safeParse({
        ...base,
        inventory: {
          lowStockCount: 0,
          outOfStockCount: 0,
          urgent: [{ id: 'p-1', name: 'A', stockStatus: 'inStock', availableStock: 10 }],
        },
      }).success,
    ).toBe(false);
  });

  // covers: AC-2, AC-3, AC-4, AC-5, AC-7, AC-8, AC-9, AC-10
  it('accepts legacy timeZone strings and rejects invalid dates, floats, negative counts, and >5 recent orders', () => {
    const base = {
      range: 'today' as const,
      timeZone: 'US/Eastern',
      today: '2026-04-14',
      from: '2026-04-14',
      to: '2026-04-14',
      previousFrom: '2026-04-13',
      previousTo: '2026-04-13',
      generatedAt: '2026-04-14T10:00:00.000Z',
      headline: {
        bookedSales: { current: 0, previous: 0 },
        cashCollected: { current: 0, previous: 0 },
        grossProfit: { current: 0, previous: 0 },
        ordersPlaced: { current: 0, previous: 0 },
        zeroCostLineCount: 0,
      },
      orderQueue: { pending: 0, toShip: 0, shipped: 0, overdue: 0 },
      moneyDue: { totalDue: 0, dueOrderCount: 0, refundOwed: 0, refundOwedOrderCount: 0 },
      inventory: { lowStockCount: 0, outOfStockCount: 0, urgent: [] },
      recentOrders: [],
      gettingStarted: { hasAnyOrder: false, hasAnyActiveProduct: false },
    };

    expect(DashboardSchema.safeParse(base).success).toBe(true);
    expect(DashboardSchema.safeParse({ ...base, today: '14-04-2026' }).success).toBe(false);
    expect(DashboardSchema.safeParse({ ...base, generatedAt: 'not-a-timestamp' }).success).toBe(
      false,
    );
    expect(
      DashboardSchema.safeParse({
        ...base,
        headline: { ...base.headline, bookedSales: { current: 10.5, previous: 0 } },
      }).success,
    ).toBe(false);
    expect(
      DashboardSchema.safeParse({
        ...base,
        headline: { ...base.headline, zeroCostLineCount: -1 },
      }).success,
    ).toBe(false);
    expect(
      DashboardSchema.safeParse({
        ...base,
        orderQueue: { ...base.orderQueue, overdue: -1 },
      }).success,
    ).toBe(false);
    expect(
      DashboardSchema.safeParse({
        ...base,
        moneyDue: { ...base.moneyDue, totalDue: -5 },
      }).success,
    ).toBe(false);

    const sixOrders = Array.from({ length: 6 }, (_, index) => ({
      id: `00000000-0000-0000-0000-00000000000${index + 1}`,
      orderNumber: `ORD-000${index + 1}`,
      status: 'PENDING' as const,
      customerName: 'Buyer',
      total: 100,
      paidAmount: 0,
      dueAmount: 100,
      paymentStatus: 'UNPAID' as const,
      refundOwed: 0,
      source: 'FACEBOOK' as const,
      deliveryDeadline: null,
      itemCount: 1,
      createdAt: '2026-04-14T10:00:00.000Z',
      updatedAt: '2026-04-14T10:00:00.000Z',
    }));

    expect(
      DashboardSchema.safeParse({ ...base, recentOrders: sixOrders.slice(0, 5) }).success,
    ).toBe(true);
    expect(DashboardSchema.safeParse({ ...base, recentOrders: sixOrders }).success).toBe(false);
  });
});
