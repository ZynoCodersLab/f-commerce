import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { StockStatus } from '../../../domain/entities/product.entity.js';
import { productVariants, products } from './schema.js';

/** A correlated EXISTS against the active variants of the current product row. */
export function activeVariantExists(businessId: string, extra?: SQL): SQL {
  return sql`exists (select 1 from ${productVariants} where ${productVariants.businessId} = ${businessId} and ${productVariants.productId} = ${products.id} and ${productVariants.archivedAt} is null${extra ? sql` and ${extra}` : sql``})`;
}

/**
 * SQL condition for the derived stock status per AC-6 (0006), AC-4 (0011), and
 * AC-9 (0012). Only active variants (`archived_at IS NULL`) count toward stock
 * and whether the product is variant based. Every branch wraps its outer `OR`
 * in parentheses so callers can safely embed it in `CASE`, `AND`, or `OR`.
 */
export function stockStatusCondition(status: StockStatus, businessId: string): SQL {
  const hasVariants = activeVariantExists(businessId);
  const noVariants = sql`not (${hasVariants})`;
  const hasInStock = activeVariantExists(
    businessId,
    sql`${productVariants.stockCount} > ${products.lowStockThreshold}`,
  );
  const hasLowStock = activeVariantExists(
    businessId,
    sql`${productVariants.stockCount} > 0 and ${productVariants.stockCount} <= ${products.lowStockThreshold}`,
  );
  const allVariantsOut = sql`not (${activeVariantExists(businessId, sql`${productVariants.stockCount} > 0`)})`;

  switch (status) {
    case StockStatus.OUT_OF_STOCK:
      return sql`(((${noVariants}) and ${products.stockCount} = 0) or ((${hasVariants}) and ${allVariantsOut}))`;
    case StockStatus.LOW_STOCK:
      return sql`(((${noVariants}) and ${products.stockCount} > 0 and ${products.stockCount} <= ${products.lowStockThreshold}) or ((${hasVariants}) and ${hasLowStock} and not (${hasInStock})))`;
    case StockStatus.IN_STOCK:
      return sql`(((${noVariants}) and ${products.stockCount} > ${products.lowStockThreshold}) or ((${hasVariants}) and ${hasInStock}))`;
  }
}
