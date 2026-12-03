'use client';

import { AlertCircle, ChevronRight } from 'lucide-react';
import NextLink from 'next/link';
import type { DashboardDto } from '@f-commerce/contracts';
import { Card } from '@/components/ui/primitives';

const INTEGER_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function OrderQueueSection({ orderQueue }: { orderQueue: DashboardDto['orderQueue'] }) {
  const hasOverdue = orderQueue.overdue > 0;

  return (
    <Card aria-labelledby="order-queue-heading" className="grid min-w-0 content-start gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">Live workflow</p>
          <h3 className="mt-1 text-lg font-semibold text-ink" id="order-queue-heading">
            Order queue
          </h3>
        </div>
        <NextLink
          className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          href="/orders"
        >
          Open orders
          <ChevronRight aria-hidden="true" size={16} />
        </NextLink>
      </div>

      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-md border border-border bg-surface-muted p-3.5">
          <dt className="text-xs font-semibold text-muted">Pending</dt>
          <dd className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
            {INTEGER_FORMAT.format(orderQueue.pending)}
          </dd>
        </div>

        <div className="rounded-md border border-border bg-surface-muted p-3.5">
          <dt className="text-xs font-semibold text-muted">To ship</dt>
          <dd className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
            {INTEGER_FORMAT.format(orderQueue.toShip)}
          </dd>
        </div>

        <div className="rounded-md border border-border bg-surface-muted p-3.5">
          <dt className="text-xs font-semibold text-muted">Shipped</dt>
          <dd className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
            {INTEGER_FORMAT.format(orderQueue.shipped)}
          </dd>
        </div>

        <div
          className={`rounded-md border p-3.5 ${
            hasOverdue
              ? 'border-danger/30 bg-danger-soft text-danger'
              : 'border-border bg-surface-muted text-ink'
          }`}
        >
          <dt
            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
              hasOverdue ? 'text-danger' : 'text-muted'
            }`}
          >
            {hasOverdue ? <AlertCircle aria-hidden="true" size={14} /> : null}
            <span>Overdue</span>
          </dt>
          <dd
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              hasOverdue ? 'text-danger' : 'text-ink'
            }`}
          >
            {INTEGER_FORMAT.format(orderQueue.overdue)}
          </dd>
        </div>
      </dl>
    </Card>
  );
}
