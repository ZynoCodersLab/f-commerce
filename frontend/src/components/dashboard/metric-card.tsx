'use client';

import type { ReactNode } from 'react';
import { Card } from '@/components/ui/primitives';

export function MetricCard({
  label,
  qualifier,
  value,
  comparison,
  footer,
}: {
  label: string;
  qualifier?: string;
  value: string;
  comparison?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="grid content-between gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-body">{label}</p>
        {qualifier ? <span className="text-xs text-muted">{qualifier}</span> : null}
      </div>
      <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
        {value}
      </p>
      {comparison ? <div>{comparison}</div> : null}
      {footer ? <div className="border-t border-border pt-2.5">{footer}</div> : null}
    </Card>
  );
}
