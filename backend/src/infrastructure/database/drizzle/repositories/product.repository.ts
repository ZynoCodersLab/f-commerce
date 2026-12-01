import { and, asc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { getDb } from '../client.js';
import { auditLogs, categories, orderItems, productVariants, products } from '../schema.js';
import { getTenantId } from '../context.js';
import { isUuid } from '../../../../domain/uuid.js';
import {
  Product,
  ProductVariant,
  StockStatus,
} from '../../../../domain/entities/product.entity.js';
import {
  IProductRepository,
  ProductAuditEntry,
  ProductDeleteResult,
  ProductImageWriteResult,
  ProductRecord,
  ProductSearchQuery,
  ProductSearchResult,
  ProductUpdateData,
  SkuOwner,
  VariantTransitionResult,
} from '../../../../domain/repositories/product.repository.js';
import {
  assertMatrixHasActiveVariant,
  countActiveVariants,
} from '../../../../domain/variant-archiving.js';
import { DuplicateSkuError, ProductArchivedError } from '../../../../domain/errors.js';
import { combinationKey } from '../../../../domain/variant-matrix.js';
import { isForeignKeyViolation } from '../../../../application/services/database-errors.js';
import { buildProductSearchCondition } from './product-search.js';

type ProductRow = typeof products.$inferSelect;
type VariantRow = typeof productVariants.$inferSelect;
type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

function skusOf(productSku: string | null | undefined, variants: { sku?: string }[]): string[] {
  return [
    ...(productSku ? [productSku] : []),
    ...variants.flatMap((variant) => (variant.sku ? [variant.sku] : [])),
  ];
}

function toProductVariant(row: VariantRow, orderedVariantIds: Set<string>): ProductVariant {
  return {
    id: row.id,
    combination: row.combination,
    sku: row.sku ?? undefined,
    price: row.price ?? undefined,
    cost: row.cost ?? undefined,
    stockCount: row.stockCount,
    imageUrl: row.imageUrl ?? undefined,
    archivedAt: row.archivedAt ?? null,
    position: row.position ?? null,
    hasOrders: orderedVariantIds.has(row.id),
  };
}

function toProduct(
  row: ProductRow,
  variantRows: VariantRow[],
  orderedVariantIds: Set<string>,
): Product {
  const matrixRows = variantRows
    .filter((variant) => variant.position !== null)
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
  const setAsideRows = variantRows
    .filter((variant) => variant.position === null)
    .sort((left, right) => {
      const timeDiff = (right.archivedAt?.getTime() ?? 0) - (left.archivedAt?.getTime() ?? 0);
      if (timeDiff !== 0) return timeDiff;
      return left.id.localeCompare(right.id);
    });

  return {
    id: row.id,
    businessId: row.businessId,
    name: row.name,
    description: row.description ?? undefined,
    categoryId: row.categoryId,
    sku: row.sku ?? undefined,
    price: row.price,
    cost: row.cost ?? undefined,
    stockCount: row.stockCount,
    lowStockThreshold: row.lowStockThreshold,
    images: row.images,
    options: row.options,
    variants: matrixRows.map((variant) => toProductVariant(variant, orderedVariantIds)),
    setAsideVariants: setAsideRows.map((variant) => toProductVariant(variant, orderedVariantIds)),
    isArchived: row.isArchived,
    archivedAt: row.archivedAt ?? undefined,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** A correlated EXISTS against the active variants of the current product row. */
function activeVariantExists(businessId: string, extra?: SQL): SQL {
  return sql`exists (select 1 from ${productVariants} where ${productVariants.businessId} = ${businessId} and ${productVariants.productId} = ${products.id} and ${productVariants.archivedAt} is null${extra ? sql` and ${extra}` : sql``})`;
}

/**
 * SQL condition for the derived stock status per AC-6 (0006) and AC-4 (0011).
 * Only active variants (archived_at IS NULL) count toward stock and whether the
 * product is variant based. Evaluated before paging so a filtered page cannot
 * be short or wrong.
 */
function stockStatusCondition(status: StockStatus, businessId: string): SQL {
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
      return sql`((${noVariants}) and ${products.stockCount} = 0) or ((${hasVariants}) and ${allVariantsOut})`;
    case StockStatus.LOW_STOCK:
      return sql`((${noVariants}) and ${products.stockCount} > 0 and ${products.stockCount} <= ${products.lowStockThreshold}) or ((${hasVariants}) and ${hasLowStock} and not (${hasInStock}))`;
    case StockStatus.IN_STOCK:
      return sql`((${noVariants}) and ${products.stockCount} > ${products.lowStockThreshold}) or ((${hasVariants}) and ${hasInStock})`;
  }
}

export class DrizzleProductRepository implements IProductRepository {
  async findById(id: string): Promise<ProductRecord | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return null;

    const rows = await getDb()
      .select({ product: products, categoryName: categories.name })
      .from(products)
      .leftJoin(
        categories,
        and(eq(categories.id, products.categoryId), eq(categories.businessId, products.businessId)),
      )
      .where(and(eq(products.id, id), eq(products.businessId, businessId)));
    if (rows.length === 0) return null;

    const variantRows = await getDb()
      .select()
      .from(productVariants)
      .where(and(eq(productVariants.productId, id), eq(productVariants.businessId, businessId)))
      .orderBy(asc(productVariants.position));
    const orderedIds = await this.findOrderedVariantIds(
      getDb(),
      businessId,
      variantRows.map((variant) => variant.id),
    );

    return {
      product: toProduct(rows[0].product, variantRows, orderedIds),
      categoryName: rows[0].categoryName ?? null,
    };
  }

  async insert(data: Product): Promise<Product> {
    const businessId = getTenantId() ?? data.businessId;
    const now = new Date();

    return await getDb().transaction(async (tx) => {
      await this.lockAndCheckSkus(tx, businessId, skusOf(data.sku, data.variants));

      const inserted = await tx
        .insert(products)
        .values({
          businessId,
          categoryId: data.categoryId,
          name: data.name,
          description: data.description ?? null,
          sku: data.sku ?? null,
          price: data.price,
          cost: data.cost ?? null,
          stockCount: data.stockCount,
          lowStockThreshold: data.lowStockThreshold,
          images: data.images,
          options: data.options,
          isArchived: data.isArchived,
          archivedAt: data.archivedAt ?? null,
          version: data.version,
          createdAt: data.createdAt ?? now,
          updatedAt: data.updatedAt ?? now,
        })
        .returning();

      if (inserted.length === 0) {
        throw new Error('Failed to insert product');
      }
      const product = inserted[0];

      if (data.variants.length > 0) {
        await tx.insert(productVariants).values(
          data.variants.map((variant, position) => ({
            businessId,
            productId: product.id,
            combination: variant.combination,
            sku: variant.sku ?? null,
            price: variant.price ?? null,
            cost: variant.cost ?? null,
            stockCount: variant.stockCount,
            imageUrl: variant.imageUrl ?? null,
            position,
          })),
        );
      }

      const variantRows = await tx
        .select()
        .from(productVariants)
        .where(eq(productVariants.productId, product.id))
        .orderBy(asc(productVariants.position));

      return toProduct(product, variantRows, new Set());
    });
  }

  async update(
    id: string,
    expectedVersion: number,
    changes: ProductUpdateData,
    nextVersion: number,
    lockSkus: string[],
    auditActor: { businessId: string; userId: string },
  ): Promise<Product | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return null;

    return await getDb().transaction(async (tx) => {
      await this.lockSkus(tx, businessId, lockSkus);

      const lockedRows = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .for('update');
      if (lockedRows.length === 0) return null;

      const currentProduct = lockedRows[0];
      if (currentProduct.isArchived) {
        throw new ProductArchivedError();
      }
      if (currentProduct.version !== expectedVersion) {
        return null;
      }

      const now = new Date();
      const existing = await tx
        .select()
        .from(productVariants)
        .where(and(eq(productVariants.productId, id), eq(productVariants.businessId, businessId)))
        .orderBy(asc(productVariants.position));

      const targetProductSku = changes.sku !== undefined ? changes.sku : currentProduct.sku;

      if (changes.variants !== undefined) {
        const matrixExisting = existing.filter((variant) => variant.position !== null);
        const setAsideExisting = existing.filter((variant) => variant.position === null);

        const matrixByKey = new Map(
          matrixExisting.map((variant) => [combinationKey(variant.combination), variant]),
        );
        const setAsideByKey = new Map(
          setAsideExisting.map((variant) => [combinationKey(variant.combination), variant]),
        );

        const incoming = changes.variants;
        const incomingKeys = new Set(
          incoming.map((variant) => combinationKey(variant.combination)),
        );

        const retainedMatrix: {
          row: VariantRow;
          variant: ProductVariant;
          position: number;
        }[] = [];
        const returningSetAside: {
          row: VariantRow;
          combination: Record<string, string>;
          position: number;
        }[] = [];
        const newRows: (typeof productVariants.$inferInsert)[] = [];

        let resultingActiveCount = 0;
        for (const [position, variant] of incoming.entries()) {
          const key = combinationKey(variant.combination);
          const matrixMatch = matrixByKey.get(key);
          if (matrixMatch) {
            retainedMatrix.push({ row: matrixMatch, variant, position });
            if (matrixMatch.archivedAt === null) {
              resultingActiveCount += 1;
            }
            continue;
          }

          const setAsideMatch = setAsideByKey.get(key);
          if (setAsideMatch) {
            // Returning set aside rows stay archived and keep their stored SKU,
            // price, cost, stockCount, and imageUrl (AC-5).
            returningSetAside.push({
              row: setAsideMatch,
              combination: variant.combination,
              position,
            });
            continue;
          }

          resultingActiveCount += 1;
          newRows.push({
            businessId,
            productId: id,
            combination: variant.combination,
            sku: variant.sku ?? null,
            price: variant.price ?? null,
            cost: variant.cost ?? null,
            stockCount: variant.stockCount,
            imageUrl: variant.imageUrl ?? null,
            position,
          });
        }

        // AC-6: confirm the resulting non-empty matrix keeps at least one active variant under the lock.
        assertMatrixHasActiveVariant(incoming.length, resultingActiveCount);

        const droppedMatrix = matrixExisting.filter(
          (variant) => !incomingKeys.has(combinationKey(variant.combination)),
        );
        const untouchedSetAside = setAsideExisting.filter(
          (variant) => !incomingKeys.has(combinationKey(variant.combination)),
        );

        const orderedDroppedIds = await this.findOrderedVariantIds(
          tx,
          businessId,
          droppedMatrix.map((variant) => variant.id),
        );
        const toSetAside = droppedMatrix.filter((variant) => orderedDroppedIds.has(variant.id));
        const toDeleteIds = droppedMatrix
          .filter((variant) => !orderedDroppedIds.has(variant.id))
          .map((variant) => variant.id);

        // AC-7: check SKUs held by untouched set aside rows, newly set aside
        // rows, and returning set aside rows (using their stored SKUs) against
        // targetProductSku and all other incoming rows before writing anything.
        const reservedInProduct = new Map<string, { variantId: string; archived: boolean }>();
        for (const row of untouchedSetAside) {
          if (row.sku) {
            reservedInProduct.set(row.sku, {
              variantId: row.id,
              archived: currentProduct.isArchived || row.archivedAt !== null,
            });
          }
        }
        for (const row of toSetAside) {
          if (row.sku) {
            reservedInProduct.set(row.sku, {
              variantId: row.id,
              archived: currentProduct.isArchived || row.archivedAt !== null,
            });
          }
        }
        for (const entry of returningSetAside) {
          if (entry.row.sku) {
            reservedInProduct.set(entry.row.sku, {
              variantId: entry.row.id,
              archived: currentProduct.isArchived || entry.row.archivedAt !== null,
            });
          }
        }

        if (targetProductSku) {
          const owner = reservedInProduct.get(targetProductSku);
          if (owner) {
            throw new DuplicateSkuError(id, owner.variantId, owner.archived);
          }
        }
        for (const entry of retainedMatrix) {
          if (entry.variant.sku) {
            const owner = reservedInProduct.get(entry.variant.sku);
            if (owner) {
              throw new DuplicateSkuError(id, owner.variantId, owner.archived);
            }
          }
        }
        for (const row of newRows) {
          if (row.sku) {
            const owner = reservedInProduct.get(row.sku);
            if (owner) {
              throw new DuplicateSkuError(id, owner.variantId, owner.archived);
            }
          }
        }

        const externalTargetSkus = [
          ...(targetProductSku ? [targetProductSku] : []),
          ...retainedMatrix.flatMap((entry) => (entry.variant.sku ? [entry.variant.sku] : [])),
          ...newRows.flatMap((row) => (row.sku ? [row.sku] : [])),
          ...returningSetAside.flatMap((entry) => (entry.row.sku ? [entry.row.sku] : [])),
        ];
        const externalOwners = await this.findSkuOwnersWith(tx, businessId, externalTargetSkus, id);
        for (const owner of externalOwners.values()) {
          throw new DuplicateSkuError(owner.productId, owner.variantId, owner.archived);
        }

        // Step A: hard delete never-ordered dropped matrix rows.
        if (toDeleteIds.length > 0) {
          await tx
            .delete(productVariants)
            .where(
              and(
                eq(productVariants.productId, id),
                eq(productVariants.businessId, businessId),
                inArray(productVariants.id, toDeleteIds),
              ),
            );
        }

        // Step B: set aside ordered dropped matrix rows (position = null,
        // archived_at = coalesce(archived_at, now)) and write one audit row per
        // set aside variant (AC-5, AC-16).
        if (toSetAside.length > 0) {
          const setAsideIds = toSetAside.map((variant) => variant.id);
          await tx
            .update(productVariants)
            .set({
              position: null,
              archivedAt: sql`coalesce(${productVariants.archivedAt}, ${now})`,
              updatedAt: now,
            })
            .where(
              and(
                eq(productVariants.productId, id),
                eq(productVariants.businessId, businessId),
                inArray(productVariants.id, setAsideIds),
              ),
            );

          await tx.insert(auditLogs).values(
            toSetAside.map((variant) => ({
              businessId: auditActor.businessId,
              userId: auditActor.userId,
              action: 'VARIANT_SET_ASIDE',
              entityType: 'PRODUCT_VARIANT',
              entityId: variant.id,
            })),
          );
        }

        // Step C: move retained matrix rows out of final position/SKU space so
        // position and SKU swaps between retained rows cannot collide. Untouched
        // and returning set aside rows keep position NULL / their stored SKUs.
        if (retainedMatrix.length > 0) {
          await tx
            .update(productVariants)
            .set({
              sku: null,
              position: sql`${productVariants.position} + 1000`,
            })
            .where(
              and(
                eq(productVariants.productId, id),
                eq(productVariants.businessId, businessId),
                inArray(
                  productVariants.id,
                  retainedMatrix.map((entry) => entry.row.id),
                ),
              ),
            );
        }

        // Step D: bulk update retained matrix rows (preserving archived_at).
        if (retainedMatrix.length > 0) {
          const rows = retainedMatrix.map((entry) => {
            const match = entry.row;
            const variant = entry.variant;
            const imageUrl =
              variant.imageUrl !== undefined ? variant.imageUrl : (match.imageUrl ?? null);
            const changed =
              combinationKey(match.combination) !== combinationKey(variant.combination) ||
              (match.sku ?? null) !== (variant.sku ?? null) ||
              (match.price ?? null) !== (variant.price ?? null) ||
              (match.cost ?? null) !== (variant.cost ?? null) ||
              match.stockCount !== variant.stockCount ||
              (match.imageUrl ?? null) !== imageUrl ||
              match.position !== entry.position;

            return sql`(
              ${match.id}::uuid,
              ${JSON.stringify(variant.combination)}::jsonb,
              ${variant.sku ?? null}::text,
              ${variant.price ?? null}::integer,
              ${variant.cost ?? null}::integer,
              ${variant.stockCount}::integer,
              ${imageUrl}::text,
              ${entry.position}::integer,
              ${changed}::boolean
            )`;
          });

          await tx.execute(sql`
            update ${productVariants} as v
            set
              combination = data.combination,
              sku = data.sku,
              price = data.price,
              cost = data.cost,
              stock_count = data.stock_count,
              image_url = data.image_url,
              position = data.position,
              updated_at = case when data.changed then ${now} else v.updated_at end
            from (values ${sql.join(rows, sql`, `)})
              as data(id, combination, sku, price, cost, stock_count, image_url, position, changed)
            where v.id = data.id
              and v.product_id = ${id}
              and v.business_id = ${businessId}
          `);
        }

        // Step E: bring returning set aside rows back into the matrix, updating
        // only combination casing, position, and updatedAt (stored SKU, price,
        // cost, stockCount, imageUrl, and archivedAt remain untouched).
        if (returningSetAside.length > 0) {
          const rows = returningSetAside.map(
            (entry) => sql`(
              ${entry.row.id}::uuid,
              ${JSON.stringify(entry.combination)}::jsonb,
              ${entry.position}::integer
            )`,
          );
          await tx.execute(sql`
            update ${productVariants} as v
            set
              combination = data.combination,
              position = data.position,
              updated_at = ${now}
            from (values ${sql.join(rows, sql`, `)})
              as data(id, combination, position)
            where v.id = data.id
              and v.product_id = ${id}
              and v.business_id = ${businessId}
          `);
        }

        // Step F: insert brand new active matrix rows.
        if (newRows.length > 0) {
          await tx.insert(productVariants).values(newRows);
        }
      } else if (targetProductSku) {
        // Variants untouched, but product SKU may be changing: check set aside
        // and matrix rows of this product and other products.
        const selfConflict = existing.find((variant) => variant.sku === targetProductSku);
        if (selfConflict) {
          throw new DuplicateSkuError(
            id,
            selfConflict.id,
            currentProduct.isArchived || selfConflict.archivedAt !== null,
          );
        }
        const externalOwners = await this.findSkuOwnersWith(tx, businessId, [targetProductSku], id);
        for (const owner of externalOwners.values()) {
          throw new DuplicateSkuError(owner.productId, owner.variantId, owner.archived);
        }
      }

      const setParams: Record<string, unknown> = {
        version: nextVersion,
        updatedAt: now,
      };
      for (const [field, value] of Object.entries(changes)) {
        if (field === 'variants') continue;
        if (value === null) {
          setParams[field] = null;
        } else if (value !== undefined) {
          setParams[field] = value;
        }
      }

      const updated = await tx
        .update(products)
        .set(setParams)
        .where(
          and(
            eq(products.id, id),
            eq(products.businessId, businessId),
            eq(products.version, expectedVersion),
          ),
        )
        .returning();

      if (updated.length === 0) return null;

      return await this.withVariants(tx, updated[0], businessId);
    });
  }

  async search(query: ProductSearchQuery): Promise<ProductSearchResult> {
    const businessId = getTenantId();
    if (!businessId) {
      return { items: [], hasMore: false };
    }

    const conditions: SQL[] = [eq(products.businessId, businessId)];
    if (!query.includeArchived) {
      conditions.push(eq(products.isArchived, false));
    }

    if (query.q !== '') {
      const searchCondition = buildProductSearchCondition(query.q);
      if (searchCondition) conditions.push(searchCondition);
    }

    if (query.categoryId !== null) {
      conditions.push(eq(products.categoryId, query.categoryId));
    }

    if (query.stockStatus !== null) {
      conditions.push(stockStatusCondition(query.stockStatus, businessId));
    }

    if (query.name !== undefined && query.id !== undefined && isUuid(query.id)) {
      const cursorCondition = or(
        sql`lower(${products.name}) > lower(${query.name})`,
        and(sql`lower(${products.name}) = lower(${query.name})`, gt(products.id, query.id)),
      );
      if (cursorCondition) conditions.push(cursorCondition);
    }

    const rows = await getDb()
      .select({ product: products, categoryName: categories.name })
      .from(products)
      .leftJoin(
        categories,
        and(eq(categories.id, products.categoryId), eq(categories.businessId, products.businessId)),
      )
      .where(and(...conditions))
      .orderBy(sql`lower(${products.name}) asc`, asc(products.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;

    const ids = page.map((row) => row.product.id);
    const variantRows =
      ids.length === 0
        ? []
        : await getDb()
            .select()
            .from(productVariants)
            .where(
              and(
                eq(productVariants.businessId, businessId),
                inArray(productVariants.productId, ids),
              ),
            )
            .orderBy(asc(productVariants.productId), asc(productVariants.position));

    const variantsByProduct = new Map<string, VariantRow[]>();
    for (const variant of variantRows) {
      const list = variantsByProduct.get(variant.productId);
      if (list) list.push(variant);
      else variantsByProduct.set(variant.productId, [variant]);
    }
    const orderedIds = await this.findOrderedVariantIds(
      getDb(),
      businessId,
      variantRows.map((variant) => variant.id),
    );

    return {
      items: page.map((row) => ({
        product: toProduct(row.product, variantsByProduct.get(row.product.id) ?? [], orderedIds),
        categoryName: row.categoryName ?? null,
      })),
      hasMore,
    };
  }

  async findSkuOwners(skus: string[], excludeProductId?: string): Promise<Map<string, SkuOwner>> {
    return await getDb().transaction(async (tx) =>
      this.findSkuOwnersWith(tx, getTenantId(), skus, excludeProductId),
    );
  }

  async checkSkuAvailability(
    skus: string[],
    excludeProductId?: string,
  ): Promise<Map<string, SkuOwner>> {
    const businessId = getTenantId();
    if (!businessId) return new Map();
    return await getDb().transaction(async (tx) => {
      await this.lockSkus(tx, businessId, skus);
      return await this.findSkuOwnersWith(tx, businessId, skus, excludeProductId);
    });
  }

  /** Batch lookup shared by the pre-check and the locked backstop. */
  private async findSkuOwnersWith(
    tx: DbTransaction,
    businessId: string | null | undefined,
    skus: string[],
    excludeProductId?: string,
  ): Promise<Map<string, SkuOwner>> {
    const owners = new Map<string, SkuOwner>();
    if (!businessId || skus.length === 0) return owners;

    const unique = Array.from(new Set(skus));
    const productConditions = [eq(products.businessId, businessId), inArray(products.sku, unique)];
    if (excludeProductId && isUuid(excludeProductId)) {
      productConditions.push(ne(products.id, excludeProductId));
    }

    const productRows = await tx
      .select({ id: products.id, sku: products.sku, archived: products.isArchived })
      .from(products)
      .where(and(...productConditions));

    for (const row of productRows) {
      if (row.sku) {
        owners.set(row.sku, {
          productId: row.id,
          variantId: null,
          archived: row.archived,
        });
      }
    }

    const variantConditions = [
      eq(productVariants.businessId, businessId),
      inArray(productVariants.sku, unique),
    ];
    if (excludeProductId && isUuid(excludeProductId)) {
      variantConditions.push(ne(productVariants.productId, excludeProductId));
    }

    const variantRows = await tx
      .select({
        variantId: productVariants.id,
        productId: productVariants.productId,
        sku: productVariants.sku,
        archived: sql<boolean>`(${products.isArchived} OR ${productVariants.archivedAt} IS NOT NULL)`,
      })
      .from(productVariants)
      .innerJoin(
        products,
        and(
          eq(products.id, productVariants.productId),
          eq(products.businessId, productVariants.businessId),
        ),
      )
      .where(and(...variantConditions));

    for (const row of variantRows) {
      if (row.sku && !owners.has(row.sku)) {
        owners.set(row.sku, {
          productId: row.productId,
          variantId: row.variantId,
          archived: row.archived,
        });
      }
    }

    return owners;
  }

  /**
   * Serialize SKU writers per business with transaction scoped advisory
   * locks. A 64-bit hash of (business, sku) avoids the collision risk of the
   * 32-bit hashtext pair, and sorted acquisition keeps writers deadlock free.
   */
  private async lockSkus(tx: DbTransaction, businessId: string, skus: string[]): Promise<void> {
    const unique = Array.from(new Set(skus)).sort();
    for (const sku of unique) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`${businessId}:${sku}`}, 0))`,
      );
    }
  }

  /**
   * Lock the full set of current and target SKUs, then re-check both tables.
   * Taking the current SKUs too means a writer releasing a SKU and a writer
   * taking it serialize instead of producing a false DUPLICATE_SKU.
   */
  private async lockAndCheckSkus(
    tx: DbTransaction,
    businessId: string,
    skus: string[],
    excludeProductId?: string,
  ): Promise<void> {
    await this.lockSkus(tx, businessId, skus);

    const owners = await this.findSkuOwnersWith(tx, businessId, skus, excludeProductId);
    for (const owner of owners.values()) {
      throw new DuplicateSkuError(owner.productId, owner.variantId, owner.archived);
    }
  }

  async countOrderItems(productId: string): Promise<number> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(productId)) return 0;

    const counted = await getDb()
      .select({ count: sql<number>`count(*)` })
      .from(orderItems)
      .where(and(eq(orderItems.businessId, businessId), eq(orderItems.productId, productId)));
    return Number(counted[0]?.count ?? 0);
  }

  async appendImages(
    id: string,
    urls: string[],
    maxImages: number,
    expectedVersion?: number,
  ): Promise<ProductImageWriteResult> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return { status: 'notFound' };

    return await getDb().transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .for('update');
      if (rows.length === 0) return { status: 'notFound' };
      if (rows[0].isArchived) return { status: 'archived' };
      if (expectedVersion !== undefined && rows[0].version !== expectedVersion) {
        return { status: 'changed' };
      }
      if (rows[0].images.length + urls.length > maxImages) {
        return { status: 'limit' };
      }

      const updated = await tx
        .update(products)
        .set({
          images: [...rows[0].images, ...urls],
          version: sql`${products.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .returning();

      return {
        status: 'ok',
        product: await this.withVariants(tx, updated[0], businessId),
      };
    });
  }

  async removeImageAt(
    id: string,
    index: number,
    expectedVersion?: number,
  ): Promise<ProductImageWriteResult> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return { status: 'notFound' };

    return await getDb().transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .for('update');
      if (rows.length === 0) return { status: 'notFound' };
      if (rows[0].isArchived) return { status: 'archived' };
      if (expectedVersion !== undefined && rows[0].version !== expectedVersion) {
        return { status: 'changed' };
      }
      if (!Number.isInteger(index) || index < 0 || index >= rows[0].images.length) {
        return { status: 'range' };
      }

      const images = [...rows[0].images];
      images.splice(index, 1);
      const updated = await tx
        .update(products)
        .set({
          images,
          version: sql`${products.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .returning();

      return {
        status: 'ok',
        product: await this.withVariants(tx, updated[0], businessId),
      };
    });
  }

  async setVariantImage(
    id: string,
    position: number,
    imageUrl: string,
    expectedVersion?: number,
  ): Promise<ProductImageWriteResult> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return { status: 'notFound' };

    return await getDb().transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .for('update');
      if (rows.length === 0) return { status: 'notFound' };
      if (rows[0].isArchived) return { status: 'archived' };
      if (expectedVersion !== undefined && rows[0].version !== expectedVersion) {
        return { status: 'changed' };
      }

      const current = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.productId, id),
            eq(productVariants.businessId, businessId),
            eq(productVariants.position, position),
          ),
        )
        .limit(1);
      if (current.length === 0) return { status: 'range' };

      if (current[0].imageUrl === imageUrl) {
        return {
          status: 'ok',
          product: await this.withVariants(tx, rows[0], businessId),
        };
      }

      const now = new Date();
      await tx
        .update(productVariants)
        .set({ imageUrl, updatedAt: now })
        .where(
          and(
            eq(productVariants.id, current[0].id),
            eq(productVariants.productId, id),
            eq(productVariants.businessId, businessId),
          ),
        );

      const updated = await tx
        .update(products)
        .set({ version: sql`${products.version} + 1`, updatedAt: now })
        .where(and(eq(products.id, id), eq(products.businessId, businessId)))
        .returning();

      return {
        status: 'ok',
        product: await this.withVariants(tx, updated[0], businessId),
      };
    });
  }

  private async findOrderedVariantIds(
    executor: Pick<DbTransaction, 'selectDistinct'>,
    businessId: string,
    variantIds: string[],
  ): Promise<Set<string>> {
    if (variantIds.length === 0) return new Set();
    const rows = await executor
      .selectDistinct({ variantId: orderItems.variantId })
      .from(orderItems)
      .where(and(eq(orderItems.businessId, businessId), inArray(orderItems.variantId, variantIds)));
    return new Set(rows.map((row) => row.variantId).filter((id): id is string => id !== null));
  }

  private async withVariants(
    tx: DbTransaction,
    product: ProductRow,
    businessId: string,
  ): Promise<Product> {
    const variantRows = await tx
      .select()
      .from(productVariants)
      .where(
        and(eq(productVariants.productId, product.id), eq(productVariants.businessId, businessId)),
      )
      .orderBy(asc(productVariants.position));
    const orderedIds = await this.findOrderedVariantIds(
      tx,
      businessId,
      variantRows.map((variant) => variant.id),
    );
    return toProduct(product, variantRows, orderedIds);
  }

  async archiveWithAudit(
    id: string,
    expectedVersion: number,
    audit: ProductAuditEntry,
  ): Promise<Product | null> {
    return this.applyTransition(id, expectedVersion, audit, (now) => ({
      isArchived: true,
      archivedAt: now,
      version: expectedVersion + 1,
      updatedAt: now,
    }));
  }

  async restoreWithAudit(
    id: string,
    expectedVersion: number,
    audit: ProductAuditEntry,
  ): Promise<Product | null> {
    return this.applyTransition(id, expectedVersion, audit, (now) => ({
      isArchived: false,
      archivedAt: null,
      version: expectedVersion + 1,
      updatedAt: now,
    }));
  }

  async deleteWithAudit(
    id: string,
    expectedVersion: number,
    audit: ProductAuditEntry,
  ): Promise<ProductDeleteResult> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return 'stale';

    try {
      return await getDb().transaction(async (tx) => {
        const counted = await tx
          .select({ count: sql<number>`count(*)` })
          .from(orderItems)
          .where(and(eq(orderItems.businessId, businessId), eq(orderItems.productId, id)));
        if (Number(counted[0]?.count ?? 0) > 0) return 'inUse';

        const deleted = await tx
          .delete(products)
          .where(
            and(
              eq(products.id, id),
              eq(products.businessId, businessId),
              eq(products.version, expectedVersion),
            ),
          )
          .returning({ id: products.id });
        if (deleted.length === 0) return 'stale';

        await tx.insert(auditLogs).values({
          businessId: audit.businessId,
          userId: audit.userId,
          action: audit.action,
          entityType: audit.entityType,
          entityId: audit.entityId,
        });
        return 'deleted';
      });
    } catch (error) {
      // A concurrent order item (or inventory row) can win the FK check after
      // the guard count. Treat it as in use instead of a 500.
      if (isForeignKeyViolation(error)) return 'inUse';
      throw error;
    }
  }

  /**
   * Apply an archive or restore and write its audit entry in one transaction,
   * so a failure in either write leaves neither committed.
   */
  private async applyTransition(
    id: string,
    expectedVersion: number,
    audit: ProductAuditEntry,
    buildChanges: (now: Date) => Partial<typeof products.$inferInsert>,
  ): Promise<Product | null> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(id)) return null;

    return await getDb().transaction(async (tx) => {
      const now = new Date();
      const updated = await tx
        .update(products)
        .set(buildChanges(now))
        .where(
          and(
            eq(products.id, id),
            eq(products.businessId, businessId),
            eq(products.version, expectedVersion),
          ),
        )
        .returning();
      if (updated.length === 0) return null;

      await tx.insert(auditLogs).values({
        businessId: audit.businessId,
        userId: audit.userId,
        action: audit.action,
        entityType: audit.entityType,
        entityId: audit.entityId,
      });

      const variantRows = await tx
        .select()
        .from(productVariants)
        .where(and(eq(productVariants.productId, id), eq(productVariants.businessId, businessId)))
        .orderBy(asc(productVariants.position));
      const orderedIds = await this.findOrderedVariantIds(
        tx,
        businessId,
        variantRows.map((variant) => variant.id),
      );

      return toProduct(updated[0], variantRows, orderedIds);
    });
  }

  async variantExists(productId: string, variantId: string): Promise<boolean> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(productId) || !isUuid(variantId)) return false;

    const rows = await getDb()
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.id, variantId),
          eq(productVariants.productId, productId),
          eq(productVariants.businessId, businessId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async archiveVariantWithAudit(
    productId: string,
    variantId: string,
    expectedVersion: number,
    audit: ProductAuditEntry,
  ): Promise<VariantTransitionResult> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(productId) || !isUuid(variantId)) {
      return { status: 'notFound' };
    }

    return await getDb().transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.businessId, businessId)))
        .for('update');
      if (locked.length === 0) return { status: 'notFound' };
      const product = locked[0];

      const variantRows = await tx
        .select()
        .from(productVariants)
        .where(
          and(eq(productVariants.productId, productId), eq(productVariants.businessId, businessId)),
        );
      const target = variantRows.find((variant) => variant.id === variantId);
      if (!target) return { status: 'notFound' };

      if (product.isArchived) return { status: 'productArchived' };
      if (target.archivedAt !== null) return { status: 'variantArchived' };
      if (product.version !== expectedVersion) return { status: 'changed' };
      if (countActiveVariants(variantRows) <= 1) return { status: 'lastActive' };

      const now = new Date();
      await tx
        .update(productVariants)
        .set({ archivedAt: now, updatedAt: now })
        .where(
          and(
            eq(productVariants.id, variantId),
            eq(productVariants.productId, productId),
            eq(productVariants.businessId, businessId),
          ),
        );

      const updated = await tx
        .update(products)
        .set({ version: expectedVersion + 1, updatedAt: now })
        .where(and(eq(products.id, productId), eq(products.businessId, businessId)))
        .returning();

      await tx.insert(auditLogs).values({
        businessId: audit.businessId,
        userId: audit.userId,
        action: audit.action,
        entityType: audit.entityType,
        entityId: audit.entityId,
      });

      const categoryRows = await tx
        .select({ name: categories.name })
        .from(categories)
        .where(and(eq(categories.id, product.categoryId), eq(categories.businessId, businessId)))
        .limit(1);

      const refreshed = await this.withVariants(tx, updated[0], businessId);
      return {
        status: 'ok',
        product: refreshed,
        categoryName: categoryRows[0]?.name ?? null,
      };
    });
  }

  async restoreVariantWithAudit(
    productId: string,
    variantId: string,
    expectedVersion: number,
    audit: ProductAuditEntry,
  ): Promise<VariantTransitionResult> {
    const businessId = getTenantId();
    if (!businessId || !isUuid(productId) || !isUuid(variantId)) {
      return { status: 'notFound' };
    }

    return await getDb().transaction(async (tx) => {
      const locked = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.businessId, businessId)))
        .for('update');
      if (locked.length === 0) return { status: 'notFound' };
      const product = locked[0];

      const variantRows = await tx
        .select()
        .from(productVariants)
        .where(
          and(eq(productVariants.productId, productId), eq(productVariants.businessId, businessId)),
        );
      const target = variantRows.find((variant) => variant.id === variantId);
      if (!target) return { status: 'notFound' };

      if (product.isArchived) return { status: 'productArchived' };
      if (target.archivedAt === null) return { status: 'variantNotArchived' };
      if (target.position === null) {
        return {
          status: 'variantNotInMatrix',
          variant: toProductVariant(target, new Set()),
          options: product.options,
        };
      }
      if (product.version !== expectedVersion) return { status: 'changed' };

      const now = new Date();
      await tx
        .update(productVariants)
        .set({ archivedAt: null, updatedAt: now })
        .where(
          and(
            eq(productVariants.id, variantId),
            eq(productVariants.productId, productId),
            eq(productVariants.businessId, businessId),
          ),
        );

      const updated = await tx
        .update(products)
        .set({ version: expectedVersion + 1, updatedAt: now })
        .where(and(eq(products.id, productId), eq(products.businessId, businessId)))
        .returning();

      await tx.insert(auditLogs).values({
        businessId: audit.businessId,
        userId: audit.userId,
        action: audit.action,
        entityType: audit.entityType,
        entityId: audit.entityId,
      });

      const categoryRows = await tx
        .select({ name: categories.name })
        .from(categories)
        .where(and(eq(categories.id, product.categoryId), eq(categories.businessId, businessId)))
        .limit(1);

      const refreshed = await this.withVariants(tx, updated[0], businessId);
      return {
        status: 'ok',
        product: refreshed,
        categoryName: categoryRows[0]?.name ?? null,
      };
    });
  }
}
