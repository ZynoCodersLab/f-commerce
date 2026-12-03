'use client';

import type { DashboardRange } from '@f-commerce/contracts';
import { DASHBOARD_RANGE_OPTIONS } from '@/lib/dashboard-format';

export function DashboardRangeSwitch({
  value,
  onChange,
  disabled = false,
}: {
  value: DashboardRange;
  onChange: (next: DashboardRange) => void;
  disabled?: boolean;
}) {
  return (
    <div
      aria-label="Date range"
      className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface-muted p-1"
      role="group"
    >
      {DASHBOARD_RANGE_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            aria-pressed={active}
            className={`inline-flex min-h-11 items-center justify-center rounded-md px-3.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky disabled:cursor-not-allowed disabled:opacity-50 ${
              active
                ? 'bg-surface text-sky-strong shadow-card'
                : 'text-body hover:bg-surface/60 hover:text-ink'
            }`}
            disabled={disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
