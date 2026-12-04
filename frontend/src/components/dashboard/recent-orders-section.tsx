'use client';

import { ChevronRight } from 'lucide-react';
import NextLink from 'next/link';
import type { OrderSummaryDto } from '@f-commerce/contracts';
import { OrderStatusBadge } from '@/components/orders/order-status';
import { PaymentStatusBadge } from '@/components/payments/payment-status-badge';
import { Card, DataTable, EmptyState, RecordCard } from '@/components/ui/primitives';
import { formatDateTime, formatMoney } from '@/lib/catalog-format';

export function RecentOrdersSection({
  orders,
  currency,
  timezone,
  mounted,
}: {
  orders: OrderSummaryDto[];
  currency: string;
  timezone: string;
  mounted: boolean;
}) {
  const columns = [
    {
      key: 'orderNumber' as const,
      label: 'Order',
      render: (row: OrderSummaryDto) => (
        <NextLink
          className="inline-flex min-h-11 items-center rounded-md font-mono font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          href={`/orders/${row.id}`}
        >
          {row.orderNumber}
        </NextLink>
      ),
    },
    {
      key: 'customerName' as const,
      label: 'Customer',
      render: (row: OrderSummaryDto) => (
        <span className="font-medium text-ink">{row.customerName}</span>
      ),
    },
    {
      key: 'status' as const,
      label: 'Status',
      render: (row: OrderSummaryDto) => <OrderStatusBadge status={row.status} />,
    },
    {
      key: 'paymentStatus' as const,
      label: 'Payment',
      render: (row: OrderSummaryDto) => <PaymentStatusBadge status={row.paymentStatus} />,
    },
    {
      key: 'total' as const,
      label: 'Total',
      render: (row: OrderSummaryDto) => (
        <span className="font-mono font-semibold text-ink tabular-nums">
          {formatMoney(row.total, currency)}
        </span>
      ),
    },
    {
      key: 'createdAt' as const,
      label: 'Placed',
      render: (row: OrderSummaryDto) => (
        <time className="text-muted" dateTime={row.createdAt}>
          {mounted ? formatDateTime(row.createdAt, timezone) : ''}
        </time>
      ),
    },
  ];

  return (
    <section aria-labelledby="recent-orders-heading" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">Latest activity</p>
          <h3 className="mt-1 text-lg font-semibold text-ink" id="recent-orders-heading">
            Recent orders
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

      {orders.length === 0 ? (
        <EmptyState>
          <div className="grid justify-items-center gap-2">
            <p className="font-semibold text-ink">No orders yet</p>
            <p className="max-w-sm text-sm text-body">
              Orders you record will appear here with their live status, payment state, and total.
            </p>
            <NextLink
              className="mt-2 inline-flex min-h-11 items-center justify-center rounded-md bg-sky px-4 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              href="/orders/new"
            >
              Create order
            </NextLink>
          </div>
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <DataTable columns={columns} rows={orders} />
          <div className="grid gap-3 p-4 md:hidden">
            {orders.map((order) => (
              <RecordCard key={order.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <NextLink
                      className="inline-flex min-h-11 items-center rounded-md font-mono text-sm font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                      href={`/orders/${order.id}`}
                    >
                      {order.orderNumber}
                    </NextLink>
                    <p className="truncate font-semibold text-ink">{order.customerName}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <OrderStatusBadge status={order.status} />
                    <PaymentStatusBadge status={order.paymentStatus} />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
                  <time className="text-xs text-muted" dateTime={order.createdAt}>
                    {mounted ? formatDateTime(order.createdAt, timezone) : ''}
                  </time>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatMoney(order.total, currency)}
                  </span>
                </div>
              </RecordCard>
            ))}
          </div>
        </Card>
      )}
    </section>
  );
}
