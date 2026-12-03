import { DASHBOARD_RANGES, type DashboardRange } from '@f-commerce/contracts';

export const DASHBOARD_RANGE_OPTIONS: readonly { value: DashboardRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
];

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
