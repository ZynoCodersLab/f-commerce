import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { StockStatus } from '../../../domain/entities/product.entity.js';
import {
  activeVariantExists,
  availableStockSql,
  stockStatusCondition,
} from './stock-status-sql.js';

const pgDialect = new PgDialect();
const BIZ = '00000000-0000-0000-0000-0000000002a1';

describe('stock-status-sql', () => {
  // covers: AC-9
  it('wraps every stockStatusCondition branch outer OR in parentheses and qualifies outer products columns (AC-9)', () => {
    for (const status of [StockStatus.OUT_OF_STOCK, StockStatus.LOW_STOCK, StockStatus.IN_STOCK]) {
      const compiled = pgDialect.sqlToQuery(stockStatusCondition(status, BIZ));
      const trimmed = compiled.sql.trim();

      expect(trimmed.startsWith('(')).toBe(true);
      expect(trimmed.endsWith(')')).toBe(true);
      expect(trimmed).toContain('"products"."id"');
      expect(trimmed).toContain('"product_variants"."archived_at" is null');
      expect(compiled.params).toContain(BIZ);
    }
  });

  // covers: AC-9
  it('builds activeVariantExists and availableStockSql scoped to active non-archived variants with bigint sums (AC-9)', () => {
    const existsQuery = pgDialect.sqlToQuery(activeVariantExists(BIZ));
    expect(existsQuery.sql).toContain('"product_variants"."business_id"');
    expect(existsQuery.sql).toContain('"product_variants"."product_id" = "products"."id"');
    expect(existsQuery.sql).toContain('"product_variants"."archived_at" is null');

    const availableQuery = pgDialect.sqlToQuery(availableStockSql(BIZ));
    expect(availableQuery.sql).toContain('sum("product_variants"."stock_count")::bigint');
    expect(availableQuery.sql).toContain('"products"."stock_count"::bigint');
    expect(availableQuery.params).toEqual([BIZ, BIZ]);
  });
});
