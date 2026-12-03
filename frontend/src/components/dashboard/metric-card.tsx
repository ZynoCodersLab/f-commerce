'use client';

import { AlertTriangle, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { Card } from '@/components/ui/primitives';
import type { MetricComparison } from '@/lib/dashboard-format';

const TONE_CLASS: Record<MetricComparison['tone'], string> = {
  positive: 'text-success',
  danger: 'text-danger',
  neutral: 'text-muted',
};

function ComparisonIcon({ direction }: { direction: MetricComparison['direction'] }) {
  if (direction === 'up') {
    return <TrendingUp aria-hidden="true" className="shrink-0" size={16} />;
  }
  if (direction === 'down') {
    return <TrendingDown aria-hidden="true" className="shrink-0" size={16} />;
  }
  return <Minus aria-hidden="true" className="shrink-0" size={16} />;
}

export function MetricCard({
  label,
  qualifier,
  value,
  comparison,
  warning,
}: {
  label: string;
  qualifier?: string;
  value: string;
  comparison: MetricComparison;
  warning?: string | null;
}) {
  return (
    <Card className="grid min-w-0 content-start gap-3">
      <div className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold text-body">{label}</p>
          {qualifier ? <span className="text-xs text-muted">{qualifier}</span> : null}
        </div>
        <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
          {value}
        </p>
      </div>
      <div className="grid gap-2">
        <p
          className={`inline-flex items-center gap-1.5 text-sm font-medium ${TONE_CLASS[comparison.tone]}`}
        >
          <ComparisonIcon direction={comparison.direction} />
          <span>{comparison.text}</span>
        </p>
        {warning ? (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft px-2.5 py-2 text-xs leading-5 text-warning">
            <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
            <span>{warning}</span>
          </p>
        ) : null}
      </div>
    </Card>
  );
}
