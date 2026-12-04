import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { StockStatus } from '../../../domain/entities/product.entity.js';
import { productVariants } from './schema.js';

// Always qualify outer `products` and inner `product_variants` columns explicitly
// inside correlated subqueries so single-table queries (which omit table prefixes
// in Drizzle) never bind `id` or `stock_count` to the inner table by mistake.
const OUTER_PRODUCT_ID = sql.raw('"products"."id"');
const OUTER_PRODUCT_STOCK = sql.raw('"products"."stock_count"');
const OUTER_PRODUCT_THRESHOLD = sql.raw('"products"."low_stock_threshold"');
const VARIANT_BUSINESS_ID = sql.raw('"product_variants"."business_id"');
const VARIANT_PRODUCT_ID = sql.raw('"product_variants"."product_id"');
const VARIANT_STOCK = sql.raw('"product_variants"."stock_count"');
const VARIANT_ARCHIVED_AT = sql.raw('"product_variants"."archived_at"');

/** A correlated EXISTS against the active variants of the current product row. */
export function activeVariantExists(businessId: string, extra?: SQL): SQL {
  return sql`exists (select 1 from ${productVariants} where ${VARIANT_BUSINESS_ID} = ${businessId} and ${VARIANT_PRODUCT_ID} = ${OUTER_PRODUCT_ID} and ${VARIANT_ARCHIVED_AT} is null${extra ? sql` and ${extra}` : sql``})`;
}

/**
 * Available stock for the current `products` row: `products.stock_count` when
 * the product has no active variants, else the sum of active variant stock.
 */
export function availableStockSql(businessId: string): SQL<string> {
  const hasVariants = activeVariantExists(businessId);
  return sql<string>`(case when ${hasVariants} then coalesce((select sum(${VARIANT_STOCK})::bigint from ${productVariants} where ${VARIANT_BUSINESS_ID} = ${businessId} and ${VARIANT_PRODUCT_ID} = ${OUTER_PRODUCT_ID} and ${VARIANT_ARCHIVED_AT} is null), 0)::bigint else ${OUTER_PRODUCT_STOCK}::bigint end)`;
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
    sql`${VARIANT_STOCK} > ${OUTER_PRODUCT_THRESHOLD}`,
  );
  const hasLowStock = activeVariantExists(
    businessId,
    sql`${VARIANT_STOCK} > 0 and ${VARIANT_STOCK} <= ${OUTER_PRODUCT_THRESHOLD}`,
  );
  const allVariantsOut = sql`not (${activeVariantExists(businessId, sql`${VARIANT_STOCK} > 0`)})`;

  switch (status) {
    case StockStatus.OUT_OF_STOCK:
      return sql`(((${noVariants}) and ${OUTER_PRODUCT_STOCK} = 0) or ((${hasVariants}) and ${allVariantsOut}))`;
    case StockStatus.LOW_STOCK:
      return sql`(((${noVariants}) and ${OUTER_PRODUCT_STOCK} > 0 and ${OUTER_PRODUCT_STOCK} <= ${OUTER_PRODUCT_THRESHOLD}) or ((${hasVariants}) and ${hasLowStock} and not (${hasInStock})))`;
    case StockStatus.IN_STOCK:
      return sql`(((${noVariants}) and ${OUTER_PRODUCT_STOCK} > ${OUTER_PRODUCT_THRESHOLD}) or ((${hasVariants}) and ${hasInStock}))`;
  }
}
