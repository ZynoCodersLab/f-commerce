import { OrderItem } from './entities/order.entity.js';
import { ValidationError, VariantArchivedError } from './errors.js';
import type {
  OrderCatalogProduct,
  OrderCatalogVariant,
  OrderCreateLineInput,
  OrderEditLineInput,
  OrderWriteItem,
} from './repositories/order.repository.js';
import { formatVariantLabel } from './variant-archiving.js';

export const MAX_MONEY_TOTAL = 2_000_000_000;

export interface OrderCatalogMap {
  productById: Map<string, OrderCatalogProduct>;
  variantById: Map<string, OrderCatalogVariant>;
}

interface ResolvedLine {
  id?: string;
  productId: string;
  variantId: string | null;
  productNameSnapshot: string;
  variantLabelSnapshot: string | null;
  priceSnapshot: number;
  costSnapshot: number;
  quantity: number;
}

/** Resolve one catalog reference against a loaded catalog map (AC-9). */
export function resolveCatalogLine(
  productId: string,
  variantId: string | null,
  quantity: number,
  unitPrice: number | undefined,
  catalog: OrderCatalogMap,
): { line: ResolvedLine; archivedError: VariantArchivedError | null } {
  const product = catalog.productById.get(productId);
  if (!product || product.isArchived) throw new ValidationError(['items']);

  const variant = variantId === null ? undefined : catalog.variantById.get(variantId);
  if (variantId !== null && (!variant || variant.productId !== product.id)) {
    throw new ValidationError(['items']);
  }

  const label = variant ? formatVariantLabel(product.options, variant.combination) : null;
  const archivedError =
    variant !== undefined && variant.archivedAt !== null
      ? new VariantArchivedError(product.id, variant.id, label ?? 'Variant')
      : null;

  return {
    line: {
      productId: product.id,
      variantId,
      productNameSnapshot: product.name,
      variantLabelSnapshot: label,
      priceSnapshot: unitPrice ?? variant?.price ?? product.price,
      costSnapshot: variant?.cost ?? product.cost ?? 0,
      quantity,
    },
    archivedError,
  };
}

