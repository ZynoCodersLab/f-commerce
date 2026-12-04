'use client';

import { ChevronRight } from 'lucide-react';
import NextLink from 'next/link';
import type { DashboardDto } from '@f-commerce/contracts';
import { StockBadge } from '@/components/catalog/stock-badge';
import { Card } from '@/components/ui/primitives';

const INTEGER_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function StockAlertsSection({
  inventory,
  className = '',
}: {
  inventory: DashboardDto['inventory'];
  className?: string;
}) {
  const hasAlerts = inventory.outOfStockCount > 0 || inventory.lowStockCount > 0;

  return (
    <Card
      aria-labelledby="stock-heading"
      className={`grid min-w-0 content-start gap-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">Inventory</p>
          <h3 className="mt-1 text-lg font-semibold text-ink" id="stock-heading">
            Stock
          </h3>
        </div>
        <NextLink
          className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          href="/products"
        >
          Review stock
          <ChevronRight aria-hidden="true" size={16} />
        </NextLink>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:items-start">
        <dl className="grid grid-cols-2 gap-3">
          <div
            className={`min-w-0 rounded-md border p-3.5 ${
              inventory.outOfStockCount > 0
                ? 'border-danger/30 bg-danger-soft'
                : 'border-border bg-surface-muted'
            }`}
          >
            <dt
              className={`text-xs font-semibold ${
                inventory.outOfStockCount > 0 ? 'text-danger' : 'text-muted'
              }`}
            >
              Out of stock
            </dt>
            <dd
              className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                inventory.outOfStockCount > 0 ? 'text-danger' : 'text-ink'
              }`}
            >
              {INTEGER_FORMAT.format(inventory.outOfStockCount)}
            </dd>
          </div>

          <div
            className={`min-w-0 rounded-md border p-3.5 ${
              inventory.lowStockCount > 0
                ? 'border-warning/30 bg-warning-soft'
                : 'border-border bg-surface-muted'
            }`}
          >
            <dt
              className={`text-xs font-semibold ${
                inventory.lowStockCount > 0 ? 'text-warning' : 'text-muted'
              }`}
            >
              Low stock
            </dt>
            <dd
              className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                inventory.lowStockCount > 0 ? 'text-warning' : 'text-ink'
              }`}
            >
              {INTEGER_FORMAT.format(inventory.lowStockCount)}
            </dd>
          </div>
        </dl>

        {!hasAlerts ? (
          <div className="rounded-md border border-dashed border-border bg-surface-muted p-4 text-center">
            <p className="text-sm font-semibold text-ink">No stock alerts</p>
            <p className="mt-1 text-xs text-muted">
              Every active product is above its low stock floor.
            </p>
          </div>
        ) : (
          <ul className="grid min-w-0 gap-2">
            {inventory.urgent.map((item) => (
              <li className="min-w-0" key={item.id}>
                <NextLink
                  className="flex min-h-11 min-w-0 items-center justify-between gap-3 rounded-md border border-border bg-surface px-3.5 py-2 text-sm transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  href={`/products/${item.id}`}
                >
                  <span className="min-w-0 truncate font-semibold text-ink">{item.name}</span>
                  <span className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
                    <StockBadge status={item.stockStatus} />
                    <span className="font-mono text-xs font-semibold text-body tabular-nums">
                      {INTEGER_FORMAT.format(item.availableStock)} left
                    </span>
                  </span>
                </NextLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
