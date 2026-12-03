import { DASHBOARD_RANGES, type DashboardRange } from '@f-commerce/contracts';

export const DASHBOARD_RANGE_OPTIONS: readonly { value: DashboardRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
];

const COMPARISON_PERIOD_LABEL: Record<DashboardRange, string> = {
  today: 'yesterday',
  '7d': 'previous 7 days',
  month: 'same days last month',
};

export interface MetricComparison {
  text: string;
  direction: 'up' | 'down' | 'flat';
  tone: 'positive' | 'danger' | 'neutral';
}

export function parseDashboardRange(raw: string | null): DashboardRange {
  if (raw !== null && (DASHBOARD_RANGES as readonly string[]).includes(raw)) {
    return raw as DashboardRange;
  }
  return 'today';
}

/**
 * True when `?range` should be removed from the URL: either `?range=today`
 * (the default) or an unknown value.
 */
export function needsRangeNormalization(raw: string | null): boolean {
  return raw !== null && raw !== '7d' && raw !== 'month';
}

export function buildDashboardHref(
  pathname: string,
  currentParams: Pick<URLSearchParams, 'toString'>,
  range: DashboardRange,
): string {
  const params = new URLSearchParams(currentParams.toString());
  if (range === 'today') {
    params.delete('range');
  } else {
    params.set('range', range);
  }
  const serialized = params.toString();
  return serialized === '' ? pathname : `${pathname}?${serialized}`;
}

/**
 * Compare a headline metric against its previous period (spec 0012 AC-6).
 * Direction is conveyed by text, sign, and icon together, never color alone.
 */
export function compareMetric(
  current: number,
  previous: number,
  range: DashboardRange,
): MetricComparison {
  if (current === previous) {
    return { text: 'No change', direction: 'flat', tone: 'neutral' };
  }

  if (previous === 0) {
    if (current > 0) {
      return { text: 'New', direction: 'up', tone: 'positive' };
    }
    return { text: 'Down from 0', direction: 'down', tone: 'danger' };
  }

  const period = COMPARISON_PERIOD_LABEL[range];
  const rounded = Math.round(((current - previous) / Math.abs(previous)) * 100);

  if (rounded === 0) {
    if (current > previous) {
      return { text: `Under 1% up vs ${period}`, direction: 'up', tone: 'positive' };
    }
    return { text: `Under 1% down vs ${period}`, direction: 'down', tone: 'danger' };
  }

  if (rounded > 0) {
    return { text: `+${rounded}% vs ${period}`, direction: 'up', tone: 'positive' };
  }

  return { text: `\u2212${Math.abs(rounded)}% vs ${period}`, direction: 'down', tone: 'danger' };
}

export function formatZeroCostWarning(zeroCostLineCount: number): string | null {
  if (zeroCostLineCount <= 0) return null;
  if (zeroCostLineCount === 1) {
    return '1 sold item has no cost set, so profit may be overstated';
  }
  return `${zeroCostLineCount} sold items have no cost set, so profit may be overstated`;
}

export function formatUpdatedLabel(lastUpdatedAtMs: number, nowMs: number): string {
  const elapsedMinutes = Math.max(0, Math.floor((nowMs - lastUpdatedAtMs) / 60_000));
  if (elapsedMinutes < 1) return 'Updated just now';
  if (elapsedMinutes === 1) return 'Updated 1 min ago';
  if (elapsedMinutes < 60) return `Updated ${elapsedMinutes} min ago`;
  return 'Updated over 1 hr ago';
}
