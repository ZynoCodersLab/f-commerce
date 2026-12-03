'use client';

import { CheckCircle2, ChevronRight, Package, ShoppingBag } from 'lucide-react';
import NextLink from 'next/link';
import type { DashboardDto } from '@f-commerce/contracts';
import { Badge, Card } from '@/components/ui/primitives';

export function GettingStartedPanel({
  gettingStarted,
}: {
  gettingStarted: DashboardDto['gettingStarted'];
}) {
  if (gettingStarted.hasAnyOrder) return null;

  return (
    <Card aria-labelledby="getting-started-heading" className="grid gap-4 border-sky/40 bg-surface">
      <div className="grid gap-1">
        <p className="font-mono text-xs uppercase tracking-widest text-sky-strong">First steps</p>
        <h3 className="text-lg font-semibold text-ink" id="getting-started-heading">
          Getting started
        </h3>
        <p className="text-sm text-body">
          Add a product to your catalog and record your first order to bring your numbers live.
        </p>
      </div>

      <ol className="grid gap-3 sm:grid-cols-2">
        <li>
          {gettingStarted.hasAnyActiveProduct ? (
            <div className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-success/30 bg-success-soft/60 px-4 py-3 text-sm">
              <span className="inline-flex items-center gap-2.5 font-semibold text-ink">
                <CheckCircle2 aria-hidden="true" className="shrink-0 text-success" size={18} />
                <span>Add your first product</span>
              </span>
              <Badge className="bg-success-soft text-success">Done</Badge>
            </div>
          ) : (
            <NextLink
              className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-border bg-surface-muted px-4 py-3 text-sm font-semibold text-ink transition-colors hover:border-sky hover:bg-sky-soft/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              href="/products?new=1"
            >
              <span className="inline-flex items-center gap-2.5">
                <Package aria-hidden="true" className="shrink-0 text-sky-strong" size={18} />
                <span>Add your first product</span>
              </span>
              <ChevronRight aria-hidden="true" className="shrink-0 text-sky-strong" size={16} />
            </NextLink>
          )}
        </li>

        <li>
          <NextLink
            className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-border bg-surface-muted px-4 py-3 text-sm font-semibold text-ink transition-colors hover:border-sky hover:bg-sky-soft/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/orders/new"
          >
            <span className="inline-flex items-center gap-2.5">
              <ShoppingBag aria-hidden="true" className="shrink-0 text-sky-strong" size={18} />
              <span>Create your first order</span>
            </span>
            <ChevronRight aria-hidden="true" className="shrink-0 text-sky-strong" size={16} />
          </NextLink>
        </li>
      </ol>
    </Card>
  );
}