/** Merge lines that share a product and variant, keeping first occurrence order. */
export function mergeOrderLines(entries: ResolvedLine[]): OrderWriteItem[] {
  const merged = new Map<string, ResolvedLine>();
  const order: string[] = [];

  for (const entry of entries) {
    const key = `${entry.productId}:${entry.variantId ?? ''}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...entry });
      order.push(key);
      continue;
    }

    if (existing.priceSnapshot !== entry.priceSnapshot) {
      throw new ValidationError(['items'], 'Lines for the same item must share one unit price');
    }
    existing.quantity += entry.quantity;
    if (existing.quantity > 1000) {
      throw new ValidationError(['items'], 'A merged quantity must stay between 1 and 1000');
    }
    // Keep line identity when any occurrence of the pair names an existing line.
    if (existing.id === undefined && entry.id !== undefined) {
      existing.id = entry.id;
    }
  }

  if (merged.size > 50) {
    throw new ValidationError(['items'], 'An order may have at most 50 lines');
  }

  return order.map((key, index) => {
    const line = merged.get(key)!;
    return {
      ...line,
      subtotal: line.priceSnapshot * line.quantity,
      position: index,
    };
  });
}

export interface ResolvedOrderLinesResult {
  items: OrderWriteItem[];
  archivedError: VariantArchivedError | null;
}

/**
 * Resolve and merge create lines against a catalog snapshot. Returns the first
 * archived variant error instead of throwing early so callers can run total
 * and discount 400 checks before surfacing 409 VARIANT_ARCHIVED (AC-9).
 */
export function resolveCreateOrderLines(
  inputs: OrderCreateLineInput[],
  catalog: OrderCatalogMap,
): ResolvedOrderLinesResult {
  const resolvedLines: ResolvedLine[] = [];
  let firstArchivedError: VariantArchivedError | null = null;

  for (const item of inputs) {
    const { line, archivedError } = resolveCatalogLine(
      item.productId,
      item.variantId,
      item.quantity,
      item.unitPrice,
      catalog,
    );
    if (archivedError && !firstArchivedError) {
      firstArchivedError = archivedError;
    }
    resolvedLines.push(line);
  }

  return { items: mergeOrderLines(resolvedLines), archivedError: firstArchivedError };
}

/**
 * Resolve and merge edit lines against stored lines and a catalog snapshot.
 * Returns the first archived variant error instead of throwing early so callers
 * can run total and discount 400 checks before surfacing 409 VARIANT_ARCHIVED
 * (AC-9).
 */
export function resolveEditOrderLines(
  current: OrderItem[],
  inputs: OrderEditLineInput[],
  catalog: OrderCatalogMap,
): ResolvedOrderLinesResult {
  const currentById = new Map(current.map((item) => [item.id, item]));
  const seenLineIds = new Set<string>();
  const entries: ResolvedLine[] = [];
  let firstArchivedError: VariantArchivedError | null = null;

  for (const input of inputs) {
    if (input.lineId === undefined) {
      const { line, archivedError } = resolveCatalogLine(
        input.productId,
        input.variantId,
        input.quantity,
        input.unitPrice,
        catalog,
      );
      if (archivedError && !firstArchivedError) {
        firstArchivedError = archivedError;
      }
      entries.push(line);
      continue;
    }

    if (seenLineIds.has(input.lineId)) throw new ValidationError(['items']);
    seenLineIds.add(input.lineId);

    const stored = currentById.get(input.lineId);
    if (!stored) throw new ValidationError(['items']);
    if (input.productId !== stored.productId || input.variantId !== (stored.variantId ?? null)) {
      throw new ValidationError(['items']);
    }

    entries.push({
      id: stored.id,
      productId: stored.productId,
      variantId: stored.variantId ?? null,
      productNameSnapshot: stored.productNameSnapshot,
      variantLabelSnapshot: stored.variantLabelSnapshot ?? null,
      priceSnapshot: input.unitPrice ?? stored.priceSnapshot,
      costSnapshot: stored.costSnapshot,
      quantity: input.quantity,
    });
  }

  return { items: mergeOrderLines(entries), archivedError: firstArchivedError };
}

/** Compute order subtotal and total, enforcing money and discount bounds. */
export function computeOrderTotals(
  lines: { priceSnapshot: number; quantity: number }[],
  deliveryFee: number,
  discount: number,
): { subtotal: number; total: number } {
  const subtotal = lines.reduce((sum, line) => sum + line.priceSnapshot * line.quantity, 0);
  if (subtotal > MAX_MONEY_TOTAL) {
    throw new ValidationError(['items'], 'The order subtotal is above the allowed limit');
  }
  if (discount > subtotal + deliveryFee) {
    throw new ValidationError(['discount'], 'The discount cannot exceed the subtotal');
  }
  const total = subtotal + deliveryFee - discount;
  if (total > MAX_MONEY_TOTAL) {
    throw new ValidationError(['total'], 'The order total is above the allowed limit');
  }
  return { subtotal, total };
}

/** True when a resolved edit line list differs from the order's current lines. */
export function orderItemsChanged(current: OrderItem[], next: OrderWriteItem[]): boolean {
  if (current.length !== next.length) return true;
  for (let index = 0; index < next.length; index += 1) {
    const stored = current[index];
    const incoming = next[index];
    if (incoming.id === undefined || incoming.id !== stored.id) return true;
    if (incoming.productId !== stored.productId) return true;
    if (incoming.variantId !== (stored.variantId ?? null)) return true;
    if (incoming.quantity !== stored.quantity) return true;
    if (incoming.priceSnapshot !== stored.priceSnapshot) return true;
    if (incoming.position !== stored.position) return true;
  }
  return false;
}
