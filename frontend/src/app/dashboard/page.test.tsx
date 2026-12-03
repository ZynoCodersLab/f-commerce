import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test-utils/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardDto } from '@f-commerce/contracts';

import { ThemeBoundary } from '@/components/theme/theme';
import { setAuth } from '@/lib/auth-client';

const replaceMock = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ replace: (...args: unknown[]) => replaceMock(...args) }),
  useSearchParams: () => currentSearchParams,
}));

import DashboardPage from './page';

function makeDashboard(overrides: Partial<DashboardDto> = {}): DashboardDto {
  return {
    range: 'today',
    timeZone: 'Asia/Dhaka',
    today: '2026-04-14',
    from: '2026-04-14',
    to: '2026-04-14',
    previousFrom: '2026-04-13',
    previousTo: '2026-04-13',
    generatedAt: '2026-04-14T10:00:00.000Z',
    headline: {
      bookedSales: { current: 14500, previous: 10000 },
      cashCollected: { current: 8200, previous: 7000 },
      grossProfit: { current: 4100, previous: 3500 },
      ordersPlaced: { current: 6, previous: 4 },
      zeroCostLineCount: 0,
    },
    orderQueue: { pending: 2, toShip: 1, shipped: 1, overdue: 0 },
    moneyDue: { totalDue: 6300, dueOrderCount: 3, refundOwed: 0, refundOwedOrderCount: 0 },
    inventory: { lowStockCount: 1, outOfStockCount: 0, urgent: [] },
    recentOrders: [],
    gettingStarted: { hasAnyOrder: true, hasAnyActiveProduct: true },
    ...overrides,
  };
}

