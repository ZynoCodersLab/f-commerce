import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

vi.mock('cloudinary', () => {
  let uploadCount = 0;
  return {
    v2: {
      config: vi.fn(),
      uploader: {
        upload_stream: vi.fn(
          (
            _options: unknown,
            callback: (
              error: Error | null,
              result: { secure_url: string; public_id: string } | null,
            ) => void,
          ) => ({
            end: () => {
              uploadCount += 1;
              callback(null, {
                secure_url: `https://res.cloudinary.com/demo/image/upload/variant-archiving-${uploadCount}.png`,
                public_id: `variant-archiving-${uploadCount}`,
              });
            },
          }),
        ),
        destroy: vi.fn().mockResolvedValue({ result: 'ok' }),
      },
    },
  };
});

vi.mock('../middlewares/rate-limit.middleware.js', () => ({
  uploadRateLimiter: (
    _req: import('express').Request,
    _res: import('express').Response,
    next: import('express').NextFunction,
  ) => next(),
}));

import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import { and, eq } from 'drizzle-orm';
import { categoryRouter } from './category.controller.js';
import { productRouter } from './product.controller.js';
import { orderRouter } from './order.controller.js';
import { paymentRouter } from './payment.controller.js';
import { config } from '../../infrastructure/config.js';
import { getDb } from '../../infrastructure/database/drizzle/client.js';
import {
  auditLogs,
  businesses,
  customers,
  orderItems,
  productVariants,
  users,
} from '../../infrastructure/database/drizzle/schema.js';
import {
  startPg,
  stopPg,
  resetDatabase,
  seedMembership,
  getTestPool,
} from '../../test-support/pg-test-database.js';
import { runWithContext } from '../../infrastructure/database/drizzle/context.js';
import { DrizzleOrderRepository } from '../../infrastructure/database/drizzle/repositories/order.repository.js';
import { DrizzleProductRepository } from '../../infrastructure/database/drizzle/repositories/product.repository.js';
import { DuplicateSkuError, ValidationError } from '../../domain/errors.js';
import type { ProductDto, VariantDto } from '@f-commerce/contracts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_FOLDER = path.resolve(HERE, '..', '..', '..', 'drizzle', 'migrations');

const app = express();
app.use(express.json());
app.use('/api/categories', categoryRouter);
app.use('/api/products', productRouter);
app.use('/api/orders', orderRouter);
app.use('/api/payments', paymentRouter);

const BIZ = '00000000-0000-0000-0000-0000000021a1';
const OTHER_BIZ = '00000000-0000-0000-0000-0000000021b2';
const OWNER = '00000000-0000-0000-0000-0000000021c3';
const STAFF = '00000000-0000-0000-0000-0000000021d4';
const OUTSIDER = '00000000-0000-0000-0000-0000000021e5';
const BROKEN_AUDIT_USER = '00000000-0000-0000-0000-0000000021f6';

const PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function tokenFor(
  userId: string,
  memberships: { businessId: string; role: 'OWNER' | 'STAFF' }[],
): string {
  return jwt.sign({ userId, memberships }, config.JWT_SECRET);
}

const OWNER_TOKEN = tokenFor(OWNER, [{ businessId: BIZ, role: 'OWNER' }]);
const STAFF_TOKEN = tokenFor(STAFF, [{ businessId: BIZ, role: 'STAFF' }]);
const OUTSIDER_TOKEN = tokenFor(OUTSIDER, [{ businessId: OTHER_BIZ, role: 'OWNER' }]);
const BROKEN_AUDIT_TOKEN = tokenFor(BROKEN_AUDIT_USER, [{ businessId: BIZ, role: 'OWNER' }]);

function as(token: string, businessId = BIZ) {
  return { authorization: `Bearer ${token}`, 'x-business-id': businessId };
}

function inBiz<T>(businessId: string, fn: () => Promise<T>): Promise<T> {
  return runWithContext({ userId: OWNER, businessId, role: 'OWNER' }, async () => await fn());
}

let phoneSeq = 0;
function nextPhone(): string {
  phoneSeq += 1;
  return `+88018${String(phoneSeq).padStart(8, '0')}`;
}

async function seedBusiness(businessId: string): Promise<void> {
  await getDb()
    .insert(businesses)
    .values({ id: businessId, name: `Business ${businessId}`, currency: 'BDT' });
}

async function seedUser(id: string, name: string): Promise<void> {
  await getDb()
    .insert(users)
    .values({ id, email: `${id}@example.com`, name })
    .onConflictDoNothing();
}

async function seedCustomer(businessId = BIZ, name = 'Buyer One'): Promise<string> {
  const rows = await getDb()
    .insert(customers)
    .values({
      businessId,
      name,
      phone: nextPhone(),
      address: '12 Market Road',
    })
    .returning({ id: customers.id });
  return rows[0].id;
}

async function createCategory(
  name: string,
  token = OWNER_TOKEN,
  businessId = BIZ,
): Promise<string> {
  const res = await request(app).post('/api/categories').set(as(token, businessId)).send({ name });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}

async function createVariantProduct(
  categoryId: string,
  overrides: Record<string, unknown> = {},
  token = OWNER_TOKEN,
  businessId = BIZ,
): Promise<ProductDto> {
  const res = await request(app)
    .post('/api/products')
    .set(as(token, businessId))
    .send({
      name: 'Cotton Polo',
      categoryId,
      sku: 'POLO-MAIN',
      price: 1000,
      cost: 600,
      lowStockThreshold: 5,
      options: [
        { name: 'Color', values: ['Red', 'Blue'] },
        { name: 'Size', values: ['S', 'XL'] },
      ],
      variants: [
        {
          combination: { Color: 'Red', Size: 'S' },
          sku: 'POLO-RED-S',
          price: 1050,
          cost: 610,
          stockCount: 8,
        },
        {
          combination: { Color: 'Red', Size: 'XL' },
          sku: 'POLO-RED-XL',
          price: 1150,
          cost: 650,
          stockCount: 12,
        },
        {
          combination: { Color: 'Blue', Size: 'S' },
          sku: 'POLO-BLUE-S',
          price: 1000,
          cost: 600,
          stockCount: 4,
        },
        {
          combination: { Color: 'Blue', Size: 'XL' },
          sku: 'POLO-BLUE-XL',
          price: 1100,
          cost: 620,
          stockCount: 10,
        },
      ],
      ...overrides,
    });
  expect(res.status).toBe(201);
  return res.body.data as ProductDto;
}

function findVariant(product: ProductDto, color: string, size: string): VariantDto {
  const found = product.variants.find(
    (v) => v.combination.Color === color && v.combination.Size === size,
  );
  if (!found || !found.id) {
    throw new Error(`Variant ${color} / ${size} not found`);
  }
  return found;
}

async function createOrderForVariant(
  customerId: string,
  productId: string,
  variantId: string,
  extra: Record<string, unknown> = {},
  token = OWNER_TOKEN,
) {
  return request(app)
    .post('/api/orders')
    .set(as(token))
    .send({
      customerId,
      source: 'DIRECT',
      items: [{ productId, variantId, quantity: 1 }],
      ...extra,
    });
}

async function variantAudits(variantId: string) {
  return inBiz(BIZ, async () => {
    return getDb()
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.businessId, BIZ),
          eq(auditLogs.entityType, 'PRODUCT_VARIANT'),
          eq(auditLogs.entityId, variantId),
        ),
      );
  });
}

function migrationScratchUrl(dbName: string): { adminUrl: string; targetUrl: string } {
  const base = new URL(process.env.DATABASE_URL ?? config.DATABASE_URL);
  const admin = new URL(base.toString());
  admin.pathname = '/postgres';
  const target = new URL(base.toString());
  target.pathname = `/${dbName}`;
  return { adminUrl: admin.toString(), targetUrl: target.toString() };
}

async function runMigrationFiles(pool: Pool, files: string[]): Promise<void> {
  for (const file of files) {
    const raw = await fs.readFile(path.join(MIGRATIONS_FOLDER, file), 'utf8');
    const statements = raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      await pool.query(stmt);
    }
  }
}

