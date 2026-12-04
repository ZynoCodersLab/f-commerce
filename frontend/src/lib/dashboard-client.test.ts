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

  // covers: AC-2, AC-15
  it('fetches the encoded range URL and parses wrapped or direct dashboard snapshots (AC-2, AC-15)', async () => {
    const expected = sampleDashboard();
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ success: true, data: expected, message: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchDashboard('7d')).resolves.toEqual(expected);
    expect(requestedUrls[0]).toBe('/api/dashboard?range=7d');

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify(expected), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    await expect(fetchDashboard('7d')).resolves.toEqual(expected);
  });

  // covers: AC-15, AC-16
  it('throws DashboardApiError on 503 DASHBOARD_TIMEOUT and unhandled 401 when refresh is unreachable (AC-15, AC-16)', async () => {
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

  // covers: AC-15
  it('maps client TimeoutError to DASHBOARD_TIMEOUT and rejects malformed payloads (AC-15)', async () => {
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

  // covers: AC-15
  it('maps network errors, non-JSON error responses, fallback timeout messages, and non-JSON 200 bodies (AC-15)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 0,
      message: 'Could not reach the server. Please try again.',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('upstream gateway error', {
            status: 502,
            headers: { 'Content-Type': 'text/plain' },
          }),
      ),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 502,
      message: 'Could not load dashboard metrics.',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: DashboardErrorCode.DASHBOARD_TIMEOUT }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 503,
      code: DashboardErrorCode.DASHBOARD_TIMEOUT,
      message: 'Dashboard took too long to load. Please try again.',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'FORBIDDEN', message: 'Access denied' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Access denied',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html>not json</html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
      ),
    );

    await expect(fetchDashboard('today')).rejects.toMatchObject({
      name: DashboardApiError.name,
      status: 200,
      message: 'Received an unexpected dashboard response.',
    });
  });
});
