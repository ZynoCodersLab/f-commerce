import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_RANGES,
  DashboardErrorCode,
  DashboardQuerySchema,
  DashboardSchema,
} from './dashboard.js';

describe('dashboard contracts', () => {
  it('defaults range to today when omitted and accepts valid ranges', () => {
    expect(DashboardQuerySchema.parse({})).toEqual({ range: 'today' });
    for (const range of DASHBOARD_RANGES) {
      expect(DashboardQuerySchema.parse({ range })).toEqual({ range });
    }
  });

  it('rejects unknown, empty, and duplicate array range values', () => {
    expect(DashboardQuerySchema.safeParse({ range: 'year' }).success).toBe(false);
    expect(DashboardQuerySchema.safeParse({ range: '' }).success).toBe(false);
    expect(DashboardQuerySchema.safeParse({ range: ['today', '7d'] }).success).toBe(false);
  });

  it('validates a complete dashboard payload including negative cash and gross profit', () => {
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

  it('rejects more than 5 urgent stock items or inStock status in urgent list', () => {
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
});
