'use client';

import { RefreshCw } from 'lucide-react';
import type { DashboardDto, DashboardRange } from '@f-commerce/contracts';
import { Alert, Button, Card, ErrorState, Skeleton } from '@/components/ui/primitives';
import { useBusinessSettings } from '@/components/business/business-settings-provider';
import { formatMoney } from '@/lib/catalog-format';
import { compareMetric, formatZeroCostWarning } from '@/lib/dashboard-format';
import { MetricCard } from './metric-card';
import { DashboardRangeSwitch } from './range-switch';

const INTEGER_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function DashboardView({
  range,
  onRangeChange,
  data,
  isLoading,
  isRefreshing,
  error,
  onRefresh,
}: {
  range: DashboardRange;
  onRangeChange: (next: DashboardRange) => void;
  data: DashboardDto | null;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  const { currency } = useBusinessSettings();

  return (
    <div className="grid gap-8">
      <section aria-labelledby="dashboard-heading" className="grid gap-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-muted">Overview</p>
            <h2
              className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
              id="dashboard-heading"
            >
              Dashboard
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <DashboardRangeSwitch onChange={onRangeChange} value={range} />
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
          </div>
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
      ) : error && !data ? (
        <ErrorState onRetry={onRefresh} retryLabel="Retry">
          {error}
        </ErrorState>
      ) : data ? (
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
      ) : null}
    </div>
  );
}
