import { ProductOption, ProductVariant } from './entities/product.entity.js';
import {
  LastActiveVariantError,
  ProductVariantArchivedError,
  VariantNotArchivedError,
  VariantNotInMatrixError,
} from './errors.js';

export type VariantLifecycleState = 'active' | 'archived' | 'setAside';

export function isActiveVariant(variant: { archivedAt?: Date | null }): boolean {
  return variant.archivedAt == null;
}

export function isSetAsideVariant(variant: {
  archivedAt?: Date | null;
  position?: number | null;
}): boolean {
  return variant.archivedAt != null && variant.position == null;
}

export function variantLifecycleState(variant: {
  archivedAt?: Date | null;
  position?: number | null;
}): VariantLifecycleState {
  if (variant.archivedAt == null) return 'active';
  return variant.position == null ? 'setAside' : 'archived';
}

export function countActiveVariants(variants: { archivedAt?: Date | null }[]): number {
  let count = 0;
  for (const variant of variants) {
    if (isActiveVariant(variant)) count += 1;
  }
  return count;
}

/**
 * Format a variant's display label in the product's option order (matching option
 * names case-insensitively), appending any unmatched stored combination values
 * in deterministic key order so partial option removal never drops values.
 */
export function formatVariantLabel(
  options: { name: string }[],
  combination: Record<string, string>,
): string | null {
  const entries = Object.entries(combination).filter(
    ([, value]) => typeof value === 'string' && value !== '',
  );
  if (entries.length === 0) return null;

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

  const parts = [...ordered, ...remaining];
  return parts.length > 0 ? parts.join(' / ') : null;
}

/**
 * AC-13 & AC-3 shared hint rules for a set aside variant that cannot be
 * restored directly until the product's options include its combination again.
 *
 * Rules (case-insensitive option name and value comparison):
 * 1. If the product has gained any option name not present in the stored
 *    combination, return only:
 *    "This variant was set aside before {option} was added, so it can't come back"
 *    naming the first such option in product.options order.
 * 2. Otherwise, emit one clause per missing combination entry in combination
 *    entry order:
 *    - option name missing -> "Add the {option} option back first"
 *    - option value missing -> "Add {value} back to {option} first" (using the
 *      product option's current name casing)
 *    Joined with "; ".
 */
export function buildSetAsideRestoreHint(
  combination: Record<string, string>,
  options: ProductOption[],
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

/**
 * Pre-version state guard for archiving a variant (AC-2).
 */
export function assertVariantNotAlreadyArchived(variant: { archivedAt?: Date | null }): void {
  if (!isActiveVariant(variant)) {
    throw new ProductVariantArchivedError();
  }
}

/**
 * Post-version invariant guard: a variant product must keep at least one active
 * variant (AC-2, AC-6).
 */
export function assertNotLastActiveVariant(activeCount: number): void {
  if (activeCount <= 1) {
    throw new LastActiveVariantError();
  }
}

/**
 * Pre-version state guard for restoring a variant (AC-3).
 */
export function assertVariantCanBeRestored(
  variant: Pick<ProductVariant, 'archivedAt' | 'position' | 'combination'>,
  options: ProductOption[],
): void {
  if (isActiveVariant(variant)) {
    throw new VariantNotArchivedError();
  }
  if (variant.position == null) {
    throw new VariantNotInMatrixError(buildSetAsideRestoreHint(variant.combination, options));
  }
}

/**
 * Guard for PATCH: a non-empty resulting matrix must contain at least one
 * active variant (AC-6).
 */
export function assertMatrixHasActiveVariant(
  resultingMatrixLength: number,
  activeCount: number,
): void {
  if (resultingMatrixLength > 0 && activeCount < 1) {
    throw new LastActiveVariantError(
      'A variant product must keep at least one active variant. Archive the product instead',
    );
  }
}
