'use client';

import { Package, Plus, RefreshCw, UserPlus } from 'lucide-react';
import NextLink from 'next/link';
import type { DashboardDto, DashboardRange } from '@f-commerce/contracts';
import { Alert, Button, Card, ErrorState, Skeleton } from '@/components/ui/primitives';
import { useBusinessSettings } from '@/components/business/business-settings-provider';
import { formatMoney } from '@/lib/catalog-format';
import { compareMetric, formatUpdatedLabel, formatZeroCostWarning } from '@/lib/dashboard-format';
import { GettingStartedPanel } from './getting-started-panel';
import { MetricCard } from './metric-card';
import { MoneyDueSection } from './money-due-section';
import { OrderQueueSection } from './order-queue-section';
import { DashboardRangeSwitch } from './range-switch';
import { RecentOrdersSection } from './recent-orders-section';
import { StockAlertsSection } from './stock-alerts-section';

const INTEGER_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function DashboardView({
  range,
  onRangeChange,
  data,
  isLoading,
  isRefreshing,
  error,
  lastSuccessfulLoadAt,
  nowMs,
  onRefresh,
}: {
  range: DashboardRange;
  onRangeChange: (next: DashboardRange) => void;
  data: DashboardDto | null;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  lastSuccessfulLoadAt: number | null;
  nowMs: number;
  onRefresh: () => void;
}) {
  const { currency, timezone, mounted } = useBusinessSettings();
  const updatedLabel =
    mounted && lastSuccessfulLoadAt !== null
      ? formatUpdatedLabel(lastSuccessfulLoadAt, nowMs)
      : null;

  return (
    <div className="grid gap-8">
      <section aria-labelledby="dashboard-heading" className="grid gap-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-muted">Overview</p>
            <h2
              className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
              id="dashboard-heading"
            >
              Dashboard
            </h2>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <DashboardRangeSwitch onChange={onRangeChange} value={range} />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                aria-busy={isRefreshing}
                disabled={isRefreshing}
                onClick={onRefresh}
                type="button"
                variant="secondary"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={isRefreshing ? 'animate-spin motion-reduce:animate-none' : undefined}
                  size={16}
                />
                Refresh
              </Button>
              {updatedLabel ? (
                <p aria-live="polite" className="text-xs font-medium text-muted" role="status">
                  {updatedLabel}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div
          aria-label="Quick actions"
          className="flex flex-wrap items-center gap-2.5"
          role="group"
        >
          <NextLink
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-sky px-4 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/orders/new"
          >
            <Plus aria-hidden="true" size={16} />
            Create order
          </NextLink>
          <NextLink
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/products?new=1"
          >
            <Package aria-hidden="true" size={16} />
            Add product
          </NextLink>
          <NextLink
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/customers?new=1"
          >
            <UserPlus aria-hidden="true" size={16} />
            Add customer
          </NextLink>
        </div>

        {error && data ? (
          <Alert variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Could not refresh. {error}</span>
              <Button onClick={onRefresh} type="button" variant="secondary">
                Retry
              </Button>
            </div>
          </Alert>
        ) : null}
      </section>

      {isLoading && !data ? (
        <div className="grid gap-8">
          <section aria-labelledby="headline-heading" className="grid gap-4">
            <h3 className="text-lg font-semibold text-ink" id="headline-heading">
              Summary
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <Card className="grid gap-3" key={index}>
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-8 w-36" />
                  <Skeleton className="h-4 w-32" />
                </Card>
              ))}
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Card
                className={`grid gap-4 ${index === 2 ? 'md:col-span-2 xl:col-span-1' : ''}`}
                key={index}
              >
                <Skeleton className="h-5 w-32" />
                <div className="grid grid-cols-2 gap-3">
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
                <Skeleton className="h-14 w-full" />
              </Card>
            ))}
          </div>

          <section aria-labelledby="recent-orders-heading" className="grid gap-4">
            <h3 className="text-lg font-semibold text-ink" id="recent-orders-heading">
              Recent orders
            </h3>
            <Card className="grid gap-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </Card>
          </section>
        </div>
      ) : error && !data ? (
        <ErrorState onRetry={onRefresh} retryLabel="Retry">
          {error}
        </ErrorState>
      ) : data ? (
        <div className="grid gap-8">
          <GettingStartedPanel gettingStarted={data.gettingStarted} />

          <section aria-labelledby="headline-heading" className="grid gap-4">
            <h3 className="text-lg font-semibold text-ink" id="headline-heading">
              Summary
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                comparison={compareMetric(
                  data.headline.bookedSales.current,
                  data.headline.bookedSales.previous,
                  data.range,
                )}
                label="Booked sales"
                value={formatMoney(data.headline.bookedSales.current, currency)}
              />
              <MetricCard
                comparison={compareMetric(
                  data.headline.cashCollected.current,
                  data.headline.cashCollected.previous,
                  data.range,
                )}
                label="Cash collected"
                value={formatMoney(data.headline.cashCollected.current, currency)}
              />
              <MetricCard
                comparison={compareMetric(
                  data.headline.grossProfit.current,
                  data.headline.grossProfit.previous,
                  data.range,
                )}
                label="Gross profit"
                qualifier="before expenses"
                value={formatMoney(data.headline.grossProfit.current, currency)}
                warning={formatZeroCostWarning(data.headline.zeroCostLineCount)}
              />
              <MetricCard
                comparison={compareMetric(
                  data.headline.ordersPlaced.current,
                  data.headline.ordersPlaced.previous,
                  data.range,
                )}
                label="Orders placed"
                value={INTEGER_FORMAT.format(data.headline.ordersPlaced.current)}
              />
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            <OrderQueueSection orderQueue={data.orderQueue} />
            <MoneyDueSection
              cashCollected={data.headline.cashCollected.current}
              currency={currency}
              moneyDue={data.moneyDue}
              range={data.range}
            />
            <StockAlertsSection
              className="md:col-span-2 xl:col-span-1"
              inventory={data.inventory}
            />
          </div>

          <RecentOrdersSection
            currency={currency}
            mounted={mounted}
            orders={data.recentOrders}
            timezone={timezone}
          />
        </div>
      ) : null}
    </div>
  );
}
