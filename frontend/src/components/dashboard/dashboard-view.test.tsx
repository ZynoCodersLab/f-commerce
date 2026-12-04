import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DashboardDto, OrderSummaryDto } from '@f-commerce/contracts';
import { render } from '@/test-utils/render';
import { BusinessSettingsProvider } from '@/components/business/business-settings-provider';
import { formatDateTime } from '@/lib/catalog-format';
import { DashboardView } from './dashboard-view';
import { GettingStartedPanel } from './getting-started-panel';
import { MetricCard } from './metric-card';
import { MoneyDueSection } from './money-due-section';
import { OrderQueueSection } from './order-queue-section';
import { RecentOrdersSection } from './recent-orders-section';
import { StockAlertsSection } from './stock-alerts-section';

function sampleOrder(overrides: Partial<OrderSummaryDto> = {}): OrderSummaryDto {
  return {
    id: 'ord-1',
    orderNumber: 'ORD-0101',
    status: 'CONFIRMED',
    customerName: 'Nadia Islam',
    total: 3250,
    paidAmount: 1000,
    dueAmount: 2250,
    refundOwed: 0,
    paymentStatus: 'PARTIAL',
    source: 'FACEBOOK',
    deliveryDeadline: '2026-04-16',
    itemCount: 2,
    createdAt: '2026-04-14T18:30:00.000Z',
    updatedAt: '2026-04-14T18:30:00.000Z',
    ...overrides,
  };
}

function sampleDashboard(overrides: Partial<DashboardDto> = {}): DashboardDto {
  return {
    range: '7d',
    timeZone: 'America/New_York',
    today: '2026-04-14',
    from: '2026-04-08',
    to: '2026-04-14',
    previousFrom: '2026-04-01',
    previousTo: '2026-04-07',
    generatedAt: '2026-04-14T18:30:00.000Z',
    headline: {
      bookedSales: { current: 10001, previous: 10000 },
      cashCollected: { current: -450, previous: 0 },
      grossProfit: { current: -120, previous: 1000 },
      ordersPlaced: { current: 9999, previous: 10000 },
      zeroCostLineCount: 3,
    },
    orderQueue: { pending: 4, toShip: 2, shipped: 5, overdue: 3 },
    moneyDue: { totalDue: 2250, dueOrderCount: 1, refundOwed: 600, refundOwedOrderCount: 2 },
    inventory: {
      lowStockCount: 2,
      outOfStockCount: 1,
      urgent: [
        { id: 'prod-1', name: 'Silk Scarf', stockStatus: 'outOfStock', availableStock: 0 },
        { id: 'prod-2', name: 'Cotton Kurta', stockStatus: 'lowStock', availableStock: 2 },
      ],
    },
    recentOrders: [sampleOrder()],
    gettingStarted: { hasAnyOrder: true, hasAnyActiveProduct: true },
    ...overrides,
  };
}

