import type { ProductStockStatus, OrderStatusType } from '@f-commerce/contracts';
import { ORDER_ACTIVE_STATUSES } from './order-form';
import { DEFAULT_TIME_ZONE, getDateTimeFormatter, normalizeTimeZone } from './timezone';

export const STOCK_STATUS_LABEL: Record<ProductStockStatus, string> = {
  inStock: 'In stock',
  lowStock: 'Low stock',
  outOfStock: 'Out of stock',
};

export function formatMoney(value: number | null | undefined, currency: string): string {
  if (value === null || value === undefined) return '—';
  const amount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
  return currency === '' ? amount : `${amount} ${currency}`;
}

export function formatDateTime(value: string, timeZone: string = DEFAULT_TIME_ZONE): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const zone = normalizeTimeZone(timeZone);
  try {
    return getDateTimeFormatter(`dateTime|${zone}`, 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(date);
  } catch {
    return date.toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: DEFAULT_TIME_ZONE,
    });
  }
}

/**
 * Format a stored `YYYY-MM-DD` promise as a calendar day. The string is split
 * by hand, never parsed into a `Date`, so the shown day never shifts with a
 * timezone. The month names come from `formatDateTime` on a fixed UTC date so
 * the label matches the rest of the console.
 */
export function formatDateOnly(value: string | null | undefined): string | null {
  if (!value) return null;
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  const monthLabel = MONTH_LABELS[Number(month) - 1];
  if (!monthLabel) return value;
  return `${monthLabel} ${Number(day)}, ${year}`;
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * True when a promise is set, already before the business's today, and the
 * order is still working. A day that is today is not overdue.
 */
export function isOverdue(
  deliveryDeadline: string | null | undefined,
  status: OrderStatusType,
  today: string,
): boolean {
  if (!deliveryDeadline) return false;
  if (!ORDER_ACTIVE_STATUSES.includes(status)) return false;
  return deliveryDeadline < today;
}

export function combinationLabel(
  combination: Record<string, string>,
  options?: { name: string }[],
): string {
  const entries = Object.entries(combination).filter(
    ([, value]) => typeof value === 'string' && value !== '',
  );
  if (entries.length === 0) return '';

  if (options === undefined) {
    return entries.map(([, value]) => value).join(' / ');
  }

  const entryByLowerKey = new Map<string, string>();
  for (const [key, value] of entries) {
    const lower = key.toLowerCase();
    if (!entryByLowerKey.has(lower)) {
      entryByLowerKey.set(lower, value);
    }
  }

  const ordered: string[] = [];
  const consumed = new Set<string>();
  for (const option of options) {
    const lower = option.name.toLowerCase();
    if (consumed.has(lower)) continue;
    const matched = entryByLowerKey.get(lower);
    if (matched !== undefined) {
      ordered.push(matched);
      consumed.add(lower);
    }
  }

  const remaining = entries
    .filter(([key]) => !consumed.has(key.toLowerCase()))
    .sort(([left], [right]) => left.toLowerCase().localeCompare(right.toLowerCase()))
    .map(([, value]) => value);

  return [...ordered, ...remaining].join(' / ');
}

/**
 * Shared variant count label per spec 0011 AC-15:
 * - "1 variant" or "{n} variants" counting active rows
 * - appends " · {m} archived" when archived matrix plus set aside rows exist
 * - null for a non-variant product (zero active rows), even when set aside rows exist
 */
export function formatVariantCount(product: {
  variants: readonly { archivedAt: string | null }[];
  setAsideVariants: readonly { archivedAt: string | null }[];
}): string | null {
  const activeCount = product.variants.filter((variant) => variant.archivedAt === null).length;
  if (activeCount === 0) return null;

  const archivedCount =
    product.variants.filter((variant) => variant.archivedAt !== null).length +
    product.setAsideVariants.length;
  const base = activeCount === 1 ? '1 variant' : `${activeCount} variants`;
  return archivedCount > 0 ? `${base} · ${archivedCount} archived` : base;
}

/**
 * AC-13 frontend twin of the backend set aside restore hint helper.
 */
export function buildSetAsideRestoreHint(
  combination: Record<string, string>,
  options: { name: string; values: string[] }[],
): string {
  const combinationEntries = Object.entries(combination);
  const combinationKeySet = new Set(combinationEntries.map(([name]) => name.toLowerCase()));

  for (const option of options) {
    if (!combinationKeySet.has(option.name.toLowerCase())) {
      return `This variant was set aside before ${option.name} was added, so it can't come back`;
    }
  }

  const optionsByLowerName = new Map(options.map((option) => [option.name.toLowerCase(), option]));

  const clauses: string[] = [];
  for (const [optName, optValue] of combinationEntries) {
    const matchedOption = optionsByLowerName.get(optName.toLowerCase());
    if (!matchedOption) {
      clauses.push(`Add the ${optName} option back first`);
      continue;
    }
    const hasValue = matchedOption.values.some(
      (candidate) => candidate.toLowerCase() === optValue.toLowerCase(),
    );
    if (!hasValue) {
      clauses.push(`Add ${optValue} back to ${matchedOption.name} first`);
    }
  }

  if (clauses.length === 0) {
    return 'Add the missing option values back first';
  }
  return clauses.join('; ');
}
