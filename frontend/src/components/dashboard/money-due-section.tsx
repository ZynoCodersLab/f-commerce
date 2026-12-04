'use client';

import { AlertTriangle, ChevronRight } from 'lucide-react';
import NextLink from 'next/link';
import type { DashboardDto, DashboardRange } from '@f-commerce/contracts';
import { Card } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/catalog-format';

const RANGE_LABELS: Record<DashboardRange, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  month: 'This month',
};

function orderCountText(count: number, suffix: string): string {
  return count === 1 ? `1 order ${suffix}` : `${count} orders ${suffix}`;
}

export function MoneyDueSection({
  moneyDue,
  cashCollected,
  range,
  currency,
}: {
  moneyDue: DashboardDto['moneyDue'];
  cashCollected: number;
  range: DashboardRange;
  currency: string;
}) {
  const hasRefundOwed = moneyDue.refundOwed > 0;

  return (
    <Card aria-labelledby="money-due-heading" className="grid min-w-0 content-start gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">Receivables</p>
          <h3 className="mt-1 text-lg font-semibold text-ink" id="money-due-heading">
            Money due
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <NextLink
            className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/orders"
          >
            Open orders
            <ChevronRight aria-hidden="true" size={16} />
          </NextLink>
          <NextLink
            className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/payments"
          >
            View payments
            <ChevronRight aria-hidden="true" size={16} />
          </NextLink>
        </div>
      </div>

      <dl className="grid gap-3">
        <div className="flex items-baseline justify-between gap-4 rounded-md border border-border bg-surface-muted p-3.5">
          <div>
            <dt className="text-sm font-semibold text-body">Total due</dt>
            <p className="mt-0.5 text-xs text-muted">
              {orderCountText(moneyDue.dueOrderCount, 'with money due')}
            </p>
          </div>
          <dd className="shrink-0 whitespace-nowrap font-mono text-lg font-semibold text-ink tabular-nums">
            {formatMoney(moneyDue.totalDue, currency)}
          </dd>
        </div>

        <div
          className={`flex items-baseline justify-between gap-4 rounded-md border p-3.5 ${
            hasRefundOwed
              ? 'border-warning/30 bg-warning-soft text-warning'
              : 'border-border bg-surface-muted'
          }`}
        >
          <div>
            <dt
              className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                hasRefundOwed ? 'text-warning' : 'text-body'
              }`}
            >
              {hasRefundOwed ? <AlertTriangle aria-hidden="true" size={14} /> : null}
              <span>Refunds owed</span>
            </dt>
            <p className={`mt-0.5 text-xs ${hasRefundOwed ? 'text-warning' : 'text-muted'}`}>
              {orderCountText(moneyDue.refundOwedOrderCount, 'to refund')}
            </p>
          </div>
          <dd
            className={`shrink-0 whitespace-nowrap font-mono text-lg font-semibold tabular-nums ${
              hasRefundOwed ? 'text-warning' : 'text-ink'
            }`}
          >
            {formatMoney(moneyDue.refundOwed, currency)}
          </dd>
        </div>

        <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
          <dt className="text-sm font-semibold text-body">
            Cash collected ({RANGE_LABELS[range]})
          </dt>
          <dd className="shrink-0 whitespace-nowrap font-mono text-base font-semibold text-ink tabular-nums">
            {formatMoney(cashCollected, currency)}
          </dd>
        </div>
      </dl>
    </Card>
  );
}
