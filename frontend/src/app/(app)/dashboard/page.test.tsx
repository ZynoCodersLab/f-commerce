import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test-utils/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardDto } from '@f-commerce/contracts';

import { BusinessSettingsProvider } from '@/components/business/business-settings-provider';
import { ThemeBoundary } from '@/components/theme/theme';
import { clearAuth, setAuth } from '@/lib/auth-client';
import { formatDateTime } from '@/lib/catalog-format';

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

  // covers: AC-1, AC-3, AC-4, AC-5, AC-6, AC-19
  it('renders the live dashboard shell with current nav link and no sample copy (AC-1, AC-3..AC-6, AC-19)', async () => {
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

  // covers: AC-13
  it('normalizes ?range=today and unknown ?range while preserving unrelated params (AC-13)', async () => {
    currentSearchParams = new URLSearchParams('range=year&utm=test');
    mockDashboardFetch();

    const { unmount } = render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard?utm=test');
    });
    unmount();

    replaceMock.mockReset();
    currentSearchParams = new URLSearchParams('range=today&utm=launch');
    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard?utm=launch');
    });
  });

  // covers: AC-13
  it('syncs selected range to the URL and removes range when switching back to Today (AC-13)', async () => {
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

  // covers: AC-1
  it('exposes the settings link through the more sheet (AC-1)', async () => {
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

  // covers: AC-5, AC-6
  it('shows the zero cost warning on Gross profit when sold items have zero cost (AC-5, AC-6)', async () => {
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

  // covers: AC-7, AC-8, AC-9, AC-10
  it('renders order queue, money due, urgent stock alerts, and recent orders with section links (AC-7..AC-10)', async () => {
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

  // covers: AC-11
  it('shows empty states when stock has no alerts and there are no orders yet (AC-11)', async () => {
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

  // covers: AC-11, AC-12, AC-19
  it('renders the three quick actions and shows Getting started above headline cards for a new business (AC-11, AC-12, AC-19)', async () => {
    mockDashboardFetch(
      makeDashboard({
        headline: {
          bookedSales: { current: 0, previous: 0 },
          cashCollected: { current: 0, previous: 0 },
          grossProfit: { current: 0, previous: 0 },
          ordersPlaced: { current: 0, previous: 0 },
          zeroCostLineCount: 0,
        },
        gettingStarted: { hasAnyOrder: false, hasAnyActiveProduct: false },
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Getting started', level: 3 })).toBeVisible();
    });

    // Header quick actions (AC-12)
    const quickActions = screen.getByRole('group', { name: 'Quick actions' });
    expect(quickActions.querySelector('a[href="/orders/new"]')).not.toBeNull();
    expect(quickActions.querySelector('a[href="/products?new=1"]')).not.toBeNull();
    expect(quickActions.querySelector('a[href="/customers?new=1"]')).not.toBeNull();

    // Getting started links (AC-11)
    expect(screen.getByRole('link', { name: /add your first product/i })).toHaveAttribute(
      'href',
      '/products?new=1',
    );
    expect(screen.getByRole('link', { name: /create your first order/i })).toHaveAttribute(
      'href',
      '/orders/new',
    );

    // Heading hierarchy & exact DOM order (AC-19)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible();
    const h3Headings = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent);
    expect(h3Headings).toEqual([
      'Getting started',
      'Summary',
      'Order queue',
      'Money due',
      'Stock',
      'Recent orders',
    ]);
  });

  // covers: AC-11
  it('marks Add your first product done once an active product exists while orders are still zero (AC-11)', async () => {
    mockDashboardFetch(
      makeDashboard({
        gettingStarted: { hasAnyOrder: false, hasAnyActiveProduct: true },
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('Done')).toBeVisible();
    });
    expect(screen.queryByRole('link', { name: /add your first product/i })).toBeNull();
    expect(screen.getByRole('link', { name: /create your first order/i })).toBeVisible();
  });

  // covers: AC-14, AC-15
  it('shows full ErrorState with Retry on failed first load and does not auto retry on focus (AC-14, AC-15)', async () => {
    let dashboardCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/dashboard')) {
          dashboardCalls += 1;
          return new Response(
            JSON.stringify({
              error: 'DASHBOARD_TIMEOUT',
              message: 'Dashboard took too long to load.',
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Dashboard took too long to load.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(dashboardCalls).toBe(1);

    fireEvent.focus(window);
    expect(dashboardCalls).toBe(1);
  });

  // covers: AC-15
  it('keeps last good numbers and shows role=status warning on failed later refresh (AC-15)', async () => {
    let dashboardCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/dashboard')) {
          dashboardCalls += 1;
          if (dashboardCalls === 1) {
            return new Response(
              JSON.stringify({ success: true, data: makeDashboard(), message: 'ok' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({ error: 'DASHBOARD_TIMEOUT', message: 'Timed out' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    const user = userEvent.setup();
    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('14,500 BDT')).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    await waitFor(() => {
      expect(screen.getByText(/could not refresh/i)).toBeVisible();
    });
    const notice = screen.getByText(/could not refresh/i).closest('[role="status"]');
    expect(notice).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('14,500 BDT')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  // covers: AC-14
  it('throttles focus and visibility reloads to 60s and deduplicates simultaneous events (AC-14)', async () => {
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    let dashboardCalls = 0;
    let resolveSecond!: (response: Response) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.startsWith('/api/dashboard')) {
          dashboardCalls += 1;
          if (dashboardCalls === 1) {
            return Promise.resolve(
              new Response(
                JSON.stringify({ success: true, data: makeDashboard(), message: 'ok' }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          return new Promise<Response>((resolve) => {
            resolveSecond = resolve;
          });
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    try {
      render(
        <ThemeBoundary>
          <DashboardPage />
        </ThemeBoundary>,
      );

      await waitFor(() => {
        expect(screen.getByText('Updated just now')).toBeVisible();
      });
      expect(dashboardCalls).toBe(1);

      // Within 60s: focus does not reload
      now += 30_000;
      fireEvent.focus(window);
      expect(dashboardCalls).toBe(1);

      // After 60s: simultaneous visibilitychange + focus fires only ONE request
      now += 35_000;
      document.dispatchEvent(new Event('visibilitychange'));
      fireEvent.focus(window);
      expect(dashboardCalls).toBe(2);

      resolveSecond(
        new Response(JSON.stringify({ success: true, data: makeDashboard(), message: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Refresh' })).not.toBeDisabled();
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  // covers: AC-14
  it('clears previous business numbers immediately to skeletons when switching businessId (AC-14)', async () => {
    let resolveBiz2!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        const biz = headers.get('x-business-id');
        if (url.startsWith('/api/business/me')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: {
                  name: biz === 'biz-2' ? 'Shop Two' : 'Shop One',
                  currency: 'BDT',
                  timezone: 'Asia/Dhaka',
                  logoUrl: null,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.startsWith('/api/dashboard')) {
          if (biz === 'biz-1') {
            return Promise.resolve(
              new Response(
                JSON.stringify({ success: true, data: makeDashboard(), message: 'ok' }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          return new Promise<Response>((resolve) => {
            resolveBiz2 = resolve;
          });
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('14,500 BDT')).toBeVisible();
    });

    act(() => {
      setAuth({ accessToken: 'tok', businessId: 'biz-2' });
    });

    expect(screen.queryByText('14,500 BDT')).toBeNull();

    resolveBiz2(
      new Response(
        JSON.stringify({
          success: true,
          data: makeDashboard({
            headline: {
              bookedSales: { current: 99000, previous: 0 },
              cashCollected: { current: 0, previous: 0 },
              grossProfit: { current: 0, previous: 0 },
              ordersPlaced: { current: 1, previous: 0 },
              zeroCostLineCount: 0,
            },
          }),
          message: 'ok',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByText('99,000 BDT')).toBeVisible();
    });
  });

  // covers: AC-14
  it('discards a slower response for an older range so the latest request wins (AC-14)', async () => {
    let resolveToday!: (response: Response) => void;
    let resolve7d!: (response: Response) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('range=today')) {
          return new Promise<Response>((resolve) => {
            resolveToday = resolve;
          });
        }
        if (url.includes('range=7d')) {
          return new Promise<Response>((resolve) => {
            resolve7d = resolve;
          });
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    const { rerender } = render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    currentSearchParams = new URLSearchParams('range=7d');
    rerender(
      <BusinessSettingsProvider>
        <ThemeBoundary>
          <DashboardPage />
        </ThemeBoundary>
      </BusinessSettingsProvider>,
    );

    resolve7d(
      new Response(
        JSON.stringify({
          success: true,
          data: makeDashboard({
            range: '7d',
            headline: {
              bookedSales: { current: 77700, previous: 10000 },
              cashCollected: { current: 50000, previous: 10000 },
              grossProfit: { current: 20000, previous: 5000 },
              ordersPlaced: { current: 12, previous: 4 },
              zeroCostLineCount: 0,
            },
          }),
          message: 'ok',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByText('77,700 BDT')).toBeVisible();
    });

    // Older slower today response arrives afterwards and must be ignored.
    resolveToday(
      new Response(
        JSON.stringify({
          success: true,
          data: makeDashboard({
            range: 'today',
            headline: {
              bookedSales: { current: 11100, previous: 0 },
              cashCollected: { current: 0, previous: 0 },
              grossProfit: { current: 0, previous: 0 },
              ordersPlaced: { current: 1, previous: 0 },
              zeroCostLineCount: 0,
            },
          }),
          message: 'ok',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText('77,700 BDT')).toBeVisible();
    expect(screen.queryByText('11,100 BDT')).toBeNull();
  });

  // covers: AC-1
  it('renders nothing and redirects to /login without fetching /api/dashboard when signed out (AC-1)', async () => {
    clearAuth();
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return Promise.resolve(
        new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login');
    });
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).toBeNull();
    const dashboardUrls = requestedUrls.filter((url) => url.startsWith('/api/dashboard'));
    expect(dashboardUrls).toHaveLength(0);
  });

  // covers: AC-15
  it('recovers when clicking Retry on failed first load and on failed later refresh (AC-15)', async () => {
    let dashboardCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/dashboard')) {
          dashboardCalls += 1;
          if (dashboardCalls === 1 || dashboardCalls === 3) {
            return new Response(
              JSON.stringify({ error: 'DASHBOARD_TIMEOUT', message: 'Timed out' }),
              { status: 503, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              success: true,
              data: makeDashboard({
                headline: {
                  bookedSales: { current: dashboardCalls === 2 ? 14500 : 18900, previous: 10000 },
                  cashCollected: { current: 8200, previous: 7000 },
                  grossProfit: { current: 4100, previous: 3500 },
                  ordersPlaced: { current: 6, previous: 4 },
                  zeroCostLineCount: 0,
                },
              }),
              message: 'ok',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    const user = userEvent.setup();
    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('14,500 BDT')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(screen.getByText(/could not refresh/i)).toBeVisible();
    });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('18,900 BDT')).toBeVisible();
    expect(screen.queryByText(/could not refresh/i)).toBeNull();
  });

  // covers: AC-14
  it('updates the freshness label every 30 seconds locally without polling and ignores hidden visibilitychange (AC-14)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-14T10:00:00.000Z'));
    let dashboardCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/dashboard')) {
          dashboardCalls += 1;
          return new Response(
            JSON.stringify({ success: true, data: makeDashboard(), message: 'ok' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

    try {
      render(
        <ThemeBoundary>
          <DashboardPage />
        </ThemeBoundary>,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText('Updated just now')).toBeVisible();
      expect(dashboardCalls).toBe(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(screen.getByText('Updated 1 min ago')).toBeVisible();
      expect(dashboardCalls).toBe(1);

      // Hidden visibilitychange after >60s must not trigger a reload
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(dashboardCalls).toBe(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60 * 60_000);
      });
      expect(screen.getByText('Updated over 1 hr ago')).toBeVisible();
      expect(dashboardCalls).toBe(1);
    } finally {
      if (originalVisibility) {
        Object.defineProperty(document, 'visibilityState', originalVisibility);
      } else {
        Object.defineProperty(document, 'visibilityState', {
          value: 'visible',
          configurable: true,
        });
      }
      vi.useRealTimers();
    }
  });

  // covers: AC-18
  it('formats money and recent order timestamps using the business currency and timezone from BusinessSettingsProvider (AC-18)', async () => {
    const orderCreatedAt = '2026-04-14T18:30:00.000Z';
    const expectedNyTime = formatDateTime(orderCreatedAt, 'America/New_York');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                name: 'NYC Studio',
                currency: 'USD',
                timezone: 'America/New_York',
                logoUrl: null,
                role: 'OWNER',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.startsWith('/api/dashboard')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: makeDashboard({
                timeZone: 'America/New_York',
                headline: {
                  bookedSales: { current: 14500, previous: 10000 },
                  cashCollected: { current: -450, previous: 0 },
                  grossProfit: { current: 4100, previous: 3500 },
                  ordersPlaced: { current: 6, previous: 4 },
                  zeroCostLineCount: 0,
                },
                recentOrders: [
                  {
                    id: 'ord-ny',
                    orderNumber: 'ORD-0099',
                    status: 'CONFIRMED',
                    customerName: 'Samira Ali',
                    total: 3200,
                    paidAmount: 3200,
                    dueAmount: 0,
                    refundOwed: 0,
                    paymentStatus: 'PAID',
                    source: 'FACEBOOK',
                    deliveryDeadline: null,
                    itemCount: 1,
                    createdAt: orderCreatedAt,
                    updatedAt: orderCreatedAt,
                  },
                ],
              }),
              message: 'ok',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('14,500 USD')).toBeVisible();
    });
    expect(screen.getAllByText('-450 USD').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(expectedNyTime).length).toBeGreaterThanOrEqual(2);
  });

  // covers: AC-15
  it('marks Refresh busy and keeps current numbers visible during history driven range loads (AC-15)', async () => {
    let resolve7d!: (response: Response) => void;
    let rejectBackToToday!: (response: Response) => void;
    let todayCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/business/me')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: { name: 'Shop', currency: 'BDT', timezone: 'Asia/Dhaka', logoUrl: null },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('range=today')) {
          todayCalls += 1;
          if (todayCalls === 1) {
            return Promise.resolve(
              new Response(
                JSON.stringify({ success: true, data: makeDashboard(), message: 'ok' }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          return new Promise<Response>((resolve) => {
            rejectBackToToday = resolve;
          });
        }
        if (url.includes('range=7d')) {
          return new Promise<Response>((resolve) => {
            resolve7d = resolve;
          });
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      }),
    );

    const { rerender } = render(
      <ThemeBoundary>
        <DashboardPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('14,500 BDT')).toBeVisible();
    });

    const refreshButton = screen.getByRole('button', { name: 'Refresh' });
    expect(refreshButton).toHaveAttribute('aria-busy', 'false');
    expect(refreshButton).not.toBeDisabled();

    // Simulate browser history navigation to ?range=7d without clicking the range switch.
    currentSearchParams = new URLSearchParams('range=7d');
    rerender(
      <BusinessSettingsProvider>
        <ThemeBoundary>
          <DashboardPage />
        </ThemeBoundary>
      </BusinessSettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute('aria-busy', 'true');
    });
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByText('14,500 BDT')).toBeVisible();

    resolve7d(
      new Response(
        JSON.stringify({
          success: true,
          data: makeDashboard({
            range: '7d',
            headline: {
              bookedSales: { current: 77700, previous: 10000 },
              cashCollected: { current: 50000, previous: 10000 },
              grossProfit: { current: 20000, previous: 5000 },
              ordersPlaced: { current: 12, previous: 4 },
              zeroCostLineCount: 0,
            },
          }),
          message: 'ok',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByText('77,700 BDT')).toBeVisible();
    });
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByRole('button', { name: 'Refresh' })).not.toBeDisabled();

    // Simulate history navigation back to today where the later fetch fails: busy state must clear and keep stale data.
    currentSearchParams = new URLSearchParams();
    rerender(
      <BusinessSettingsProvider>
        <ThemeBoundary>
          <DashboardPage />
        </ThemeBoundary>
      </BusinessSettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute('aria-busy', 'true');
    });
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByText('77,700 BDT')).toBeVisible();

    rejectBackToToday(
      new Response(JSON.stringify({ error: 'DASHBOARD_TIMEOUT', message: 'Timed out' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(screen.getByText(/could not refresh/i)).toBeVisible();
    });
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByRole('button', { name: 'Refresh' })).not.toBeDisabled();
    expect(screen.getByText('77,700 BDT')).toBeVisible();
  });
});