function mockDashboardFetch(payload: DashboardDto = makeDashboard()) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.startsWith('/api/business/me')) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            name: 'Dhaka Loom',
            currency: 'BDT',
            timezone: 'Asia/Dhaka',
            logoUrl: null,
            role: 'OWNER',
          },
          message: 'Business profile retrieved',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('/api/dashboard')) {
      return new Response(
        JSON.stringify({
          success: true,
          data: payload,
          message: 'Dashboard retrieved',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ error: 'NOT_FOUND' }), { status: 404 });
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('DashboardPage', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    currentSearchParams = new URLSearchParams();
    setAuth({ accessToken: 'tok', businessId: 'biz-1' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the live dashboard shell with current nav link and no sample copy', async () => {
    mockDashboardFetch();
    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    expect(screen.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible();
    expect(screen.queryByText(/keep today moving/i)).toBeNull();
    expect(screen.queryByText(/nusrat jahan/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /view reports/i })).toBeNull();

    await waitFor(() => {
      expect(screen.getByText('14,500 BDT')).toBeVisible();
    });
    expect(screen.getAllByText('8,200 BDT').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('4,100 BDT')).toBeVisible();
    expect(screen.getByText('before expenses')).toBeVisible();
    expect(screen.getByText('+45% vs yesterday')).toBeVisible();
    expect(screen.getByText('6')).toBeVisible();

    const dashboardLinks = screen.getAllByRole('link', { name: /dashboard/i });
    expect(dashboardLinks.length).toBeGreaterThan(0);
    for (const link of dashboardLinks) {
      expect(link).toHaveAttribute('aria-current', 'page');
    }
  });

  it('normalizes ?range=today and unknown ?range while preserving unrelated params', async () => {
    currentSearchParams = new URLSearchParams('range=year&utm=test');
    mockDashboardFetch();

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard?utm=test');
    });
  });

  it('syncs selected range to the URL and removes range when switching back to Today', async () => {
    currentSearchParams = new URLSearchParams('foo=1');
    mockDashboardFetch();
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('14,500 BDT')).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(replaceMock).toHaveBeenCalledWith('/dashboard?foo=1&range=7d');

    await user.click(screen.getByRole('button', { name: 'This month' }));
    expect(replaceMock).toHaveBeenCalledWith('/dashboard?foo=1&range=month');

    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(replaceMock).toHaveBeenCalledWith('/dashboard?foo=1');
  });

  it('exposes the settings link through the more sheet', async () => {
    mockDashboardFetch();
    const user = userEvent.setup();
    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getAllByRole('button', { name: /more/i })[0]);
    const settings = screen.getByRole('link', { name: /settings/i });
    expect(settings).toHaveAttribute('href', '/settings');
  });

  it('shows the zero cost warning on Gross profit when sold items have zero cost', async () => {
    mockDashboardFetch(
      makeDashboard({
        headline: {
          bookedSales: { current: 5000, previous: 5000 },
          cashCollected: { current: -400, previous: 0 },
          grossProfit: { current: 2500, previous: 0 },
          ordersPlaced: { current: 2, previous: 2 },
          zeroCostLineCount: 1,
        },
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(
        screen.getByText('1 sold item has no cost set, so profit may be overstated'),
      ).toBeVisible();
    });
    expect(screen.getAllByText('-400 BDT').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Down from 0')).toBeVisible();
    expect(screen.getByText('New')).toBeVisible();
    expect(screen.getAllByText('No change').length).toBe(2);
  });

  it('renders order queue, money due, urgent stock alerts, and recent orders with section links', async () => {
    mockDashboardFetch(
      makeDashboard({
        orderQueue: { pending: 3, toShip: 2, shipped: 4, overdue: 1 },
        moneyDue: {
          totalDue: 6300,
          dueOrderCount: 3,
          refundOwed: 900,
          refundOwedOrderCount: 1,
        },
        inventory: {
          lowStockCount: 1,
          outOfStockCount: 1,
          urgent: [
            { id: 'prod-1', name: 'Silk Scarf', stockStatus: 'outOfStock', availableStock: 0 },
            { id: 'prod-2', name: 'Cotton Kurta', stockStatus: 'lowStock', availableStock: 2 },
          ],
        },
        recentOrders: [
          {
            id: 'ord-1',
            orderNumber: 'ORD-0042',
            status: 'CONFIRMED',
            customerName: 'Amina Rahman',
            total: 3200,
            paidAmount: 1500,
            dueAmount: 1700,
            refundOwed: 0,
            paymentStatus: 'PARTIAL',
            source: 'FACEBOOK',
            deliveryDeadline: '2026-04-16',
            itemCount: 2,
            createdAt: '2026-04-14T08:30:00.000Z',
            updatedAt: '2026-04-14T08:30:00.000Z',
          },
        ],
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Order queue', level: 3 })).toBeVisible();
    });
    expect(screen.getByRole('heading', { name: 'Money due', level: 3 })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Stock', level: 3 })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recent orders', level: 3 })).toBeVisible();

    expect(screen.getByText('6,300 BDT')).toBeVisible();
    expect(screen.getByText('3 orders with money due')).toBeVisible();
    expect(screen.getByText('900 BDT')).toBeVisible();
    expect(screen.getByText('1 order to refund')).toBeVisible();

    const scarfLink = screen.getByRole('link', { name: /silk scarf/i });
    expect(scarfLink).toHaveAttribute('href', '/products/prod-1');
    expect(screen.getByText('0 left')).toBeVisible();

    const orderLinks = screen.getAllByRole('link', { name: 'ORD-0042' });
    expect(orderLinks.length).toBeGreaterThan(0);
    expect(orderLinks[0]).toHaveAttribute('href', '/orders/ord-1');
    expect(screen.getAllByText('Amina Rahman').length).toBeGreaterThan(0);

    expect(screen.getAllByRole('link', { name: /open orders/i }).length).toBe(3);
    expect(screen.getByRole('link', { name: /view payments/i })).toHaveAttribute(
      'href',
      '/payments',
    );
    expect(screen.getByRole('link', { name: /review stock/i })).toHaveAttribute(
      'href',
      '/products',
    );
  });

  it('shows empty states when stock has no alerts and there are no orders yet', async () => {
    mockDashboardFetch(
      makeDashboard({
        inventory: { lowStockCount: 0, outOfStockCount: 0, urgent: [] },
        recentOrders: [],
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('No stock alerts')).toBeVisible();
    });
    expect(screen.getByText('No orders yet')).toBeVisible();
  });
});