describe('DashboardView and section components', () => {
  // covers: AC-14, AC-15, AC-19
  it('renders loading skeletons on initial load and marks Refresh busy during later refresh (AC-14, AC-15, AC-19)', () => {
    const { rerender } = render(
      <DashboardView
        data={null}
        error={null}
        isLoading
        isRefreshing={false}
        lastSuccessfulLoadAt={null}
        nowMs={1_700_000_000_000}
        onRangeChange={vi.fn()}
        onRefresh={vi.fn()}
        range="today"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Summary', level: 3 })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recent orders', level: 3 })).toBeVisible();
    expect(screen.queryByText('Booked sales')).toBeNull();

    rerender(
      <BusinessSettingsProvider>
        <DashboardView
          data={sampleDashboard()}
          error={null}
          isLoading={false}
          isRefreshing
          lastSuccessfulLoadAt={1_700_000_000_000}
          nowMs={1_700_000_000_000}
          onRangeChange={vi.fn()}
          onRefresh={vi.fn()}
          range="7d"
        />
      </BusinessSettingsProvider>,
    );

    const refreshBtn = screen.getByRole('button', { name: 'Refresh' });
    expect(refreshBtn).toBeDisabled();
    expect(refreshBtn).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Booked sales')).toBeVisible();
  });

  // covers: AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-18, AC-19
  it('renders labeled sections, plural zero-cost warning, comparison edge cases, queue counts, and stock details (AC-5..AC-10, AC-18, AC-19)', async () => {
    const onRefresh = vi.fn();
    const user = userEvent.setup();

    render(
      <DashboardView
        data={sampleDashboard()}
        error={null}
        isLoading={false}
        isRefreshing={false}
        lastSuccessfulLoadAt={1_700_000_000_000}
        nowMs={1_700_000_060_000}
        onRangeChange={vi.fn()}
        onRefresh={onRefresh}
        range="7d"
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Updated 1 min ago');

    // Named section landmarks (AC-18, AC-19)
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(within(summary).getByText('Under 1% up vs previous 7 days')).toBeVisible();
    expect(within(summary).getByText('Down from 0')).toBeVisible();
    expect(within(summary).getByText('\u2212112% vs previous 7 days')).toBeVisible();
    expect(within(summary).getByText('Under 1% down vs previous 7 days')).toBeVisible();
    expect(within(summary).getByText('before expenses')).toBeVisible();
    expect(
      within(summary).getByText('3 sold items have no cost set, so profit may be overstated'),
    ).toBeVisible();

    const queue = screen.getByRole('region', { name: 'Order queue' });
    expect(within(queue).getByText('Pending').nextSibling).toHaveTextContent('4');
    expect(within(queue).getByText('To ship').nextSibling).toHaveTextContent('2');
    expect(within(queue).getByText('Shipped').nextSibling).toHaveTextContent('5');
    expect(within(queue).getByText('Overdue')).toBeVisible();
    expect(within(queue).getByText('3')).toBeVisible();

    const moneyDue = screen.getByRole('region', { name: 'Money due' });
    expect(within(moneyDue).getByText('1 order with money due')).toBeVisible();
    expect(within(moneyDue).getByText('2 orders to refund')).toBeVisible();
    expect(within(moneyDue).getByText('Cash collected (Last 7 days)')).toBeVisible();

    const stock = screen.getByRole('region', { name: 'Stock' });
    expect(within(stock).getByText('Cotton Kurta')).toBeVisible();
    expect(within(stock).getByRole('link', { name: /cotton kurta/i })).toHaveAttribute(
      'href',
      '/products/prod-2',
    );
    expect(within(stock).getByText('2 left')).toBeVisible();
    expect(within(stock).getAllByText('Out of stock').length).toBeGreaterThanOrEqual(2);
    expect(within(stock).getAllByText('Low stock').length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  // covers: AC-6, AC-7, AC-8, AC-9, AC-11
  it('renders standalone edge states for MetricCard, OrderQueue, MoneyDue, StockAlerts, and GettingStarted (AC-6..AC-9, AC-11)', () => {
    const { container } = render(
      <>
        <GettingStartedPanel gettingStarted={{ hasAnyOrder: true, hasAnyActiveProduct: true }} />
        <MetricCard
          comparison={{ text: 'No change', direction: 'flat', tone: 'neutral' }}
          label="Orders placed"
          value="0"
        />
        <OrderQueueSection orderQueue={{ pending: 0, toShip: 0, shipped: 0, overdue: 0 }} />
        <MoneyDueSection
          cashCollected={1250}
          currency="USD"
          moneyDue={{ totalDue: 0, dueOrderCount: 0, refundOwed: 0, refundOwedOrderCount: 0 }}
          range="month"
        />
        <StockAlertsSection inventory={{ lowStockCount: 0, outOfStockCount: 0, urgent: [] }} />
      </>,
    );

    expect(screen.queryByRole('heading', { name: 'Getting started' })).toBeNull();
    expect(screen.getByText('No change')).toBeVisible();
    expect(screen.getByText('0 orders with money due')).toBeVisible();
    expect(screen.getByText('0 orders to refund')).toBeVisible();
    expect(screen.getByText('Cash collected (This month)')).toBeVisible();
    expect(screen.getByText('1,250 USD')).toBeVisible();
    expect(screen.getByText('No stock alerts')).toBeVisible();

    // Comparison icons stay decorative so screen readers read the comparison text once
    const hiddenIcons = container.querySelectorAll('svg[aria-hidden="true"]');
    expect(hiddenIcons.length).toBeGreaterThan(0);
  });

  // covers: AC-10, AC-18
  it('hides time text in RecentOrdersSection before mount and formats in the business timezone after mount (AC-10, AC-18)', () => {
    const order = sampleOrder();
    const expectedTime = formatDateTime(order.createdAt, 'America/New_York');

    const { rerender, container } = render(
      <RecentOrdersSection
        currency="USD"
        mounted={false}
        orders={[order]}
        timezone="America/New_York"
      />,
    );

    const timesBeforeMount = Array.from(container.querySelectorAll('time'));
    expect(timesBeforeMount.length).toBeGreaterThanOrEqual(2);
    for (const el of timesBeforeMount) {
      expect(el).toHaveAttribute('dateTime', order.createdAt);
      expect(el.textContent).toBe('');
    }
    expect(screen.getAllByText('3,250 USD').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Partial').length).toBeGreaterThanOrEqual(2);

    rerender(
      <RecentOrdersSection currency="USD" mounted orders={[order]} timezone="America/New_York" />,
    );

    const timesAfterMount = Array.from(container.querySelectorAll('time'));
    for (const el of timesAfterMount) {
      expect(el.textContent).toBe(expectedTime);
    }
  });
});