describe('product variant archiving routes against PostgreSQL (spec 0011)', () => {
  beforeAll(async () => {
    await startPg();
  }, 60_000);

  afterAll(async () => {
    await stopPg();
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedBusiness(BIZ);
    await seedBusiness(OTHER_BIZ);
    await seedUser(OWNER, 'Maya Owner');
    await seedUser(STAFF, 'Sami Staff');
    await seedUser(OUTSIDER, 'Other Owner');
    await seedUser(BROKEN_AUDIT_USER, 'Broken Audit');
    await seedMembership(BIZ, OWNER, 'OWNER');
    await seedMembership(BIZ, STAFF, 'STAFF');
    await seedMembership(OTHER_BIZ, OUTSIDER, 'OWNER');
  });

  describe('archive & restore happy path, stock exclusion, and check order (AC-2, AC-3, AC-4, AC-8, AC-12, AC-16)', () => {
    it('archives and restores a variant preserving identity/SKU/stock/image, excludes archived stock, and writes audit rows', async () => {
      const catId = await createCategory('Shirts');
      const created = await createVariantProduct(catId);
      const redXl = findVariant(created, 'Red', 'XL');

      // Upload a variant image on Red / XL (position 1) before archiving.
      const withImg = await request(app)
        .post(`/api/products/${created.id}/variants/1/image`)
        .set(as(OWNER_TOKEN))
        .field('version', String(created.version))
        .attach('image', PNG_BUFFER, 'red-xl.png');
      expect(withImg.status).toBe(200);
      const beforeArchive = withImg.body.data as ProductDto;
      const imageUrl = beforeArchive.variants[1].imageUrl;
      expect(imageUrl).toBeTruthy();
      expect(beforeArchive.availableStock).toBe(34); // 8 + 12 + 4 + 10

      // Archive Red / XL (AC-2)
      const archivedRes = await request(app)
        .post(`/api/products/${created.id}/variants/${redXl.id}/archive`)
        .set(as(STAFF_TOKEN))
        .send({ version: beforeArchive.version });
      expect(archivedRes.status).toBe(200);
      const archivedProduct = archivedRes.body.data as ProductDto;
      expect(archivedProduct.version).toBe(beforeArchive.version + 1);
      expect(archivedProduct.availableStock).toBe(22); // 8 + 4 + 10 (12 excluded)
      expect(archivedProduct.setAsideVariants).toEqual([]);

      const archivedRow = archivedProduct.variants[1];
      expect(archivedRow.id).toBe(redXl.id);
      expect(archivedRow.sku).toBe('POLO-RED-XL');
      expect(archivedRow.price).toBe(1150);
      expect(archivedRow.cost).toBe(650);
      expect(archivedRow.stockCount).toBe(12);
      expect(archivedRow.stockStatus).toBe('inStock'); // own status still derived (AC-4)
      expect(archivedRow.imageUrl).toBe(imageUrl);
      expect(archivedRow.archivedAt).toBeTruthy();

      // Archived matrix row still supports index-based image upload (AC-12)
      const reImg = await request(app)
        .post(`/api/products/${created.id}/variants/1/image`)
        .set(as(OWNER_TOKEN))
        .field('version', String(archivedProduct.version))
        .attach('image', PNG_BUFFER, 'red-xl-2.png');
      expect(reImg.status).toBe(200);
      const afterImg = reImg.body.data as ProductDto;
      expect(afterImg.variants[1].imageUrl).not.toBe(imageUrl);
      expect(afterImg.variants[1].archivedAt).toBe(archivedRow.archivedAt);

      // Archive Red / S (stock 8) and Blue / XL (stock 10) so only Blue / S (stock 4 <= threshold 5) stays active -> product becomes lowStock!
      const redS = findVariant(afterImg, 'Red', 'S');
      const blueXl = findVariant(afterImg, 'Blue', 'XL');
      const a2 = await request(app)
        .post(`/api/products/${created.id}/variants/${redS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: afterImg.version });
      expect(a2.status).toBe(200);
      const a3 = await request(app)
        .post(`/api/products/${created.id}/variants/${blueXl.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: a2.body.data.version });
      expect(a3.status).toBe(200);
      const lowProduct = a3.body.data as ProductDto;
      expect(lowProduct.availableStock).toBe(4);
      expect(lowProduct.stockStatus).toBe('lowStock');

      // List filter stockStatus=lowStock matches; stockStatus=inStock excludes it (AC-4)
      const lowList = await request(app)
        .get('/api/products?stockStatus=lowStock')
        .set(as(OWNER_TOKEN));
      expect(lowList.status).toBe(200);
      expect(lowList.body.data.items.map((p: ProductDto) => p.id)).toContain(created.id);

      const inStockList = await request(app)
        .get('/api/products?stockStatus=inStock')
        .set(as(OWNER_TOKEN));
      expect(inStockList.status).toBe(200);
      expect(inStockList.body.data.items.map((p: ProductDto) => p.id)).not.toContain(created.id);

      // Trying to archive the last remaining active variant (Blue / S) returns 409 LAST_ACTIVE_VARIANT (AC-2)
      const blueS = findVariant(lowProduct, 'Blue', 'S');
      const lastActiveRes = await request(app)
        .post(`/api/products/${created.id}/variants/${blueS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: lowProduct.version });
      expect(lastActiveRes.status).toBe(409);
      expect(lastActiveRes.body.error).toBe('LAST_ACTIVE_VARIANT');
      expect(lastActiveRes.body.message).toMatch(/archive the (whole )?product instead/i);

      // Restore Red / XL (AC-3)
      const restoredRes = await request(app)
        .post(`/api/products/${created.id}/variants/${redXl.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: lowProduct.version });
      expect(restoredRes.status).toBe(200);
      const restoredProduct = restoredRes.body.data as ProductDto;
      expect(restoredProduct.version).toBe(lowProduct.version + 1);
      expect(restoredProduct.availableStock).toBe(16); // 4 + 12
      expect(restoredProduct.stockStatus).toBe('inStock');
      expect(restoredProduct.variants[1]).toMatchObject({
        id: redXl.id,
        sku: 'POLO-RED-XL',
        price: 1150,
        cost: 650,
        stockCount: 12,
        archivedAt: null,
      });

      // Audit rows recorded atomically with userId and PRODUCT_VARIANT entityType (AC-16)
      const audits = await variantAudits(redXl.id as string);
      expect(audits.map((a) => ({ action: a.action, userId: a.userId }))).toEqual(
        expect.arrayContaining([
          { action: 'VARIANT_ARCHIVED', userId: STAFF },
          { action: 'VARIANT_RESTORED', userId: OWNER },
        ]),
      );
      expect(audits).toHaveLength(2);
    });

    it('enforces exact AC-2 and AC-3 check ordering (404 before 400 body validation, then PRODUCT_ARCHIVED, state, version, last active)', async () => {
      const catId = await createCategory('Shirts');
      const prodA = await createVariantProduct(catId, { sku: 'A-MAIN' });
      const prodB = await createVariantProduct(catId, {
        name: 'Other Polo',
        sku: 'B-MAIN',
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'B-S', stockCount: 2 },
          { combination: { Size: 'M' }, sku: 'B-M', stockCount: 2 },
        ],
      });
      const redS = findVariant(prodA, 'Red', 'S');
      const otherVariant = prodB.variants[0];

      // 404 runs BEFORE 400 body validation (sending invalid/missing body!)
      for (const action of ['archive', 'restore'] as const) {
        const badProd = await request(app)
          .post(`/api/products/not-a-uuid/variants/${redS.id}/${action}`)
          .set(as(OWNER_TOKEN))
          .send({});
        expect(badProd.status).toBe(404);
        expect(badProd.body.error).toBe('NOT_FOUND');

        const badVar = await request(app)
          .post(`/api/products/${prodA.id}/variants/not-a-uuid/${action}`)
          .set(as(OWNER_TOKEN))
          .send({});
        expect(badVar.status).toBe(404);

        const wrongProd = await request(app)
          .post(`/api/products/${prodA.id}/variants/${otherVariant.id}/${action}`)
          .set(as(OWNER_TOKEN))
          .send({});
        expect(wrongProd.status).toBe(404);

        // Now valid path IDs, missing/invalid version -> 400 VALIDATION_ERROR fields: ['version']
        const missingVersion = await request(app)
          .post(`/api/products/${prodA.id}/variants/${redS.id}/${action}`)
          .set(as(OWNER_TOKEN))
          .send({});
        expect(missingVersion.status).toBe(400);
        expect(missingVersion.body.error).toBe('VALIDATION_ERROR');
        expect(missingVersion.body.fields).toEqual(['version']);

        const floatVersion = await request(app)
          .post(`/api/products/${prodA.id}/variants/${redS.id}/${action}`)
          .set(as(OWNER_TOKEN))
          .send({ version: 1.5 });
        expect(floatVersion.status).toBe(400);
        expect(floatVersion.body.fields).toEqual(['version']);
      }

      // Restore on active variant -> VARIANT_NOT_ARCHIVED beats stale version!
      const notArchived = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: 999 });
      expect(notArchived.status).toBe(409);
      expect(notArchived.body.error).toBe('VARIANT_NOT_ARCHIVED');

      // Archive with stale version on active variant -> PRODUCT_CHANGED
      const staleArchive = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: 999 });
      expect(staleArchive.status).toBe(409);
      expect(staleArchive.body.error).toBe('PRODUCT_CHANGED');

      // Archive Red / S cleanly, then test already-archived beats stale version
      const a1 = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: prodA.version });
      expect(a1.status).toBe(200);

      const alreadyArchived = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: 999 });
      expect(alreadyArchived.status).toBe(409);
      expect(alreadyArchived.body.error).toBe('VARIANT_ARCHIVED');

      // Restore with stale version on archived variant -> PRODUCT_CHANGED
      const staleRestore = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: 1 });
      expect(staleRestore.status).toBe(409);
      expect(staleRestore.body.error).toBe('PRODUCT_CHANGED');

      // Archive whole product -> PRODUCT_ARCHIVED beats variant state and stale version!
      const prodArchived = await request(app)
        .post(`/api/products/${prodA.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: a1.body.data.version });
      expect(prodArchived.status).toBe(200);

      const onArchivedProd1 = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: 999 });
      expect(onArchivedProd1.status).toBe(409);
      expect(onArchivedProd1.body.error).toBe('PRODUCT_ARCHIVED');

      const onArchivedProd2 = await request(app)
        .post(`/api/products/${prodA.id}/variants/${redS.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: 999 });
      expect(onArchivedProd2.status).toBe(409);
      expect(onArchivedProd2.body.error).toBe('PRODUCT_ARCHIVED');
    });
  });

  describe('PATCH set aside, returning rows, SKU reservation, and non-variant switch (AC-5, AC-6, AC-7, AC-8, AC-13, AC-16)', () => {
    it('sets aside ordered dropped rows, deletes unordered rows, preserves returning row values, and builds AC-13 restore errors', async () => {
      const catId = await createCategory('Shirts');
      const customerId = await seedCustomer();
      const created = await createVariantProduct(catId);
      const redXl = findVariant(created, 'Red', 'XL');
      const blueS = findVariant(created, 'Blue', 'S');

      // Place an order referencing Red / XL so hasOrders = true for Red / XL only
      const orderRes = await createOrderForVariant(customerId, created.id, redXl.id as string);
      expect(orderRes.status).toBe(201);

      const loaded = await request(app).get(`/api/products/${created.id}`).set(as(OWNER_TOKEN));
      expect(loaded.status).toBe(200);
      const loadedProd = loaded.body.data as ProductDto;
      expect(findVariant(loadedProd, 'Red', 'XL').hasOrders).toBe(true);
      expect(findVariant(loadedProd, 'Red', 'S').hasOrders).toBe(false);

      // Remove Red from Color via PATCH (as STAFF to verify editor userId on audit row)
      const dropRed = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(STAFF_TOKEN))
        .send({
          version: loadedProd.version,
          options: [
            { name: 'Color', values: ['Blue'] },
            { name: 'Size', values: ['S', 'XL'] },
          ],
          variants: [
            { combination: { Color: 'Blue', Size: 'S' }, sku: 'POLO-BLUE-S', stockCount: 4 },
            { combination: { Color: 'Blue', Size: 'XL' }, sku: 'POLO-BLUE-XL', stockCount: 10 },
          ],
        });
      expect(dropRed.status).toBe(200);
      const afterDrop = dropRed.body.data as ProductDto;
      expect(afterDrop.variants).toHaveLength(2);
      expect(afterDrop.setAsideVariants).toHaveLength(1);
      expect(afterDrop.setAsideVariants[0]).toMatchObject({
        id: redXl.id,
        sku: 'POLO-RED-XL',
        price: 1150,
        cost: 650,
        stockCount: 12,
        hasOrders: true,
      });
      expect(afterDrop.setAsideVariants[0].archivedAt).toBeTruthy();

      // Red / S was never ordered -> hard deleted
      const dbVariants = await inBiz(BIZ, () =>
        getDb().select().from(productVariants).where(eq(productVariants.productId, created.id)),
      );
      expect(dbVariants).toHaveLength(3); // Blue/S, Blue/XL, Red/XL (set aside)

      // VARIANT_SET_ASIDE audit row carries STAFF userId (AC-16)
      const audits = await variantAudits(redXl.id as string);
      expect(audits).toHaveLength(1);
      expect(audits[0].action).toBe('VARIANT_SET_ASIDE');
      expect(audits[0].userId).toBe(STAFF);

      // Restore on set-aside variant returns 409 VARIANT_NOT_IN_MATRIX with AC-13 hint (AC-3)
      const restoreSetAside = await request(app)
        .post(`/api/products/${created.id}/variants/${redXl.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: 999 }); // VARIANT_NOT_IN_MATRIX runs before version check
      expect(restoreSetAside.status).toBe(409);
      expect(restoreSetAside.body.error).toBe('VARIANT_NOT_IN_MATRIX');
      expect(restoreSetAside.body.message).toBe('Add Red back to Color first');

      // Archive on set-aside variant returns 409 VARIANT_ARCHIVED
      const archiveSetAside = await request(app)
        .post(`/api/products/${created.id}/variants/${redXl.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: afterDrop.version });
      expect(archiveSetAside.status).toBe(409);
      expect(archiveSetAside.body.error).toBe('VARIANT_ARCHIVED');

      // Create another product owning SKU "OTHER-SKU" to verify returning set-aside row ignores incoming SKU
      const otherProd = await createVariantProduct(catId, {
        name: 'Other Item',
        sku: 'OTHER-SKU',
        options: [],
        variants: [],
        stockCount: 5,
      });
      expect(otherProd.sku).toBe('OTHER-SKU');

      // Add Red back via PATCH, sending blank/conflicting values for Red / XL.
      // Server must bring Red / XL back ARCHIVED with its stored SKU/price/cost/stock and NOT fail with DUPLICATE_SKU on ignored incoming SKU!
      const bringBack = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: afterDrop.version,
          options: [
            { name: 'Color', values: ['Red', 'Blue'] },
            { name: 'Size', values: ['S', 'XL'] },
          ],
          variants: [
            { combination: { Color: 'Red', Size: 'S' }, sku: 'POLO-RED-S-NEW', stockCount: 3 },
            {
              combination: { Color: 'Red', Size: 'XL' },
              sku: 'OTHER-SKU', // must be ignored!
              price: 1,
              cost: 1,
              stockCount: 0,
            },
            { combination: { Color: 'Blue', Size: 'S' }, sku: 'POLO-BLUE-S', stockCount: 4 },
            { combination: { Color: 'Blue', Size: 'XL' }, sku: 'POLO-BLUE-XL', stockCount: 10 },
          ],
        });
      expect(bringBack.status).toBe(200);
      const returned = bringBack.body.data as ProductDto;
      expect(returned.setAsideVariants).toEqual([]);
      const returnedRedXl = findVariant(returned, 'Red', 'XL');
      expect(returnedRedXl).toMatchObject({
        id: redXl.id,
        sku: 'POLO-RED-XL',
        price: 1150,
        cost: 650,
        stockCount: 12,
        hasOrders: true,
      });
      expect(returnedRedXl.archivedAt).toBe(afterDrop.setAsideVariants[0].archivedAt);

      // Archived matrix row stays editable via PATCH and stays archived (AC-5)
      const editArchivedMatrix = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: returned.version,
          options: returned.options,
          variants: returned.variants.map((v) =>
            v.id === redXl.id
              ? {
                  combination: v.combination,
                  sku: 'POLO-RED-XL',
                  price: 1300,
                  cost: 700,
                  stockCount: 20,
                  archivedAt: null, // ignored
                }
              : {
                  combination: v.combination,
                  sku: v.sku ?? undefined,
                  price: v.price ?? undefined,
                  cost: v.cost ?? undefined,
                  stockCount: v.stockCount,
                },
          ),
        });
      expect(editArchivedMatrix.status).toBe(200);
      const editedArchived = findVariant(editArchivedMatrix.body.data as ProductDto, 'Red', 'XL');
      expect(editedArchived.price).toBe(1300);
      expect(editedArchived.stockCount).toBe(20);
      expect(editedArchived.archivedAt).toBe(returnedRedXl.archivedAt);

      // Drop already-archived ordered matrix row -> preserves earlier archivedAt timestamp (AC-5)
      const dropAgain = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: editArchivedMatrix.body.data.version,
          options: [
            { name: 'Color', values: ['Blue'] },
            { name: 'Size', values: ['S', 'XL'] },
          ],
          variants: [
            { combination: { Color: 'Blue', Size: 'S' }, sku: 'POLO-BLUE-S', stockCount: 4 },
            { combination: { Color: 'Blue', Size: 'XL' }, sku: 'POLO-BLUE-XL', stockCount: 10 },
          ],
        });
      expect(dropAgain.status).toBe(200);
      expect(dropAgain.body.data.setAsideVariants[0].archivedAt).toBe(returnedRedXl.archivedAt);

      // Add a new option (Material) -> restore hint explains product gained Material (AC-13)
      const withMaterial = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: dropAgain.body.data.version,
          options: [
            { name: 'Color', values: ['Blue'] },
            { name: 'Size', values: ['S'] },
            { name: 'Material', values: ['Cotton'] },
          ],
          variants: [
            {
              combination: { Color: 'Blue', Size: 'S', Material: 'Cotton' },
              sku: 'POLO-BLUE-S-COT',
              stockCount: 5,
            },
          ],
        });
      expect(withMaterial.status).toBe(200);
      const gainedOptionHint = await request(app)
        .post(`/api/products/${created.id}/variants/${redXl.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: withMaterial.body.data.version });
      expect(gainedOptionHint.status).toBe(409);
      expect(gainedOptionHint.body.error).toBe('VARIANT_NOT_IN_MATRIX');
      expect(gainedOptionHint.body.message).toBe(
        "This variant was set aside before Material was added, so it can't come back",
      );
      expect(blueS.id).toBeTruthy();
    });

    it('rejects PATCH leaving only archived variants (AC-6) and switches to non-variant product using product stock (AC-4, AC-5)', async () => {
      const catId = await createCategory('Shirts');
      const customerId = await seedCustomer();
      const created = await createVariantProduct(catId, {
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'LAST-S', stockCount: 5 },
          { combination: { Size: 'M' }, sku: 'LAST-M', stockCount: 6 },
        ],
      });
      const varS = created.variants[0];
      const varM = created.variants[1];
      await createOrderForVariant(customerId, created.id, varS.id as string);

      // Archive S
      const arch = await request(app)
        .post(`/api/products/${created.id}/variants/${varS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: created.version });
      expect(arch.status).toBe(200);

      // PATCH removing M leaves only archived S -> 409 LAST_ACTIVE_VARIANT (AC-6)
      const dropActive = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: arch.body.data.version,
          options: [{ name: 'Size', values: ['S'] }],
          variants: [{ combination: { Size: 'S' }, sku: 'LAST-S', stockCount: 5 }],
        });
      expect(dropActive.status).toBe(409);
      expect(dropActive.body.error).toBe('LAST_ACTIVE_VARIANT');

      // Invalid matrix (400) runs BEFORE LAST_ACTIVE_VARIANT (AC-6)
      const badMatrix = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: arch.body.data.version,
          options: [{ name: 'Size', values: ['S'] }],
          variants: [],
        });
      expect(badMatrix.status).toBe(400);
      expect(badMatrix.body.error).toBe('VALIDATION_ERROR');

      // Switch to non-variant product (options: []): S (ordered) is set aside, M (unordered) is deleted, product uses product-level stockCount (AC-4, AC-5)
      const toSimple = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: arch.body.data.version,
          options: [],
          variants: [],
          stockCount: 9,
        });
      expect(toSimple.status).toBe(200);
      const simple = toSimple.body.data as ProductDto;
      expect(simple.options).toEqual([]);
      expect(simple.variants).toEqual([]);
      expect(simple.setAsideVariants).toHaveLength(1);
      expect(simple.setAsideVariants[0].id).toBe(varS.id);
      expect(simple.stockCount).toBe(9);
      expect(simple.availableStock).toBe(9);
      expect(simple.stockStatus).toBe('inStock');

      // Restore on set-aside row when options is empty mentions missing option (AC-13)
      const restoreEmptyOpts = await request(app)
        .post(`/api/products/${created.id}/variants/${varS.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: simple.version });
      expect(restoreEmptyOpts.status).toBe(409);
      expect(restoreEmptyOpts.body.error).toBe('VARIANT_NOT_IN_MATRIX');
      expect(restoreEmptyOpts.body.message).toBe('Add the Size option back first');
      expect(varM.id).toBeTruthy();
    });

    it('reserves set-aside and archived variant SKUs inside the same product and across products (AC-7)', async () => {
      const catId = await createCategory('Shirts');
      const customerId = await seedCustomer();
      const created = await createVariantProduct(catId, {
        sku: 'SKU-PROD',
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'SKU-S', stockCount: 5 },
          { combination: { Size: 'M' }, sku: 'SKU-M', stockCount: 5 },
        ],
      });
      const varS = created.variants[0];
      await createOrderForVariant(customerId, created.id, varS.id as string);

      // Case 1: Dropping active ordered S while assigning SKU-S to M in the same PATCH -> 409 DUPLICATE_SKU with archived: false (never 500)
      const stealWhileDropping = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: created.version,
          options: [{ name: 'Size', values: ['M'] }],
          variants: [{ combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 5 }],
        });
      expect(stealWhileDropping.status).toBe(409);
      expect(stealWhileDropping.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: false,
      });

      // Confirm the locked repository transaction path matches archived: false for an active dropped row
      const repo = new DrizzleProductRepository();
      await expect(
        inBiz(BIZ, () =>
          repo.update(
            created.id,
            created.version,
            {
              options: [{ name: 'Size', values: ['M'] }],
              variants: [{ combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 5 }],
            },
            created.version + 1,
            ['SKU-PROD', 'SKU-S', 'SKU-M'],
            { businessId: BIZ, userId: OWNER },
          ),
        ),
      ).rejects.toMatchObject({
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: false,
      });

      // Case 1b: Archive S first; dropping an already-archived ordered row while taking its SKU reports archived: true
      const archivedS = await request(app)
        .post(`/api/products/${created.id}/variants/${varS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: created.version });
      expect(archivedS.status).toBe(200);
      const archivedVersion = archivedS.body.data.version as number;

      const stealArchivedWhileDropping = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: archivedVersion,
          options: [{ name: 'Size', values: ['M'] }],
          variants: [{ combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 5 }],
        });
      expect(stealArchivedWhileDropping.status).toBe(409);
      expect(stealArchivedWhileDropping.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });

      await expect(
        inBiz(BIZ, () =>
          repo.update(
            created.id,
            archivedVersion,
            {
              options: [{ name: 'Size', values: ['M'] }],
              variants: [{ combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 5 }],
            },
            archivedVersion + 1,
            ['SKU-PROD', 'SKU-S', 'SKU-M'],
            { businessId: BIZ, userId: OWNER },
          ),
        ),
      ).rejects.toEqual(new DuplicateSkuError(created.id, varS.id as string, true));

      // Set S aside cleanly
      const dropped = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: archivedVersion,
          options: [{ name: 'Size', values: ['M'] }],
          variants: [{ combination: { Size: 'M' }, sku: 'SKU-M', stockCount: 5 }],
        });
      expect(dropped.status).toBe(200);

      // Case 2: Giving untouched set-aside SKU-S to M -> 409 DUPLICATE_SKU
      const stealUntouchedVariant = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: dropped.body.data.version,
          options: [{ name: 'Size', values: ['M'] }],
          variants: [{ combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 5 }],
        });
      expect(stealUntouchedVariant.status).toBe(409);
      expect(stealUntouchedVariant.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });

      // Case 3: Giving untouched set-aside SKU-S to product.sku (with no variants field sent) -> 409 DUPLICATE_SKU
      const stealUntouchedProduct = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: dropped.body.data.version,
          sku: 'SKU-S',
        });
      expect(stealUntouchedProduct.status).toBe(409);
      expect(stealUntouchedProduct.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });

      // Case 4: Bringing S back while assigning SKU-S to M -> 409 DUPLICATE_SKU
      const clashOnReturn = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: dropped.body.data.version,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: 'IGNORED', stockCount: 0 },
            { combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 5 },
          ],
        });
      expect(clashOnReturn.status).toBe(409);
      expect(clashOnReturn.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });

      // Case 5: Bringing S back while assigning SKU-S to product.sku -> 409 DUPLICATE_SKU
      const clashProductOnReturn = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: dropped.body.data.version,
          sku: 'SKU-S',
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: 'IGNORED', stockCount: 0 },
            { combination: { Size: 'M' }, sku: 'SKU-M', stockCount: 5 },
          ],
        });
      expect(clashProductOnReturn.status).toBe(409);
      expect(clashProductOnReturn.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });

      // Case 6: Creating a second product clashing with an archived/set-aside variant's SKU on an active product -> archived: true
      const crossCreate = await request(app).post('/api/products').set(as(OWNER_TOKEN)).send({
        name: 'Clashing Product',
        categoryId: catId,
        sku: 'SKU-S',
        price: 500,
        stockCount: 2,
      });
      expect(crossCreate.status).toBe(409);
      expect(crossCreate.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });

      // Case 6b: Repeating SKU-S across two incoming variants on create or edit still reports the external archived owner
      const repeatedExternalCreate = await request(app)
        .post('/api/products')
        .set(as(OWNER_TOKEN))
        .send({
          name: 'Repeated External Create',
          categoryId: catId,
          sku: 'OTHER-PROD',
          price: 500,
          stockCount: 0,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: 'SKU-S', stockCount: 2 },
            { combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 2 },
          ],
        });
      expect(repeatedExternalCreate.status).toBe(409);
      expect(repeatedExternalCreate.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });
      expect(repeatedExternalCreate.body.field).toBeUndefined();

      const other = await createVariantProduct(catId, {
        name: 'Other Shirt',
        sku: 'OTHER-BASE',
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'OTHER-S', stockCount: 2 },
          { combination: { Size: 'M' }, sku: 'OTHER-M', stockCount: 2 },
        ],
      });
      const repeatedExternalUpdate = await request(app)
        .patch(`/api/products/${other.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: other.version,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: 'SKU-S', stockCount: 2 },
            { combination: { Size: 'M' }, sku: 'SKU-S', stockCount: 2 },
          ],
        });
      expect(repeatedExternalUpdate.status).toBe(409);
      expect(repeatedExternalUpdate.body).toMatchObject({
        error: 'DUPLICATE_SKU',
        existingProductId: created.id,
        existingVariantId: varS.id,
        archived: true,
      });
      expect(repeatedExternalUpdate.body.field).toBeUndefined();

      // Case 7: Returning set-aside S with padded combination ignores its incoming SKU even when it matches another row or an external product (AC-5, AC-7)
      const paddedReturnSiblingSku = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: dropped.body.data.version,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { ' Size ': ' S ' }, sku: 'SKU-M', stockCount: 0 },
            { combination: { Size: 'M' }, sku: 'SKU-M', stockCount: 5 },
          ],
        });
      expect(paddedReturnSiblingSku.status).toBe(200);
      expect(
        (paddedReturnSiblingSku.body.data as ProductDto).variants.find((v) => v.id === varS.id)
          ?.sku,
      ).toBe('SKU-S');

      // Set S aside again, then return it with a padded combination carrying an externally owned SKU ('OTHER-S')
      const droppedAgain = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: paddedReturnSiblingSku.body.data.version,
          options: [{ name: 'Size', values: ['M'] }],
          variants: [{ combination: { Size: 'M' }, sku: 'SKU-M', stockCount: 5 }],
        });
      expect(droppedAgain.status).toBe(200);

      const paddedReturnExternalSku = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: droppedAgain.body.data.version,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { ' Size ': ' S ' }, sku: 'OTHER-S', stockCount: 0 },
            { combination: { Size: 'M' }, sku: 'SKU-M', stockCount: 5 },
          ],
        });
      expect(paddedReturnExternalSku.status).toBe(200);
      expect(
        (paddedReturnExternalSku.body.data as ProductDto).variants.find((v) => v.id === varS.id)
          ?.sku,
      ).toBe('SKU-S');
    });
  });

  describe('orders, payments, and stock moves with archived/set-aside variants (AC-4, AC-9, AC-10, AC-17)', () => {
    it('blocks archived/set-aside variants on new lines with exact check order, keeps existing lines editable, moves stock, and sets variantArchived everywhere', async () => {
      const catId = await createCategory('Shirts');
      const customerId = await seedCustomer();
      const created = await createVariantProduct(catId);
      const redS = findVariant(created, 'Red', 'S');
      const redXl = findVariant(created, 'Red', 'XL');
      const blueS = findVariant(created, 'Blue', 'S');

      // Place an order with Red / XL while it is active
      const createdOrderRes = await createOrderForVariant(
        customerId,
        created.id,
        redXl.id as string,
      );
      expect(createdOrderRes.status).toBe(201);
      const orderId = createdOrderRes.body.data.id as string;
      const lineId = createdOrderRes.body.data.items[0].id as string;
      expect(createdOrderRes.body.data.items[0].variantArchived).toBe(false);

      // Archive Red / XL
      const archRes = await request(app)
        .post(`/api/products/${created.id}/variants/${redXl.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: created.version });
      expect(archRes.status).toBe(200);

      // POST /api/orders with archived variant -> 409 VARIANT_ARCHIVED with label (AC-9)
      const blockedCreate = await createOrderForVariant(customerId, created.id, redXl.id as string);
      expect(blockedCreate.status).toBe(409);
      expect(blockedCreate.body).toMatchObject({
        error: 'VARIANT_ARCHIVED',
        productId: created.id,
        variantId: redXl.id,
        variantLabel: 'Red / XL',
      });

      // Check order on POST /api/orders:
      // 1) 400 item check (unknown variant on line 2) beats 409 VARIANT_ARCHIVED on line 1
      const badItemBeatsArchived = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          items: [
            { productId: created.id, variantId: redXl.id, quantity: 1 },
            {
              productId: created.id,
              variantId: '00000000-0000-4000-8000-000000000000',
              quantity: 1,
            },
          ],
        });
      expect(badItemBeatsArchived.status).toBe(400);

      // 2) VARIANT_ARCHIVED beats initialPayment > total (400) and duplicate order warning (409 DUPLICATE_ORDER)
      const archivedBeatsPayment = await createOrderForVariant(
        customerId,
        created.id,
        redXl.id as string,
        {
          initialPayment: { amount: 999999, method: 'CASH' },
        },
      );
      expect(archivedBeatsPayment.status).toBe(409);
      expect(archivedBeatsPayment.body.error).toBe('VARIANT_ARCHIVED');

      // 3) Idempotent replay returns stored order even if its variant is now archived
      const idemKey = '00000000-0000-4000-8000-000000009999';
      const firstIdem = await request(app)
        .post('/api/orders')
        .set({ ...as(OWNER_TOKEN), 'Idempotency-Key': idemKey })
        .send({
          customerId,
          source: 'DIRECT',
          confirmDuplicate: true,
          items: [{ productId: created.id, variantId: redS.id, quantity: 1 }],
        });
      expect(firstIdem.status).toBe(201);
      await request(app)
        .post(`/api/products/${created.id}/variants/${redS.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: archRes.body.data.version });
      const replayIdem = await request(app)
        .post('/api/orders')
        .set({ ...as(OWNER_TOKEN), 'Idempotency-Key': idemKey })
        .send({
          customerId,
          source: 'DIRECT',
          confirmDuplicate: true,
          items: [{ productId: created.id, variantId: redS.id, quantity: 1 }],
        });
      expect(replayIdem.status).toBe(200);
      expect(replayIdem.body.data.id).toBe(firstIdem.body.data.id);

      // GET /api/orders/:id shows variantArchived: true (AC-17)
      const getOrder = await request(app).get(`/api/orders/${orderId}`).set(as(OWNER_TOKEN));
      expect(getOrder.status).toBe(200);
      expect(getOrder.body.data.items[0].variantArchived).toBe(true);

      // PATCH /api/orders/:id keeping existing line by lineId succeeds when variant is archived (AC-10)
      const editExisting = await request(app)
        .patch(`/api/orders/${orderId}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: getOrder.body.data.version,
          items: [
            {
              lineId,
              productId: created.id,
              variantId: redXl.id,
              quantity: 2,
              unitPrice: 1150,
            },
          ],
        });
      expect(editExisting.status).toBe(200);
      expect(editExisting.body.data.items[0].quantity).toBe(2);
      expect(editExisting.body.data.items[0].variantArchived).toBe(true);

      // PATCH /api/orders/:id changing variantId on an existing lineId stays 400 (AC-9)
      const swapVariant = await request(app)
        .patch(`/api/orders/${orderId}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: editExisting.body.data.version,
          items: [
            {
              lineId,
              productId: created.id,
              variantId: blueS.id,
              quantity: 2,
            },
          ],
        });
      expect(swapVariant.status).toBe(400);

      // PATCH /api/orders/:id adding a NEW line (no lineId) with an archived variant -> 409 VARIANT_ARCHIVED (beats stale version!)
      const addArchivedLine = await request(app)
        .patch(`/api/orders/${orderId}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: 999,
          items: [
            { lineId, productId: created.id, variantId: redXl.id, quantity: 2 },
            { productId: created.id, variantId: redS.id, quantity: 1 },
          ],
        });
      expect(addArchivedLine.status).toBe(409);
      expect(addArchivedLine.body).toMatchObject({
        error: 'VARIANT_ARCHIVED',
        productId: created.id,
        variantId: redS.id,
        variantLabel: 'Red / S',
      });

      // Confirm order -> applyStockMoves still decrements archived variant's stock (AC-4) and response has variantArchived: true (AC-17)
      const confirmRes = await request(app)
        .post(`/api/orders/${orderId}/status`)
        .set(as(OWNER_TOKEN))
        .send({ version: editExisting.body.data.version, status: 'CONFIRMED' });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.items[0].variantArchived).toBe(true);

      const prodAfterConfirm = await request(app)
        .get(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN));
      expect(findVariant(prodAfterConfirm.body.data as ProductDto, 'Red', 'XL').stockCount).toBe(
        10,
      ); // 12 - 2

      // Payment endpoints (payment.repository.ts readDetailInTx) also carry variantArchived: true (AC-17)
      const payRes = await request(app)
        .post(`/api/orders/${orderId}/payments`)
        .set(as(OWNER_TOKEN))
        .send({ amount: 500, method: 'CASH' });
      expect(payRes.status).toBe(201);
      expect(payRes.body.data.items[0].variantArchived).toBe(true);

      const refundRes = await request(app)
        .post(`/api/orders/${orderId}/refunds`)
        .set(as(OWNER_TOKEN))
        .send({ amount: 100, method: 'CASH' });
      expect(refundRes.status).toBe(201);
      expect(refundRes.body.data.items[0].variantArchived).toBe(true);
      const refundEntry = (refundRes.body.data.payments as { id: string; kind: string }[]).find(
        (entry) => entry.kind === 'REFUND',
      );
      expect(refundEntry).toBeDefined();

      const voidRes = await request(app)
        .post(`/api/orders/${orderId}/payments/${refundEntry!.id}/void`)
        .set(as(OWNER_TOKEN))
        .send({ reason: 'Entered by mistake' });
      expect(voidRes.status).toBe(200);
      expect(voidRes.body.data.items[0].variantArchived).toBe(true);

      // Legacy null variantId line has variantArchived: false (AC-17)
      await inBiz(BIZ, () =>
        getDb()
          .update(orderItems)
          .set({ variantId: null })
          .where(and(eq(orderItems.businessId, BIZ), eq(orderItems.id, lineId))),
      );
      const legacyGet = await request(app).get(`/api/orders/${orderId}`).set(as(OWNER_TOKEN));
      expect(legacyGet.status).toBe(200);
      expect(legacyGet.body.data.items[0].variantId).toBeNull();
      expect(legacyGet.body.data.items[0].variantArchived).toBe(false);
    });
  });

  describe('concurrency and deadlock-free locking (AC-11)', () => {
    it('serializes parallel POST /api/orders vs variant archive with zero archived lines saved', async () => {
      const catId = await createCategory('Race Shirts');
      const customerId = await seedCustomer();

      for (let i = 0; i < 15; i += 1) {
        const prod = await createVariantProduct(catId, {
          name: `Race Product ${i}`,
          sku: `RACE-A-${i}`,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: `RACE-A-${i}-S`, stockCount: 10 },
            { combination: { Size: 'M' }, sku: `RACE-A-${i}-M`, stockCount: 10 },
          ],
        });
        const targetId = prod.variants[0].id as string;

        const [orderRes, archiveRes] = await Promise.all([
          createOrderForVariant(customerId, prod.id, targetId, { confirmDuplicate: true }),
          request(app)
            .post(`/api/products/${prod.id}/variants/${targetId}/archive`)
            .set(as(OWNER_TOKEN))
            .send({ version: prod.version }),
        ]);

        expect(archiveRes.status).toBe(200);
        expect([201, 409]).toContain(orderRes.status);
        if (orderRes.status === 409) {
          expect(orderRes.body.error).toBe('VARIANT_ARCHIVED');
        }
        // Any order created after archive completes MUST be rejected
        const afterOrder = await createOrderForVariant(customerId, prod.id, targetId, {
          confirmDuplicate: true,
        });
        expect(afterOrder.status).toBe(409);
        expect(afterOrder.body.error).toBe('VARIANT_ARCHIVED');
      }
    }, 30_000);

    it('serializes parallel POST /api/orders vs PATCH dropping that variant so an ordered variant is never deleted', async () => {
      const catId = await createCategory('Drop Race');
      const customerId = await seedCustomer();

      for (let i = 0; i < 15; i += 1) {
        const prod = await createVariantProduct(catId, {
          name: `Drop Product ${i}`,
          sku: `DROP-${i}`,
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: `DROP-${i}-S`, stockCount: 10 },
            { combination: { Size: 'M' }, sku: `DROP-${i}-M`, stockCount: 10 },
          ],
        });
        const droppedId = prod.variants[0].id as string;

        const [orderRes, patchRes] = await Promise.all([
          createOrderForVariant(customerId, prod.id, droppedId, { confirmDuplicate: true }),
          request(app)
            .patch(`/api/products/${prod.id}`)
            .set(as(OWNER_TOKEN))
            .send({
              version: prod.version,
              options: [{ name: 'Size', values: ['M'] }],
              variants: [{ combination: { Size: 'M' }, sku: `DROP-${i}-M`, stockCount: 10 }],
            }),
        ]);

        expect(patchRes.status).toBe(200);
        // Order either won first (201, so PATCH MUST have set the variant aside, NOT deleted it)
        // or lost to PATCH (400 unknown variant after hard delete).
        expect([201, 400]).toContain(orderRes.status);
        if (orderRes.status === 201) {
          const rows = await inBiz(BIZ, () =>
            getDb().select().from(productVariants).where(eq(productVariants.id, droppedId)),
          );
          expect(rows).toHaveLength(1);
          expect(rows[0].position).toBeNull();
          expect(rows[0].archivedAt).not.toBeNull();

          const lines = await inBiz(BIZ, () =>
            getDb()
              .select()
              .from(orderItems)
              .where(eq(orderItems.orderId, orderRes.body.data.id as string)),
          );
          expect(lines[0].variantId).toBe(droppedId);
        }
      }
    }, 30_000);

    it('runs parallel order status stock moves vs product PATCH on the same product with zero deadlocks', async () => {
      const catId = await createCategory('Lock Order');
      const customerId = await seedCustomer();
      const prod = await createVariantProduct(catId, {
        sku: 'LOCK-MAIN',
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'LOCK-S', stockCount: 100 },
          { combination: { Size: 'M' }, sku: 'LOCK-M', stockCount: 100 },
        ],
      });
      const varS = prod.variants[0].id as string;
      const varM = prod.variants[1].id as string;

      let prodVersion = prod.version;
      for (let i = 0; i < 12; i += 1) {
        const orderRes = await request(app)
          .post('/api/orders')
          .set(as(OWNER_TOKEN))
          .send({
            customerId,
            source: 'DIRECT',
            confirmDuplicate: true,
            items: [
              { productId: prod.id, variantId: varM, quantity: 1 },
              { productId: prod.id, variantId: varS, quantity: 1 },
            ],
          });
        expect(orderRes.status).toBe(201);
        const orderId = orderRes.body.data.id as string;

        const [confirmRes, patchRes] = await Promise.all([
          request(app)
            .post(`/api/orders/${orderId}/status`)
            .set(as(OWNER_TOKEN))
            .send({ version: 1, status: 'CONFIRMED' }),
          request(app)
            .patch(`/api/products/${prod.id}`)
            .set(as(OWNER_TOKEN))
            .send({
              version: prodVersion,
              name: `Lock Product v${i}`,
              options: [{ name: 'Size', values: ['S', 'M'] }],
              variants: [
                { combination: { Size: 'S' }, sku: 'LOCK-S', stockCount: 100 - i },
                { combination: { Size: 'M' }, sku: 'LOCK-M', stockCount: 100 - i },
              ],
            }),
        ]);

        // Neither may ever fail with 500 (PostgreSQL 40P01 deadlock)
        expect(confirmRes.status).toBe(200);
        expect(patchRes.status).toBe(200);
        prodVersion = patchRes.body.data.version as number;
      }
    }, 30_000);

    it('resolves order create and edit snapshots, totals, and payment guards from the locked catalog revision (AC-11)', async () => {
      const catId = await createCategory('Snapshot Race Cat');
      const customerId = await seedCustomer();
      const pool = getTestPool();

      async function waitForBlockedWaiter(blockerPid: number): Promise<void> {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const waiting = await pool.query<{ pid: number }>(
            'SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
            [blockerPid],
          );
          if (waiting.rows.length > 0) return;
          await new Promise((resolve) => setTimeout(resolve, 15));
        }
        throw new Error('Timed out waiting for order transaction to block on product lock');
      }

      // Case A: POST /api/orders waits on FOR SHARE while product name, variant price, and cost update
      const prodA = await createVariantProduct(catId, {
        name: 'Old Tee A',
        sku: 'SNAP-A',
        price: 1000,
        cost: 400,
        options: [{ name: 'Size', values: ['S'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'SNAP-A-S', price: 1000, cost: 400, stockCount: 10 },
        ],
      });
      const varAId = prodA.variants[0].id as string;

      const blockerA = await pool.connect();
      try {
        await blockerA.query('BEGIN');
        const pidRes = await blockerA.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        await blockerA.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [prodA.id]);

        const createReq = request(app)
          .post('/api/orders')
          .set(as(OWNER_TOKEN))
          .send({
            customerId,
            source: 'FACEBOOK',
            items: [{ productId: prodA.id, variantId: varAId, quantity: 2 }],
            confirmDuplicate: true,
          })
          .then((res) => res);

        await waitForBlockedWaiter(pidRes.rows[0].pid);
        await blockerA.query(
          'UPDATE products SET name = $1, price = $2, cost = $3, version = version + 1 WHERE id = $4',
          ['New Tee A', 1400, 600, prodA.id],
        );
        await blockerA.query('UPDATE product_variants SET price = $1, cost = $2 WHERE id = $3', [
          1500,
          700,
          varAId,
        ]);
        await blockerA.query('COMMIT');

        const createdRes = await createReq;
        expect(createdRes.status).toBe(201);
        expect(createdRes.body.data.items[0]).toMatchObject({
          productName: 'New Tee A',
          price: 1500,
          cost: 700,
          quantity: 2,
          subtotal: 3000,
        });
        expect(createdRes.body.data.subtotal).toBe(3000);
        expect(createdRes.body.data.total).toBe(3000);
        expect(createdRes.body.data.dueAmount).toBe(3000);
      } finally {
        await blockerA.query('ROLLBACK').catch(() => {});
        blockerA.release();
      }

      // Case B: POST /api/orders with initialPayment waits on FOR SHARE while product price drops below initialPayment
      const prodB = await createVariantProduct(catId, {
        name: 'Tee B',
        sku: 'SNAP-B',
        price: 1000,
        cost: 400,
        options: [{ name: 'Size', values: ['S'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'SNAP-B-S', price: 1000, cost: 400, stockCount: 10 },
        ],
      });
      const varBId = prodB.variants[0].id as string;

      const blockerB = await pool.connect();
      try {
        await blockerB.query('BEGIN');
        const pidRes = await blockerB.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        await blockerB.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [prodB.id]);

        const createPaidReq = request(app)
          .post('/api/orders')
          .set(as(OWNER_TOKEN))
          .send({
            customerId,
            source: 'FACEBOOK',
            items: [{ productId: prodB.id, variantId: varBId, quantity: 1 }],
            initialPayment: { amount: 1000, method: 'CASH', paymentDate: '2026-12-01' },
            confirmDuplicate: true,
          })
          .then((res) => res);

        await waitForBlockedWaiter(pidRes.rows[0].pid);
        await blockerB.query('UPDATE product_variants SET price = $1 WHERE id = $2', [800, varBId]);
        await blockerB.query('COMMIT');

        const rejectedRes = await createPaidReq;
        expect(rejectedRes.status).toBe(400);
        expect(rejectedRes.body.error).toBe('VALIDATION_ERROR');
        expect(rejectedRes.body.fields).toEqual(['initialPayment.amount']);
      } finally {
        await blockerB.query('ROLLBACK').catch(() => {});
        blockerB.release();
      }

      // Case C & D: PATCH /api/orders/:id waits on FOR SHARE while new line price updates (higher succeeds with locked snapshot; lower triggers TOTAL_BELOW_PAID)
      const baseProd = await createVariantProduct(catId, {
        name: 'Base Tee',
        sku: 'SNAP-BASE',
        price: 1000,
        cost: 400,
        options: [{ name: 'Size', values: ['S'] }],
        variants: [
          {
            combination: { Size: 'S' },
            sku: 'SNAP-BASE-S',
            price: 1000,
            cost: 400,
            stockCount: 10,
          },
        ],
      });
      const baseVarId = baseProd.variants[0].id as string;
      const targetProd = await createVariantProduct(catId, {
        name: 'Old Target Tee',
        sku: 'SNAP-TGT',
        price: 1000,
        cost: 400,
        options: [{ name: 'Size', values: ['M'] }],
        variants: [
          { combination: { Size: 'M' }, sku: 'SNAP-TGT-M', price: 1000, cost: 400, stockCount: 10 },
        ],
      });
      const targetVarId = targetProd.variants[0].id as string;

      const orderRes = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'FACEBOOK',
          items: [{ productId: baseProd.id, variantId: baseVarId, quantity: 1 }],
          initialPayment: { amount: 900, method: 'CASH', paymentDate: '2026-12-01' },
          confirmDuplicate: true,
        });
      expect(orderRes.status).toBe(201);
      const orderId = orderRes.body.data.id as string;
      const orderVersion = orderRes.body.data.version as number;

      // Case C: Concurrent price increase on added line -> persists locked name/price/cost/totals
      const blockerC = await pool.connect();
      let nextVersion = orderVersion;
      try {
        await blockerC.query('BEGIN');
        const pidRes = await blockerC.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        await blockerC.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [targetProd.id]);

        const editReq = request(app)
          .patch(`/api/orders/${orderId}`)
          .set(as(OWNER_TOKEN))
          .send({
            version: orderVersion,
            items: [{ productId: targetProd.id, variantId: targetVarId, quantity: 1 }],
          })
          .then((res) => res);

        await waitForBlockedWaiter(pidRes.rows[0].pid);
        await blockerC.query('UPDATE products SET name = $1, version = version + 1 WHERE id = $2', [
          'Renamed Target Tee',
          targetProd.id,
        ]);
        await blockerC.query('UPDATE product_variants SET price = $1, cost = $2 WHERE id = $3', [
          1300,
          650,
          targetVarId,
        ]);
        await blockerC.query('COMMIT');

        const editedRes = await editReq;
        expect(editedRes.status).toBe(200);
        expect(editedRes.body.data.items[0]).toMatchObject({
          productName: 'Renamed Target Tee',
          price: 1300,
          cost: 650,
          subtotal: 1300,
        });
        expect(editedRes.body.data.subtotal).toBe(1300);
        expect(editedRes.body.data.total).toBe(1300);
        expect(editedRes.body.data.dueAmount).toBe(400);
        nextVersion = editedRes.body.data.version as number;
      } finally {
        await blockerC.query('ROLLBACK').catch(() => {});
        blockerC.release();
      }

      // Case D: Concurrent price drop below paidAmount (900) on edit -> 409 TOTAL_BELOW_PAID
      const blockerD = await pool.connect();
      try {
        await blockerD.query('BEGIN');
        const pidRes = await blockerD.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
        await blockerD.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [targetProd.id]);

        const editDropReq = request(app)
          .patch(`/api/orders/${orderId}`)
          .set(as(OWNER_TOKEN))
          .send({
            version: nextVersion,
            items: [{ productId: targetProd.id, variantId: targetVarId, quantity: 1 }],
          })
          .then((res) => res);

        await waitForBlockedWaiter(pidRes.rows[0].pid);
        await blockerD.query('UPDATE product_variants SET price = $1 WHERE id = $2', [
          500,
          targetVarId,
        ]);
        await blockerD.query('COMMIT');

        const dropRes = await editDropReq;
        expect(dropRes.status).toBe(409);
        expect(dropRes.body.error).toBe('TOTAL_BELOW_PAID');
      } finally {
        await blockerD.query('ROLLBACK').catch(() => {});
        blockerD.release();
      }
    }, 30_000);
  });

  describe('audit rollback (AC-16) and auth/tenant matrix (AC-18)', () => {
    it('rolls back archive, restore, and PATCH set-aside when the audit write fails', async () => {
      const catId = await createCategory('Audit Cat');
      const customerId = await seedCustomer();
      const prod = await createVariantProduct(catId, {
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'AUD-S', stockCount: 5 },
          { combination: { Size: 'M' }, sku: 'AUD-M', stockCount: 5 },
        ],
      });
      const varS = prod.variants[0].id as string;
      await createOrderForVariant(customerId, prod.id, varS);
      await seedMembership(BIZ, BROKEN_AUDIT_USER, 'OWNER');

      const pool = getTestPool();
      await pool.query(`
        CREATE FUNCTION reject_broken_variant_audit() RETURNS trigger AS $$
        BEGIN
          IF NEW.user_id = '${BROKEN_AUDIT_USER}'::uuid THEN
            RAISE EXCEPTION 'forced audit failure for %', NEW.user_id;
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER reject_broken_variant_audit_trigger
          BEFORE INSERT ON audit_logs
          FOR EACH ROW EXECUTE FUNCTION reject_broken_variant_audit();
      `);

      try {
        // 1) Archive fails -> rolls back archived_at and product version
        const failArchive = await request(app)
          .post(`/api/products/${prod.id}/variants/${varS}/archive`)
          .set(as(BROKEN_AUDIT_TOKEN))
          .send({ version: prod.version });
        expect(failArchive.status).toBe(500);

        const afterFailArchive = await request(app)
          .get(`/api/products/${prod.id}`)
          .set(as(OWNER_TOKEN));
        expect(afterFailArchive.body.data.version).toBe(prod.version);
        expect(afterFailArchive.body.data.variants[0].archivedAt).toBeNull();

        // 2) PATCH set-aside fails -> rolls back position/archived_at and product version
        const failSetAside = await request(app)
          .patch(`/api/products/${prod.id}`)
          .set(as(BROKEN_AUDIT_TOKEN))
          .send({
            version: prod.version,
            options: [{ name: 'Size', values: ['M'] }],
            variants: [{ combination: { Size: 'M' }, sku: 'AUD-M', stockCount: 5 }],
          });
        expect(failSetAside.status).toBe(500);

        const afterFailSetAside = await request(app)
          .get(`/api/products/${prod.id}`)
          .set(as(OWNER_TOKEN));
        expect(afterFailSetAside.body.data.version).toBe(prod.version);
        expect(afterFailSetAside.body.data.variants).toHaveLength(2);
        expect(afterFailSetAside.body.data.setAsideVariants).toEqual([]);

        // 3) Archive with healthy OWNER, then fail restore with BROKEN_AUDIT_USER -> rolls back
        const archived = await request(app)
          .post(`/api/products/${prod.id}/variants/${varS}/archive`)
          .set(as(OWNER_TOKEN))
          .send({ version: prod.version });
        expect(archived.status).toBe(200);

        const failRestore = await request(app)
          .post(`/api/products/${prod.id}/variants/${varS}/restore`)
          .set(as(BROKEN_AUDIT_TOKEN))
          .send({ version: archived.body.data.version });
        expect(failRestore.status).toBe(500);

        const afterFailRestore = await request(app)
          .get(`/api/products/${prod.id}`)
          .set(as(OWNER_TOKEN));
        expect(afterFailRestore.body.data.version).toBe(archived.body.data.version);
        expect(afterFailRestore.body.data.variants[0].archivedAt).not.toBeNull();
      } finally {
        await pool.query(
          'DROP TRIGGER IF EXISTS reject_broken_variant_audit_trigger ON audit_logs; DROP FUNCTION IF EXISTS reject_broken_variant_audit();',
        );
      }
    });

    it('enforces auth, business header, membership, and tenant isolation (AC-18)', async () => {
      const catId = await createCategory('Auth Cat');
      const prod = await createVariantProduct(catId, {
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'AUTH-S', stockCount: 5 },
          { combination: { Size: 'M' }, sku: 'AUTH-M', stockCount: 5 },
        ],
      });
      const varS = prod.variants[0].id as string;

      for (const action of ['archive', 'restore'] as const) {
        const endpoint = `/api/products/${prod.id}/variants/${varS}/${action}`;

        // 401 no token
        const noAuth = await request(app).post(endpoint).send({ version: 1 });
        expect(noAuth.status).toBe(401);

        // 400 missing x-business-id
        const noBiz = await request(app)
          .post(endpoint)
          .set({ authorization: `Bearer ${OWNER_TOKEN}` })
          .send({ version: 1 });
        expect(noBiz.status).toBe(400);

        // 403 non-member of BIZ
        const forbidden = await request(app)
          .post(endpoint)
          .set(as(OUTSIDER_TOKEN, BIZ))
          .send({ version: 1 });
        expect(forbidden.status).toBe(403);

        // 404 cross-tenant (OUTSIDER querying OTHER_BIZ for BIZ's product/variant)
        const crossTenant = await request(app)
          .post(endpoint)
          .set(as(OUTSIDER_TOKEN, OTHER_BIZ))
          .send({ version: 1 });
        expect(crossTenant.status).toBe(404);
      }

      // STAFF and OWNER both allowed
      const staffArchive = await request(app)
        .post(`/api/products/${prod.id}/variants/${varS}/archive`)
        .set(as(STAFF_TOKEN))
        .send({ version: prod.version });
      expect(staffArchive.status).toBe(200);

      const ownerRestore = await request(app)
        .post(`/api/products/${prod.id}/variants/${varS}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: staffArchive.body.data.version });
      expect(ownerRestore.status).toBe(200);

      // STAFF is also allowed on restore (AC-18)
      const ownerArchiveAgain = await request(app)
        .post(`/api/products/${prod.id}/variants/${varS}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: ownerRestore.body.data.version });
      expect(ownerArchiveAgain.status).toBe(200);

      const staffRestore = await request(app)
        .post(`/api/products/${prod.id}/variants/${varS}/restore`)
        .set(as(STAFF_TOKEN))
        .send({ version: ownerArchiveAgain.body.data.version });
      expect(staffRestore.status).toBe(200);

      // Cross-tenant variant ID mixed with active business product ID -> 404 (AC-18)
      const otherCatId = await createCategory('Other Shirts', OUTSIDER_TOKEN, OTHER_BIZ);
      const otherProd = await createVariantProduct(
        otherCatId,
        {
          sku: 'OTHER-PROD',
          options: [{ name: 'Size', values: ['S', 'M'] }],
          variants: [
            { combination: { Size: 'S' }, sku: 'OTHER-S', stockCount: 5 },
            { combination: { Size: 'M' }, sku: 'OTHER-M', stockCount: 5 },
          ],
        },
        OUTSIDER_TOKEN,
        OTHER_BIZ,
      );
      const otherVarS = otherProd.variants[0].id as string;
      const archOtherVar = await request(app)
        .post(`/api/products/${otherProd.id}/variants/${otherVarS}/archive`)
        .set(as(OUTSIDER_TOKEN, OTHER_BIZ))
        .send({ version: otherProd.version });
      expect(archOtherVar.status).toBe(200);

      const mixedArchive = await request(app)
        .post(`/api/products/${prod.id}/variants/${otherVarS}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: staffRestore.body.data.version });
      expect(mixedArchive.status).toBe(404);

      const mixedRestore = await request(app)
        .post(`/api/products/${prod.id}/variants/${otherVarS}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: staffRestore.body.data.version });
      expect(mixedRestore.status).toBe(404);

      // Cross-tenant archived variant on POST /api/orders returns 400 VALIDATION_ERROR (never leaks foreign label via 409)
      const customerId = await seedCustomer();
      const foreignVariantOrder = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          items: [{ productId: otherProd.id, variantId: otherVarS, quantity: 1 }],
        });
      expect(foreignVariantOrder.status).toBe(400);
      expect(foreignVariantOrder.body.error).toBe('VALIDATION_ERROR');
    });

    // covers spec 0011 AC-4, AC-5, AC-8, AC-12: setAsideVariants ordering (archived_at desc, id asc), non-variant stockStatus filter, ignored active archivedAt, and image index bounds
    it('orders multiple set-aside variants by archived_at desc then id asc, ignores active archivedAt on PATCH, and enforces stock filter and image bounds', async () => {
      const catId = await createCategory('Ordering Shirts');
      const customerId = await seedCustomer();
      const created = await createVariantProduct(catId, {
        sku: 'ORD-MAIN',
        lowStockThreshold: 5,
        options: [{ name: 'Size', values: ['XS', 'S', 'M', 'L'] }],
        variants: [
          { combination: { Size: 'XS' }, sku: 'ORD-XS', stockCount: 4 },
          { combination: { Size: 'S' }, sku: 'ORD-S', stockCount: 6 },
          { combination: { Size: 'M' }, sku: 'ORD-M', stockCount: 8 },
          { combination: { Size: 'L' }, sku: 'ORD-L', stockCount: 10 },
        ],
      });
      const [varXs, varS, varM, varL] = created.variants;

      // Order XS, S, and M so all three will be set aside when dropped
      for (const variant of [varXs, varS, varM]) {
        const orderRes = await createOrderForVariant(customerId, created.id, variant.id as string);
        expect(orderRes.status).toBe(201);
      }

      // Direct active -> archive -> set aside for XS preserves its earlier archive timestamp (AC-5)
      const archiveXs = await request(app)
        .post(`/api/products/${created.id}/variants/${varXs.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: created.version });
      expect(archiveXs.status).toBe(200);
      const xsArchivedAt = (archiveXs.body.data as ProductDto).variants[0].archivedAt as string;

      // PATCH ignores incoming archivedAt on active row L (AC-5) while dropping XS, S, and M together
      // S and M share the same PATCH now() timestamp (tie-broken by id ASC); XS keeps its earlier archivedAt (comes last)
      const dropThree = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: archiveXs.body.data.version,
          options: [{ name: 'Size', values: ['L'] }],
          variants: [
            {
              combination: { Size: 'L' },
              sku: 'ORD-L',
              stockCount: 10,
              archivedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        });
      expect(dropThree.status).toBe(200);
      const afterDrop = dropThree.body.data as ProductDto;
      expect(afterDrop.variants).toHaveLength(1);
      expect(afterDrop.variants[0].archivedAt).toBeNull();
      expect(afterDrop.setAsideVariants).toHaveLength(3);

      // Pin distinct timestamp on XS explicitly earlier than S/M so ordering is deterministic regardless of clock precision
      const earlier = new Date('2026-01-10T00:00:00.000Z');
      const tied = new Date('2026-06-15T12:00:00.000Z');
      const db = getDb();
      await db
        .update(productVariants)
        .set({ archivedAt: earlier })
        .where(eq(productVariants.id, varXs.id as string));
      await db
        .update(productVariants)
        .set({ archivedAt: tied })
        .where(eq(productVariants.id, varS.id as string));
      await db
        .update(productVariants)
        .set({ archivedAt: tied })
        .where(eq(productVariants.id, varM.id as string));

      const fetched = await request(app).get(`/api/products/${created.id}`).set(as(OWNER_TOKEN));
      expect(fetched.status).toBe(200);
      const fetchedProduct = fetched.body.data as ProductDto;
      const expectedTiedOrder = [varS.id as string, varM.id as string].sort();
      expect(fetchedProduct.setAsideVariants.map((v) => v.id)).toEqual([
        ...expectedTiedOrder,
        varXs.id,
      ]);
      // Confirm original PATCH preserved earlier archive timestamp before we rewrote timestamps above
      expect(afterDrop.setAsideVariants.find((v) => v.id === varXs.id)?.archivedAt).toBe(
        xsArchivedAt,
      );

      // Verify archivedAt, hasOrders, and setAsideVariants on list, archive, and restore responses (AC-8)
      const listed = await request(app).get('/api/products').set(as(OWNER_TOKEN));
      expect(listed.status).toBe(200);
      const listedProd = (listed.body.data.items as ProductDto[]).find((p) => p.id === created.id);
      expect(listedProd?.setAsideVariants).toHaveLength(3);
      expect(listedProd?.setAsideVariants.every((v) => v.hasOrders && v.archivedAt !== null)).toBe(
        true,
      );

      // Index-based variant image upload rejects index === variants.length even though 3 set-aside rows exist (AC-12)
      const outOfBoundsImg = await request(app)
        .post(`/api/products/${created.id}/variants/1/image`)
        .set(as(OWNER_TOKEN))
        .field('version', String(fetchedProduct.version))
        .attach('image', PNG_BUFFER, { filename: 'dot.png', contentType: 'image/png' });
      expect(outOfBoundsImg.status).toBe(400);
      expect(outOfBoundsImg.body.error).toBe('VALIDATION_ERROR');

      // Switch to non-variant with product stockCount = 0 while set-aside variants hold stock -> outOfStock filter matches (AC-4)
      const toZeroSimple = await request(app)
        .patch(`/api/products/${created.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: fetchedProduct.version,
          options: [],
          variants: [],
          stockCount: 0,
        });
      expect(toZeroSimple.status).toBe(200);
      expect(toZeroSimple.body.data.availableStock).toBe(0);
      expect(toZeroSimple.body.data.stockStatus).toBe('outOfStock');

      const outFilter = await request(app)
        .get('/api/products?stockStatus=outOfStock')
        .set(as(OWNER_TOKEN));
      expect(outFilter.status).toBe(200);
      expect((outFilter.body.data.items as ProductDto[]).some((p) => p.id === created.id)).toBe(
        true,
      );

      const inFilter = await request(app)
        .get('/api/products?stockStatus=inStock')
        .set(as(OWNER_TOKEN));
      expect(inFilter.status).toBe(200);
      expect((inFilter.body.data.items as ProductDto[]).some((p) => p.id === created.id)).toBe(
        false,
      );

      // Product archive and restore responses preserve setAsideVariants and variant fields (AC-8)
      const archProd = await request(app)
        .post(`/api/products/${created.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: toZeroSimple.body.data.version });
      expect(archProd.status).toBe(200);
      expect(archProd.body.data.setAsideVariants).toHaveLength(3);

      const restProd = await request(app)
        .post(`/api/products/${created.id}/restore`)
        .set(as(OWNER_TOKEN))
        .send({ version: archProd.body.data.version });
      expect(restProd.status).toBe(200);
      expect(restProd.body.data.setAsideVariants).toHaveLength(3);
      expect(varL.id).toBeTruthy();
    });

    // covers spec 0011 AC-9, AC-10: set-aside variants on orders and full create/edit check-order precedence
    it('enforces AC-9 create and edit check-order precedence and handles set-aside variants on orders', async () => {
      const catId = await createCategory('Precedence Shirts');
      const customerId = await seedCustomer(BIZ, 'Precedence Buyer');
      const archivedCustId = await seedCustomer(BIZ, 'Archived Buyer');
      await getDb()
        .update(customers)
        .set({ archivedAt: new Date() })
        .where(eq(customers.id, archivedCustId));

      const prod = await createVariantProduct(catId, {
        sku: 'PREC-MAIN',
        options: [{ name: 'Size', values: ['S', 'M'] }],
        variants: [
          { combination: { Size: 'S' }, sku: 'PREC-S', price: 1000, stockCount: 10 },
          { combination: { Size: 'M' }, sku: 'PREC-M', price: 1000, stockCount: 10 },
        ],
      });
      const varS = prod.variants[0];
      const varM = prod.variants[1];

      // Create an archived second product for 400-before-409 check
      const archivedProd = await createVariantProduct(catId, {
        sku: 'PREC-ARCH-PROD',
        options: [],
        variants: [],
      });
      const archSecond = await request(app)
        .post(`/api/products/${archivedProd.id}/archive`)
        .set(as(OWNER_TOKEN))
        .send({ version: archivedProd.version });
      expect(archSecond.status).toBe(200);

      // Order S, then drop S so S becomes set aside
      const initialOrderRes = await createOrderForVariant(customerId, prod.id, varS.id as string);
      expect(initialOrderRes.status).toBe(201);
      let order = initialOrderRes.body.data;

      const setAsideS = await request(app)
        .patch(`/api/products/${prod.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: prod.version,
          options: [{ name: 'Size', values: ['M'] }],
          variants: [{ combination: { Size: 'M' }, sku: 'PREC-M', price: 1000, stockCount: 10 }],
        });
      expect(setAsideS.status).toBe(200);

      // Create: 400 archived product beats 409 VARIANT_ARCHIVED (AC-9)
      const create400Wins = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          items: [
            { productId: prod.id, variantId: varS.id, quantity: 1 },
            { productId: archivedProd.id, quantity: 1 },
          ],
        });
      expect(create400Wins.status).toBe(400);
      expect(create400Wins.body.error).toBe('VALIDATION_ERROR');

      // Create: 400 merge and total checks beat 409 VARIANT_ARCHIVED (AC-9)
      const createMergedOverflow = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          items: [
            { productId: prod.id, variantId: varS.id, quantity: 600 },
            { productId: prod.id, variantId: varS.id, quantity: 600 },
          ],
        });
      expect(createMergedOverflow.status).toBe(400);
      expect(createMergedOverflow.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        fields: ['items'],
      });

      const createConflictingPrices = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          items: [
            { productId: prod.id, variantId: varS.id, quantity: 1, unitPrice: 1000 },
            { productId: prod.id, variantId: varS.id, quantity: 1, unitPrice: 1200 },
          ],
        });
      expect(createConflictingPrices.status).toBe(400);
      expect(createConflictingPrices.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        fields: ['items'],
      });

      const createExcessDiscount = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          discount: 5000,
          items: [{ productId: prod.id, variantId: varS.id, quantity: 1 }],
        });
      expect(createExcessDiscount.status).toBe(400);
      expect(createExcessDiscount.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        fields: ['discount'],
      });

      // Locked repository create path enforces the same 400-before-VARIANT_ARCHIVED precedence (AC-9, AC-11)
      const orderRepo = new DrizzleOrderRepository();
      await expect(
        inBiz(BIZ, () =>
          orderRepo.create(
            {
              customerId,
              customerNameSnapshot: 'Precedence Buyer',
              customerPhoneSnapshot: '01700000000',
              source: 'DIRECT',
              deliveryFee: 0,
              discount: 5000,
              subtotal: 1000,
              total: 1000,
              paidAmount: 0,
              dueAmount: 1000,
              shippingAddress: null,
              notes: null,
              deliveryDeadline: null,
              idempotencyKey: null,
            },
            [],
            { changedByUserId: OWNER, changedByName: 'Owner', note: null, fromStatus: null },
            { businessId: BIZ, userId: OWNER, action: 'ORDER_CREATED' },
            null,
            {
              rawItems: [{ productId: prod.id, variantId: varS.id as string, quantity: 1 }],
            },
          ),
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      await expect(
        inBiz(BIZ, () =>
          orderRepo.create(
            {
              customerId,
              customerNameSnapshot: 'Precedence Buyer',
              customerPhoneSnapshot: '01700000000',
              source: 'DIRECT',
              deliveryFee: 0,
              discount: 0,
              subtotal: 1200000,
              total: 1200000,
              paidAmount: 0,
              dueAmount: 1200000,
              shippingAddress: null,
              notes: null,
              deliveryDeadline: null,
              idempotencyKey: null,
            },
            [],
            { changedByUserId: OWNER, changedByName: 'Owner', note: null, fromStatus: null },
            { businessId: BIZ, userId: OWNER, action: 'ORDER_CREATED' },
            null,
            {
              rawItems: [
                { productId: prod.id, variantId: varS.id as string, quantity: 600 },
                { productId: prod.id, variantId: varS.id as string, quantity: 600 },
              ],
            },
          ),
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      // Create with set-aside variant S: 409 VARIANT_ARCHIVED beats DUPLICATE_ORDER (without initialPayment) (AC-9)
      const createSetAside = await request(app)
        .post('/api/orders')
        .set(as(OWNER_TOKEN))
        .send({
          customerId,
          source: 'DIRECT',
          items: [{ productId: prod.id, variantId: varS.id, quantity: 1 }],
        });
      expect(createSetAside.status).toBe(409);
      expect(createSetAside.body).toMatchObject({
        error: 'VARIANT_ARCHIVED',
        productId: prod.id,
        variantId: varS.id,
        variantLabel: 'S',
      });

      // Edit existing order keeping set-aside lineId succeeds (AC-10)
      const editSetAsideLine = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          items: [
            {
              lineId: order.items[0].id,
              productId: prod.id,
              variantId: varS.id,
              quantity: 2,
              unitPrice: 1000,
            },
          ],
        });
      expect(editSetAsideLine.status).toBe(200);
      order = editSetAsideLine.body.data;
      expect(order.items[0].quantity).toBe(2);
      expect(order.items[0].variantArchived).toBe(true);

      // Record a 1500 payment so lowering total to 1000 would trigger TOTAL_BELOW_PAID
      const payRes = await request(app)
        .post(`/api/orders/${order.id}/payments`)
        .set({ ...as(OWNER_TOKEN), 'Idempotency-Key': 'prec-pay-1' })
        .send({ amount: 1500, method: 'CASH', kind: 'PAYMENT' });
      expect(payRes.status).toBe(201);
      order = payRes.body.data;

      // Edit: 400 (lineId variant swap) beats 409 VARIANT_ARCHIVED on another new line (AC-9)
      const edit400Wins = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          items: [
            { lineId: order.items[0].id, productId: prod.id, variantId: varM.id, quantity: 2 },
            { productId: prod.id, variantId: varS.id, quantity: 1 },
          ],
        });
      expect(edit400Wins.status).toBe(400);

      // Edit: 400 merge and total checks beat 409 VARIANT_ARCHIVED (AC-9)
      const editMergedOverflow = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          items: [
            { productId: prod.id, variantId: varS.id, quantity: 600 },
            { productId: prod.id, variantId: varS.id, quantity: 600 },
          ],
        });
      expect(editMergedOverflow.status).toBe(400);
      expect(editMergedOverflow.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        fields: ['items'],
      });

      const editConflictingPrices = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          items: [
            { productId: prod.id, variantId: varS.id, quantity: 1, unitPrice: 1000 },
            { productId: prod.id, variantId: varS.id, quantity: 1, unitPrice: 1200 },
          ],
        });
      expect(editConflictingPrices.status).toBe(400);
      expect(editConflictingPrices.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        fields: ['items'],
      });

      const editExcessDiscount = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          discount: 5000,
          items: [{ productId: prod.id, variantId: varS.id, quantity: 1 }],
        });
      expect(editExcessDiscount.status).toBe(400);
      expect(editExcessDiscount.body).toMatchObject({
        error: 'VALIDATION_ERROR',
        fields: ['discount'],
      });

      // Locked repository edit path enforces the same 400-before-VARIANT_ARCHIVED precedence (AC-9, AC-11)
      await expect(
        inBiz(BIZ, () =>
          orderRepo.update(
            order.id,
            order.version,
            { discount: 5000 },
            null,
            { businessId: BIZ, userId: OWNER, action: 'ORDER_UPDATED' },
            {
              rawItems: [{ productId: prod.id, variantId: varS.id as string, quantity: 1 }],
              effectiveDeliveryFee: 0,
              effectiveDiscount: 5000,
              nonItemChangedFields: ['discount'],
            },
          ),
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      await expect(
        inBiz(BIZ, () =>
          orderRepo.update(
            order.id,
            order.version,
            {},
            null,
            { businessId: BIZ, userId: OWNER, action: 'ORDER_UPDATED' },
            {
              rawItems: [
                { productId: prod.id, variantId: varS.id as string, quantity: 600 },
                { productId: prod.id, variantId: varS.id as string, quantity: 600 },
              ],
              effectiveDeliveryFee: 0,
              effectiveDiscount: 0,
              nonItemChangedFields: [],
            },
          ),
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      // Edit: 409 VARIANT_ARCHIVED beats TOTAL_BELOW_PAID and CUSTOMER_ARCHIVED (AC-9)
      const editArchivedBeatsPaidAndCust = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          customerId: archivedCustId,
          items: [{ productId: prod.id, variantId: varS.id, quantity: 1, unitPrice: 1000 }],
        });
      expect(editArchivedBeatsPaidAndCust.status).toBe(409);
      expect(editArchivedBeatsPaidAndCust.body.error).toBe('VARIANT_ARCHIVED');

      // Move order to SHIPPED (locked) -> ORDER_LOCKED beats VARIANT_ARCHIVED (AC-9)
      for (const nextStatus of ['CONFIRMED', 'PROCESSING', 'SHIPPED'] as const) {
        const stRes = await request(app)
          .post(`/api/orders/${order.id}/status`)
          .set(as(OWNER_TOKEN))
          .send({ version: order.version, status: nextStatus });
        expect(stRes.status).toBe(200);
        order = stRes.body.data;
      }

      const editLockedWins = await request(app)
        .patch(`/api/orders/${order.id}`)
        .set(as(OWNER_TOKEN))
        .send({
          version: order.version,
          items: [{ productId: prod.id, variantId: varS.id, quantity: 1 }],
        });
      expect(editLockedWins.status).toBe(409);
      expect(editLockedWins.body.error).toBe('ORDER_LOCKED');
    });
  });

  describe('migration 0012 on seeded data (AC-1)', () => {
    it('leaves existing variants active with intact positions and enforces the set-aside check constraint and partial index', async () => {
      const scratchName = `fcommerce_var_mig_${Date.now()}`;
      const { adminUrl, targetUrl } = migrationScratchUrl(scratchName);
      const admin = new Pool({ connectionString: adminUrl });
      await admin.query(`CREATE DATABASE "${scratchName}"`);

      const scratch = new Pool({ connectionString: targetUrl });
      scratch.on('error', () => {
        // Ignore idle connection termination notices during scratch DB teardown.
      });
      try {
        const journalRaw = await fs.readFile(
          path.join(MIGRATIONS_FOLDER, 'meta', '_journal.json'),
          'utf8',
        );
        const journal = JSON.parse(journalRaw) as { entries: { idx: number; tag: string }[] };
        const preFiles = journal.entries
          .filter((entry) => entry.idx <= 11)
          .map((entry) => `${entry.tag}.sql`);
        const postFiles = journal.entries
          .filter((entry) => entry.idx === 12)
          .map((entry) => `${entry.tag}.sql`);
        expect(postFiles).toHaveLength(1);

        await runMigrationFiles(scratch, preFiles);

        // Seed business, category, product, and two variants before migration 0012
        const bizId = '00000000-0000-0000-0000-000000008001';
        const catId = '00000000-0000-0000-0000-000000008002';
        const prodId = '00000000-0000-0000-0000-000000008003';
        const var0Id = '00000000-0000-0000-0000-000000008004';
        const var1Id = '00000000-0000-0000-0000-000000008005';
        await scratch.query(
          `INSERT INTO businesses (id, name, currency, timezone) VALUES ($1, 'Seed Co', 'BDT', 'Asia/Dhaka')`,
          [bizId],
        );
        await scratch.query(
          `INSERT INTO categories (id, business_id, name) VALUES ($1, $2, 'Tops')`,
          [catId, bizId],
        );
        await scratch.query(
          `INSERT INTO products (id, business_id, category_id, name, price, options)
           VALUES ($1, $2, $3, 'Seed Shirt', 900, '[{"name":"Size","values":["S","M"]}]'::jsonb)`,
          [prodId, bizId, catId],
        );
        await scratch.query(
          `INSERT INTO product_variants (id, business_id, product_id, position, combination, sku, stock_count) VALUES
            ($1, $3, $4, 0, '{"Size":"S"}'::jsonb, 'SEED-S', 5),
            ($2, $3, $4, 1, '{"Size":"M"}'::jsonb, 'SEED-M', 7)`,
          [var0Id, var1Id, bizId, prodId],
        );

        await runMigrationFiles(scratch, postFiles);

        // Seeded rows remain active with original positions
        const migrated = await scratch.query<{
          id: string;
          position: number | null;
          archived_at: Date | null;
        }>(`SELECT id, position, archived_at FROM product_variants ORDER BY position ASC`);
        expect(migrated.rows).toEqual([
          { id: var0Id, position: 0, archived_at: null },
          { id: var1Id, position: 1, archived_at: null },
        ]);

        // Check constraint rejects position IS NULL with archived_at IS NULL
        await expect(
          scratch.query(
            `UPDATE product_variants SET position = NULL, archived_at = NULL WHERE id = $1`,
            [var0Id],
          ),
        ).rejects.toThrow(/product_variants_set_aside_archived/);

        // Partial index order_items_variant_idx exists
        const idx = await scratch.query<{ indexdef: string }>(
          `SELECT indexdef FROM pg_indexes WHERE tablename = 'order_items' AND indexname = 'order_items_variant_idx'`,
        );
        expect(idx.rows).toHaveLength(1);
        expect(idx.rows[0].indexdef).toMatch(/variant_id IS NOT NULL/i);
      } finally {
        await scratch.end();
        await admin.query(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
        await admin.end();
      }
    }, 30_000);
  });
});
