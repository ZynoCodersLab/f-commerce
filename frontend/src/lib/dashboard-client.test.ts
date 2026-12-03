import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardErrorCode, type DashboardDto } from '@f-commerce/contracts';
import { setAuth } from './auth-client';
import { DashboardApiError, fetchDashboard } from './dashboard-client';

function sampleDashboard(): DashboardDto {
  return {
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
      cashCollected: { current: 8000, previous: 7000 },
      grossProfit: { current: 4000, previous: 3000 },
      ordersPlaced: { current: 4, previous: 3 },
      zeroCostLineCount: 0,
    },
    orderQueue: { pending: 1, toShip: 1, shipped: 1, overdue: 0 },
    moneyDue: { totalDue: 4000, dueOrderCount: 2, refundOwed: 0, refundOwedOrderCount: 0 },
    inventory: { lowStockCount: 0, outOfStockCount: 0, urgent: [] },
    recentOrders: [],
    gettingStarted: { hasAnyOrder: true, hasAnyActiveProduct: true },
  };
}

describe('dashboard-client', () => {
  beforeEach(() => {
    setAuth({ accessToken: 'tok', businessId: 'biz-1' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches and parses a valid dashboard snapshot', async () => {
    const expected = sampleDashboard();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ success: true, data: expected, message: 'ok' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    await expect(fetchDashboard('7d')).resolves.toEqual(expected);
  });

  it('throws DashboardApiError on 503 DASHBOARD_TIMEOUT and unhandled 401 when refresh is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: DashboardErrorCode.DASHBOARD_TIMEOUT,
              message: 'Dashboard took too long to load.',
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 503,
      code: DashboardErrorCode.DASHBOARD_TIMEOUT,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/auth/refresh')) {
          throw new Error('offline');
        }
        return new Response(JSON.stringify({ error: 'UNAUTHORIZED', message: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 401,
    });
  });

  it('maps client TimeoutError to DASHBOARD_TIMEOUT and rejects malformed payloads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('Request timed out', 'TimeoutError');
      }),
    );

    await expect(fetchDashboard('month')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 503,
      code: DashboardErrorCode.DASHBOARD_TIMEOUT,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ success: true, data: { broken: true } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    await expect(fetchDashboard('today')).rejects.toBeInstanceOf(DashboardApiError);
  });
});
