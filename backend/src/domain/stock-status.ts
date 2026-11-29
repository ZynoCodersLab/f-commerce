import { StockStatus, VariantStockStatus } from './entities/product.entity.js';

/**
 * Derived stock status for a single item with a stock count and threshold.
 * - outOfStock when stockCount is 0
 * - lowStock when stockCount > 0 and stockCount <= lowStockThreshold
 * - inStock when stockCount > lowStockThreshold
 */
export function deriveStockStatus(stockCount: number, lowStockThreshold: number): StockStatus {
  if (stockCount <= 0) return StockStatus.OUT_OF_STOCK;
  if (stockCount <= lowStockThreshold) return StockStatus.LOW_STOCK;
  return StockStatus.IN_STOCK;
}

/**
 * Derived stock status for a variant product, counting only active variants:
 * - outOfStock when every active variant is out
 * - lowStock when at least one active variant is low and none are in stock
 * - inStock when at least one active variant is in stock
 */
export function deriveVariantProductStatus(
  variants: { stockCount: number; archivedAt?: Date | null }[],
  lowStockThreshold: number,
): StockStatus {
  const active = variants.filter((variant) => variant.archivedAt == null);
  const statuses = active.map((v) => deriveStockStatus(v.stockCount, lowStockThreshold));

  const hasInStock = statuses.some((s) => s === StockStatus.IN_STOCK);
  const allOutOfStock = statuses.every((s) => s === StockStatus.OUT_OF_STOCK);

  if (allOutOfStock) return StockStatus.OUT_OF_STOCK;
  if (hasInStock) return StockStatus.IN_STOCK;
  return StockStatus.LOW_STOCK;
}

/**
 * Aggregate stock status for a product, considering whether it has active variants.
 * A product counts as variant based only when it has at least one active variant;
 * otherwise it uses the product-level stockCount (AC-4).
 */
export function deriveProductStockStatus(
  stockCount: number,
  lowStockThreshold: number,
  variants: { stockCount: number; archivedAt?: Date | null }[],
): StockStatus {
  const active = variants.filter((variant) => variant.archivedAt == null);
  if (active.length === 0) {
    return deriveStockStatus(stockCount, lowStockThreshold);
  }
  return deriveVariantProductStatus(active, lowStockThreshold);
}

/**
 * Compute per-variant stock statuses for display (every variant derives its own
 * status from its own count regardless of archive state).
 */
export function deriveVariantStatuses(
  variants: { stockCount: number }[],
  lowStockThreshold: number,
): VariantStockStatus[] {
  return variants.map((variant, index) => ({
    index,
    status: deriveStockStatus(variant.stockCount, lowStockThreshold),
    stockCount: variant.stockCount,
  }));
}

/**
 * Sum of active variant stock counts, used for availableStock on variant products.
 */
export function sumVariantStock(
  variants: { stockCount: number; archivedAt?: Date | null }[],
): number {
  return variants
    .filter((variant) => variant.archivedAt == null)
    .reduce((sum, v) => sum + Math.max(0, v.stockCount), 0);
}
