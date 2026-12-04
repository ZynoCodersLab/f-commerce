import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { DashboardErrorCode, DashboardSchema } from '@f-commerce/contracts';
import { createDashboardRouter, dashboardRouter } from './dashboard.controller.js';
import { orderRouter } from './order.controller.js';
import { paymentRouter } from './payment.controller.js';
import { productRouter } from './product.controller.js';
import { DashboardService } from '../../application/services/dashboard.service.js';
import { config } from '../../infrastructure/config.js';
import { NotFoundError } from '../../domain/errors.js';
import { OrderStatus } from '../../domain/entities/order.entity.js';
import { PaymentKind, PaymentMethod } from '../../domain/entities/financial.entity.js';
import { todayInTimeZone } from '../../domain/timezone.js';
import { resolveDashboardWindows } from '../../domain/dashboard-window.js';
import { getDb } from '../../infrastructure/database/drizzle/client.js';
import { runWithContext } from '../../infrastructure/database/drizzle/context.js';
import { DrizzleDashboardRepository } from '../../infrastructure/database/drizzle/repositories/dashboard.repository.js';
import {
  businesses,
  categories,
  customers,
  orderItems,
  orders,
  payments,
  productVariants,
  products,
} from '../../infrastructure/database/drizzle/schema.js';
import {
  startPg,
  stopPg,
  resetDatabase,
  seedMembership,
} from '../../test-support/pg-test-database.js';
import type { IDashboardRepository } from '../../application/ports/dashboard.repository.js';

const app = express();
app.use(express.json());
app.use('/api/dashboard', dashboardRouter);
app.use('/api/orders', orderRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/products', productRouter);

const BIZ = '00000000-0000-0000-0000-0000000002a1';
const OTHER_BIZ = '00000000-0000-0000-0000-0000000002b2';
const NY_BIZ = '00000000-0000-0000-0000-0000000002c3';
const KIRITIMATI_BIZ = '00000000-0000-0000-0000-0000000002d4';
const CORRUPT_TZ_BIZ = '00000000-0000-0000-0000-0000000002e5';

const OWNER = '00000000-0000-0000-0000-0000000003a1';
const STAFF = '00000000-0000-0000-0000-0000000003b2';
const REMOVED = '00000000-0000-0000-0000-0000000003c3';
const INVITED = '00000000-0000-0000-0000-0000000003d4';
const OUTSIDER = '00000000-0000-0000-0000-0000000003e5';

function tokenFor(
  userId: string,
  memberships: { businessId: string; role: 'OWNER' | 'STAFF' }[],
): string {
  return jwt.sign({ userId, memberships }, config.JWT_SECRET);
}

const OWNER_TOKEN = tokenFor(OWNER, [
  { businessId: BIZ, role: 'OWNER' },
  { businessId: NY_BIZ, role: 'OWNER' },
  { businessId: KIRITIMATI_BIZ, role: 'OWNER' },
  { businessId: CORRUPT_TZ_BIZ, role: 'OWNER' },
]);
const STAFF_TOKEN = tokenFor(STAFF, [{ businessId: BIZ, role: 'STAFF' }]);
const REMOVED_TOKEN = tokenFor(REMOVED, [{ businessId: BIZ, role: 'STAFF' }]);
const INVITED_TOKEN = tokenFor(INVITED, [{ businessId: BIZ, role: 'STAFF' }]);
const OUTSIDER_TOKEN = tokenFor(OUTSIDER, [{ businessId: OTHER_BIZ, role: 'OWNER' }]);

function as(token: string, businessId = BIZ) {
  return { authorization: `Bearer ${token}`, 'x-business-id': businessId };
}

/** Build a UTC Date matching a Dhaka wall-clock time (UTC+6, no DST). */
function dhakaTime(isoDate: string, hhmm = '12:00'): Date {
  return new Date(`${isoDate}T${hhmm}:00+06:00`);
}

function addDays(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

describe('GET /api/dashboard (PostgreSQL route & repository integration)', () => {
  beforeAll(async () => {
    await startPg();
  }, 30_000);

  afterAll(async () => {
    await stopPg();
  });

  beforeEach(async () => {
    await resetDatabase();
    await getDb()
      .insert(businesses)
      .values([
        {
          id: BIZ,
          name: 'Dhaka Desk',
          currency: 'BDT',
          timezone: 'Asia/Dhaka',
          onboardingComplete: true,
        },
        {
          id: OTHER_BIZ,
          name: 'Other Tenant',
          currency: 'BDT',
          timezone: 'Asia/Dhaka',
          onboardingComplete: true,
        },
        {
          id: NY_BIZ,
          name: 'New York Desk',
          currency: 'USD',
          timezone: 'America/New_York',
          onboardingComplete: true,
        },
        {
          id: KIRITIMATI_BIZ,
          name: 'Kiritimati Desk',
          currency: 'USD',
          timezone: 'Pacific/Kiritimati',
          onboardingComplete: true,
        },
        {
          id: CORRUPT_TZ_BIZ,
          name: 'Corrupt Zone Desk',
          currency: 'BDT',
          timezone: 'Mars/Olympus',
          onboardingComplete: true,
        },
      ]);

    await seedMembership(BIZ, OWNER, 'OWNER', { status: 'ACTIVE' });
    await seedMembership(BIZ, STAFF, 'STAFF', { status: 'ACTIVE' });
    await seedMembership(BIZ, REMOVED, 'STAFF', { status: 'REMOVED' });
    await seedMembership(BIZ, INVITED, 'STAFF', { status: 'INVITED' });
    await seedMembership(OTHER_BIZ, OUTSIDER, 'OWNER', { status: 'ACTIVE' });
    await seedMembership(NY_BIZ, OWNER, 'OWNER', { status: 'ACTIVE' });
    await seedMembership(KIRITIMATI_BIZ, OWNER, 'OWNER', { status: 'ACTIVE' });
    await seedMembership(CORRUPT_TZ_BIZ, OWNER, 'OWNER', { status: 'ACTIVE' });
  });

  // covers: AC-2, AC-3, AC-4, AC-5, AC-7, AC-8, AC-9, AC-10, AC-16, AC-17
  it('computes exact metrics across ranges, cross checks payments/products/orders, and sets no-store (AC-2..AC-10, AC-16, AC-17)', async () => {
    const db = getDb();
    const today = todayInTimeZone('Asia/Dhaka');
    const yesterday = addDays(today, -1);
    const threeDaysAgo = addDays(today, -3);
    const tenDaysAgo = addDays(today, -10);

    const [cat] = await db
      .insert(categories)
      .values({ businessId: BIZ, name: 'Apparel' })
      .returning();
    const [otherCat] = await db
      .insert(categories)
      .values({ businessId: OTHER_BIZ, name: 'Other Apparel' })
      .returning();

    const [cust] = await db
      .insert(customers)
      .values({ businessId: BIZ, name: 'Farhana Akter', phone: '+8801711111111' })
      .returning();
    const [otherCust] = await db
      .insert(customers)
      .values({ businessId: OTHER_BIZ, name: 'Outsider Buyer', phone: '+8801722222222' })
      .returning();

    // Products for stock alerts:
    // 1. Out of stock (non-variant, stock 0) -> "Beta Scarf"
    // 2. Out of stock (variant product where active variants sum to 0, archived variant has 50) -> "alpha tee"
    // 3. Low stock (non-variant, stock 1 <= threshold 5) -> "Linen Shirt"
    // 4. Low stock (variant product: active variants 1 + 2 = 3 <= threshold 5; archived variant has 99) -> "Cotton Kurta"
    // 5. Low stock (non-variant, stock 4 <= threshold 5) -> "Denim Jacket"
    // 6. Low stock (non-variant, stock 5 <= threshold 5) -> "Wool Hat" (6th urgent -> excluded from top 5)
    // 7. In stock (non-variant, stock 20) -> never in urgent or counts
    // 8. Archived out-of-stock -> excluded from counts and urgent
    const insertedProducts = await db
      .insert(products)
      .values([
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Beta Scarf',
          price: 1000,
          cost: 400,
          stockCount: 0,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'alpha tee',
          price: 800,
          cost: 300,
          stockCount: 99,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Linen Shirt',
          price: 1200,
          cost: 500,
          stockCount: 1,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Cotton Kurta',
          price: 1500,
          cost: 600,
          stockCount: 99,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Denim Jacket',
          price: 2000,
          cost: 900,
          stockCount: 4,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Wool Hat',
          price: 600,
          cost: 200,
          stockCount: 5,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'In Stock Bag',
          price: 2500,
          cost: 1000,
          stockCount: 20,
          lowStockThreshold: 5,
        },
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Archived Item',
          price: 500,
          cost: 100,
          stockCount: 0,
          lowStockThreshold: 5,
          isArchived: true,
          archivedAt: new Date(),
        },
      ])
      .returning();

    const [pBeta, pAlpha, pLinen, pKurta] = insertedProducts;

    await db.insert(productVariants).values([
      // alpha tee: active variant 0 + archived variant 50 -> outOfStock, available 0
      {
        businessId: BIZ,
        productId: pAlpha.id,
        combination: { Size: 'M' },
        stockCount: 0,
        position: 0,
        archivedAt: null,
      },
      {
        businessId: BIZ,
        productId: pAlpha.id,
        combination: { Size: 'L' },
        stockCount: 50,
        position: 1,
        archivedAt: new Date(),
      },
      // Cotton Kurta: active variants 1 + 2 = 3 (both <= 5, lowStock) + archived 99
      {
        businessId: BIZ,
        productId: pKurta.id,
        combination: { Size: 'S' },
        stockCount: 1,
        position: 0,
        archivedAt: null,
      },
      {
        businessId: BIZ,
        productId: pKurta.id,
        combination: { Size: 'M' },
        stockCount: 2,
        position: 1,
        archivedAt: null,
      },
      {
        businessId: BIZ,
        productId: pKurta.id,
        combination: { Size: 'XL' },
        stockCount: 99,
        position: 2,
        archivedAt: new Date(),
      },
    ]);

    // Other tenant product & order to prove strict tenant isolation.
    const [otherProd] = await db
      .insert(products)
      .values({
        businessId: OTHER_BIZ,
        categoryId: otherCat.id,
        name: 'Secret Other Product',
        price: 99999,
        cost: 100,
        stockCount: 0,
        lowStockThreshold: 5,
      })
      .returning();

    const [otherOrder] = await db
      .insert(orders)
      .values({
        businessId: OTHER_BIZ,
        customerId: otherCust.id,
        orderNumber: 'ORD-9999',
        status: OrderStatus.PENDING,
        customerNameSnapshot: 'Outsider Buyer',
        customerPhoneSnapshot: '+8801722222222',
        subtotal: 50000,
        deliveryFee: 0,
        discount: 0,
        total: 50000,
        paidAmount: 25000,
        dueAmount: 25000,
        createdAt: dhakaTime(today, '11:00'),
        updatedAt: dhakaTime(today, '11:00'),
      })
      .returning();

    await db.insert(orderItems).values({
      businessId: OTHER_BIZ,
      orderId: otherOrder.id,
      productId: otherProd.id,
      productNameSnapshot: 'Secret Other Product',
      priceSnapshot: 50000,
      costSnapshot: 0,
      quantity: 1,
      subtotal: 50000,
    });

    await db.insert(payments).values({
      businessId: OTHER_BIZ,
      orderId: otherOrder.id,
      kind: PaymentKind.PAYMENT,
      amount: 25000,
      method: PaymentMethod.CASH,
      paymentDate: today,
      recordedByUserId: OUTSIDER,
      recordedByName: 'Outsider',
    });

    // Main business orders:
    // Order 1 (today, PENDING, overdue): 2 lines (proves no fan out), one zero-cost line, deliveryFee 100, discount 200
    //   subtotal=2400, total=2300, paid=1000, due=1300
    //   items: line1 qty=2 cost=400 (=800), line2 qty=1 cost=0 (=0, zeroCostLineCount +1)
    //   gross profit contribution = (2400 - 200) - 800 = 1400
    const [o1] = await db
      .insert(orders)
      .values({
        businessId: BIZ,
        customerId: cust.id,
        orderNumber: 'ORD-0001',
        status: OrderStatus.PENDING,
        customerNameSnapshot: 'Farhana Akter',
        customerPhoneSnapshot: '+8801711111111',
        subtotal: 2400,
        deliveryFee: 100,
        discount: 200,
        total: 2300,
        paidAmount: 1000,
        dueAmount: 1300,
        deliveryDeadline: yesterday, // overdue!
        createdAt: dhakaTime(today, '10:00'),
        updatedAt: dhakaTime(today, '10:00'),
      })
      .returning();

    await db.insert(orderItems).values([
      {
        businessId: BIZ,
        orderId: o1.id,
        productId: pBeta.id,
        productNameSnapshot: 'Beta Scarf',
        priceSnapshot: 1000,
        costSnapshot: 400,
        quantity: 2,
        subtotal: 2000,
        position: 0,
      },
      {
        businessId: BIZ,
        orderId: o1.id,
        productId: pLinen.id,
        productNameSnapshot: 'Linen Shirt',
        priceSnapshot: 400,
        costSnapshot: 0,
        quantity: 1,
        subtotal: 400,
        position: 1,
      },
    ]);

    // Order 2 (today, CONFIRMED, due today -> NOT overdue): discount exceeds subtotal -> negative gross profit!
    //   subtotal=500, deliveryFee=150, discount=600, total=50, paid=50, due=0
    //   item: qty=1 cost=200 -> gross profit contribution = (500 - 600) - 200 = -300
    const [o2] = await db
      .insert(orders)
      .values({
        businessId: BIZ,
        customerId: cust.id,
        orderNumber: 'ORD-0002',
        status: OrderStatus.CONFIRMED,
        customerNameSnapshot: 'Farhana Akter',
        customerPhoneSnapshot: '+8801711111111',
        subtotal: 500,
        deliveryFee: 150,
        discount: 600,
        total: 50,
        paidAmount: 50,
        dueAmount: 0,
        deliveryDeadline: today, // today is NOT overdue
        createdAt: dhakaTime(today, '14:00'),
        updatedAt: dhakaTime(today, '14:00'),
      })
      .returning();

    await db.insert(orderItems).values({
      businessId: BIZ,
      orderId: o2.id,
      productId: pAlpha.id,
      productNameSnapshot: 'alpha tee',
      priceSnapshot: 500,
      costSnapshot: 200,
      quantity: 1,
      subtotal: 500,
    });

    // Order 3 (yesterday, SHIPPED, overdue): subtotal=3000, delivery=100, discount=0, total=3100, paid=2000, due=1100
    //   item: qty=3 cost=500 (=1500) -> gross profit = 3000 - 1500 = 1500
    const [o3] = await db
      .insert(orders)
      .values({
        businessId: BIZ,
        customerId: cust.id,
        orderNumber: 'ORD-0003',
        status: OrderStatus.SHIPPED,
        customerNameSnapshot: 'Farhana Akter',
        customerPhoneSnapshot: '+8801711111111',
        subtotal: 3000,
        deliveryFee: 100,
        discount: 0,
        total: 3100,
        paidAmount: 2000,
        dueAmount: 1100,
        deliveryDeadline: yesterday, // overdue!
        createdAt: dhakaTime(yesterday, '16:00'),
        updatedAt: dhakaTime(yesterday, '16:00'),
      })
      .returning();

    await db.insert(orderItems).values({
      businessId: BIZ,
      orderId: o3.id,
      productId: pLinen.id,
      productNameSnapshot: 'Linen Shirt',
      priceSnapshot: 1000,
      costSnapshot: 500,
      quantity: 3,
      subtotal: 3000,
    });

    // Order 4 (today, CANCELLED with paidAmount=700): excluded from bookedSales/ordersPlaced/grossProfit,
    // counts toward refundOwed (700) and refundOwedOrderCount (1) and appears in recentOrders!
    const [o4] = await db
      .insert(orders)
      .values({
        businessId: BIZ,
        customerId: cust.id,
        orderNumber: 'ORD-0004',
        status: OrderStatus.CANCELLED,
        customerNameSnapshot: 'Farhana Akter',
        customerPhoneSnapshot: '+8801711111111',
        subtotal: 700,
        deliveryFee: 0,
        discount: 0,
        total: 700,
        paidAmount: 700,
        dueAmount: 0,
        deliveryDeadline: yesterday, // cancelled is NEVER overdue
        createdAt: dhakaTime(today, '15:00'),
        updatedAt: dhakaTime(today, '15:00'),
      })
      .returning();

    await db.insert(orderItems).values({
      businessId: BIZ,
      orderId: o4.id,
      productId: pBeta.id,
      productNameSnapshot: 'Beta Scarf',
      priceSnapshot: 700,
      costSnapshot: 0, // cancelled order must not count toward zeroCostLineCount
      quantity: 1,
      subtotal: 700,
    });

    // Order 5 (3 days ago, PROCESSING): in 7d current window
    const [o5] = await db
      .insert(orders)
      .values({
        businessId: BIZ,
        customerId: cust.id,
        orderNumber: 'ORD-0005',
        status: OrderStatus.PROCESSING,
        customerNameSnapshot: 'Farhana Akter',
        customerPhoneSnapshot: '+8801711111111',
        subtotal: 1200,
        deliveryFee: 0,
        discount: 0,
        total: 1200,
        paidAmount: 1200,
        dueAmount: 0,
        createdAt: dhakaTime(threeDaysAgo, '12:00'),
        updatedAt: dhakaTime(threeDaysAgo, '12:00'),
      })
      .returning();

    await db.insert(orderItems).values({
      businessId: BIZ,
      orderId: o5.id,
      productId: pLinen.id,
      productNameSnapshot: 'Linen Shirt',
      priceSnapshot: 1200,
      costSnapshot: 500,
      quantity: 1,
      subtotal: 1200,
    });

    // Order 6 (10 days ago, DELIVERED, past deadline -> DELIVERED is NEVER overdue): in 7d previous window
    const [o6] = await db
      .insert(orders)
      .values({
        businessId: BIZ,
        customerId: cust.id,
        orderNumber: 'ORD-0006',
        status: OrderStatus.DELIVERED,
        customerNameSnapshot: 'Farhana Akter',
        customerPhoneSnapshot: '+8801711111111',
        subtotal: 4000,
        deliveryFee: 0,
        discount: 0,
        total: 4000,
        paidAmount: 4000,
        dueAmount: 0,
        deliveryDeadline: tenDaysAgo,
        createdAt: dhakaTime(tenDaysAgo, '12:00'),
        updatedAt: dhakaTime(tenDaysAgo, '12:00'),
      })
      .returning();

    await db.insert(orderItems).values({
      businessId: BIZ,
      orderId: o6.id,
      productId: pLinen.id,
      productNameSnapshot: 'Linen Shirt',
      priceSnapshot: 4000,
      costSnapshot: 1500,
      quantity: 1,
      subtotal: 4000,
    });

    // Payments:
    // today: +1000 PAYMENT, -1200 REFUND -> net -200 (negative!), plus +9999 voided PAYMENT (ignored)
    // yesterday: +2000 PAYMENT -> net 2000
    // 10 days ago: +4000 PAYMENT -> in 7d previous window
    await db.insert(payments).values([
      {
        businessId: BIZ,
        orderId: o1.id,
        kind: PaymentKind.PAYMENT,
        amount: 1000,
        method: PaymentMethod.CASH,
        paymentDate: today,
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
      {
        businessId: BIZ,
        orderId: o4.id,
        kind: PaymentKind.REFUND,
        amount: 1200,
        method: PaymentMethod.CASH,
        paymentDate: today,
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
      {
        businessId: BIZ,
        orderId: o1.id,
        kind: PaymentKind.PAYMENT,
        amount: 9999,
        method: PaymentMethod.CASH,
        paymentDate: today,
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
        voidedAt: new Date(),
        voidedByUserId: OWNER,
        voidedByName: 'Owner',
        voidReason: 'Entered twice',
      },
      {
        businessId: BIZ,
        orderId: o3.id,
        kind: PaymentKind.PAYMENT,
        amount: 2000,
        method: PaymentMethod.BKASH,
        paymentDate: yesterday,
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
      {
        businessId: BIZ,
        orderId: o6.id,
        kind: PaymentKind.PAYMENT,
        amount: 4000,
        method: PaymentMethod.CASH,
        paymentDate: tenDaysAgo,
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
    ]);

    // 1) Today range
    const todayRes = await request(app).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(todayRes.status).toBe(200);
    expect(todayRes.headers['cache-control']).toBe('no-store');
    const todayData = DashboardSchema.parse(todayRes.body.data);

    expect(todayData.range).toBe('today');
    expect(todayData.timeZone).toBe('Asia/Dhaka');
    expect(todayData.today).toBe(today);
    expect(todayData.headline).toEqual({
      bookedSales: { current: 2350, previous: 3100 },
      cashCollected: { current: -200, previous: 2000 },
      grossProfit: { current: 1100, previous: 1500 }, // 1400 + (-300) = 1100
      ordersPlaced: { current: 2, previous: 1 },
      zeroCostLineCount: 1,
    });
    expect(todayData.orderQueue).toEqual({
      pending: 1, // o1
      toShip: 2, // o2 CONFIRMED + o5 PROCESSING
      shipped: 1, // o3
      overdue: 2, // o1 + o3 (o2 due today, o4 cancelled, o6 delivered)
    });
    expect(todayData.moneyDue).toEqual({
      totalDue: 2400, // o1 (1300) + o3 (1100)
      dueOrderCount: 2,
      refundOwed: 700, // o4
      refundOwedOrderCount: 1,
    });
    expect(todayData.inventory.outOfStockCount).toBe(2);
    expect(todayData.inventory.lowStockCount).toBe(4);
    expect(todayData.inventory.urgent).toEqual([
      { id: pAlpha.id, name: 'alpha tee', stockStatus: 'outOfStock', availableStock: 0 },
      { id: pBeta.id, name: 'Beta Scarf', stockStatus: 'outOfStock', availableStock: 0 },
      { id: pLinen.id, name: 'Linen Shirt', stockStatus: 'lowStock', availableStock: 1 },
      { id: pKurta.id, name: 'Cotton Kurta', stockStatus: 'lowStock', availableStock: 3 },
      {
        id: insertedProducts[4].id,
        name: 'Denim Jacket',
        stockStatus: 'lowStock',
        availableStock: 4,
      },
    ]);
    expect(todayData.recentOrders).toHaveLength(5);
    expect(todayData.recentOrders.map((o) => o.orderNumber)).toEqual([
      'ORD-0004',
      'ORD-0002',
      'ORD-0001',
      'ORD-0003',
      'ORD-0005',
    ]);
    expect(todayData.gettingStarted).toEqual({ hasAnyOrder: true, hasAnyActiveProduct: true });

    // 2) Staff receives the exact same payload (ignoring generatedAt millisecond difference)
    const staffRes = await request(app).get('/api/dashboard?range=today').set(as(STAFF_TOKEN));
    expect(staffRes.status).toBe(200);
    expect({ ...staffRes.body.data, generatedAt: '' }).toEqual({
      ...todayData,
      generatedAt: '',
    });

    // 3) 7d range
    const weekRes = await request(app).get('/api/dashboard?range=7d').set(as(OWNER_TOKEN));
    expect(weekRes.status).toBe(200);
    const weekData = DashboardSchema.parse(weekRes.body.data);
    expect(weekData.headline.bookedSales).toEqual({
      current: 2300 + 50 + 3100 + 1200, // o1 + o2 + o3 + o5
      previous: 4000, // o6
    });
    expect(weekData.headline.ordersPlaced).toEqual({ current: 4, previous: 1 });
    expect(weekData.headline.cashCollected).toEqual({ current: -200 + 2000, previous: 4000 });

    // 4) Cross-check Cash collected === GET /api/payments summary.net
    const ledgerRes = await request(app)
      .get(`/api/payments?from=${weekData.from}&to=${weekData.to}`)
      .set(as(OWNER_TOKEN));
    expect(ledgerRes.status).toBe(200);
    expect(weekData.headline.cashCollected.current).toBe(ledgerRes.body.data.summary.net);

    // 5) Cross-check Stock counts === GET /api/products?stockStatus=
    const outListRes = await request(app)
      .get('/api/products?stockStatus=outOfStock&limit=50')
      .set(as(OWNER_TOKEN));
    const lowListRes = await request(app)
      .get('/api/products?stockStatus=lowStock&limit=50')
      .set(as(OWNER_TOKEN));
    expect(outListRes.body.data.items.length).toBe(todayData.inventory.outOfStockCount);
    expect(lowListRes.body.data.items.length).toBe(todayData.inventory.lowStockCount);

    // 6) Cross-check Recent orders paymentStatus & refundOwed === GET /api/orders
    const ordersListRes = await request(app).get('/api/orders?limit=5').set(as(OWNER_TOKEN));
    expect(ordersListRes.status).toBe(200);
    expect(todayData.recentOrders).toEqual(ordersListRes.body.data.items);

    // 7) Cancellation moves history: cancelling yesterday's o3 removes it from previous bookedSales
    //    and moves its paidAmount (2000) into refunds owed.
    await db
      .update(orders)
      .set({ status: OrderStatus.CANCELLED, dueAmount: 0 })
      .where(eq(orders.id, o3.id));

    const afterCancelRes = await request(app)
      .get('/api/dashboard?range=today')
      .set(as(OWNER_TOKEN));
    expect(afterCancelRes.status).toBe(200);
    expect(afterCancelRes.body.data.headline.bookedSales.previous).toBe(0);
    expect(afterCancelRes.body.data.headline.ordersPlaced.previous).toBe(0);
    expect(afterCancelRes.body.data.moneyDue).toEqual({
      totalDue: 1300,
      dueOrderCount: 1,
      refundOwed: 2700, // o4 (700) + o3 (2000)
      refundOwedOrderCount: 2,
    });
  });

  // covers: AC-3, AC-5, AC-8
  it('handles integer overflow sums beyond 2^31 - 1 without int4 overflow (AC-3, AC-5, AC-8)', async () => {
    const db = getDb();
    const today = todayInTimeZone('Asia/Dhaka');
    const [cat] = await db.insert(categories).values({ businessId: BIZ, name: 'Bulk' }).returning();
    const [cust] = await db
      .insert(customers)
      .values({ businessId: BIZ, name: 'Wholesale', phone: '+8801700000001' })
      .returning();
    const [prod] = await db
      .insert(products)
      .values({
        businessId: BIZ,
        categoryId: cat.id,
        name: 'Bulk Fabric',
        price: 1_500_000_000,
        cost: 1_500_000,
        stockCount: 50,
      })
      .returning();

    const [big1, big2] = await db
      .insert(orders)
      .values([
        {
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-BIG-1',
          status: OrderStatus.CONFIRMED,
          customerNameSnapshot: 'Wholesale',
          customerPhoneSnapshot: '+8801700000001',
          subtotal: 1_500_000_000,
          deliveryFee: 0,
          discount: 0,
          total: 1_500_000_000,
          paidAmount: 0,
          dueAmount: 1_500_000_000,
          createdAt: dhakaTime(today, '09:00'),
          updatedAt: dhakaTime(today, '09:00'),
        },
        {
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-BIG-2',
          status: OrderStatus.CONFIRMED,
          customerNameSnapshot: 'Wholesale',
          customerPhoneSnapshot: '+8801700000001',
          subtotal: 1_800_000_000,
          deliveryFee: 0,
          discount: 0,
          total: 1_800_000_000,
          paidAmount: 0,
          dueAmount: 1_800_000_000,
          createdAt: dhakaTime(today, '10:00'),
          updatedAt: dhakaTime(today, '10:00'),
        },
      ])
      .returning();

    // cost_snapshot * quantity = 1_500_000 * 2_000 = 3_000_000_000 (> 2^31 - 1!)
    await db.insert(orderItems).values([
      {
        businessId: BIZ,
        orderId: big1.id,
        productId: prod.id,
        productNameSnapshot: 'Bulk Fabric',
        priceSnapshot: 1_500_000_000,
        costSnapshot: 1_500_000,
        quantity: 2_000,
        subtotal: 1_500_000_000,
      },
      {
        businessId: BIZ,
        orderId: big2.id,
        productId: prod.id,
        productNameSnapshot: 'Bulk Fabric',
        priceSnapshot: 1_800_000_000,
        costSnapshot: 100,
        quantity: 1,
        subtotal: 1_800_000_000,
      },
    ]);

    const res = await request(app).get('/api/dashboard?range=today').set(as(OWNER_TOKEN));
    expect(res.status).toBe(200);
    expect(res.body.data.headline.bookedSales.current).toBe(3_300_000_000);
    expect(res.body.data.headline.grossProfit.current).toBe(3_300_000_000 - 3_000_000_100);
    expect(res.body.data.moneyDue.totalDue).toBe(3_300_000_000);
  });

  // covers: AC-2, AC-3, AC-16
  it('buckets orders by Pacific/Kiritimati, America/New_York DST boundaries, corrupt zone fallback, and 22023 retry (AC-2, AC-3, AC-16)', async () => {
    const db = getDb();
    const [nyCust] = await db
      .insert(customers)
      .values({ businessId: NY_BIZ, name: 'NY Buyer', phone: '+12125550101' })
      .returning();
    const [kiCust] = await db
      .insert(customers)
      .values({ businessId: KIRITIMATI_BIZ, name: 'Kiritimati Buyer', phone: '+68675001' })
      .returning();

    // America/New_York spring forward day: 2026-03-08 (EST UTC-5 at 00:00 -> EDT UTC-4 at 23:30)
    // 2026-03-08 23:30 EDT === 2026-03-09T03:30:00Z
    // 2026-03-09 00:15 EDT === 2026-03-09T04:15:00Z
    await db.insert(orders).values([
      {
        businessId: NY_BIZ,
        customerId: nyCust.id,
        orderNumber: 'ORD-NY-DST1',
        status: OrderStatus.CONFIRMED,
        customerNameSnapshot: 'NY Buyer',
        customerPhoneSnapshot: '+12125550101',
        subtotal: 1000,
        deliveryFee: 0,
        discount: 0,
        total: 1000,
        paidAmount: 0,
        dueAmount: 1000,
        createdAt: new Date('2026-03-09T03:30:00.000Z'), // 2026-03-08 23:30 in NY
        updatedAt: new Date('2026-03-09T03:30:00.000Z'),
      },
      {
        businessId: NY_BIZ,
        customerId: nyCust.id,
        orderNumber: 'ORD-NY-DST2',
        status: OrderStatus.CONFIRMED,
        customerNameSnapshot: 'NY Buyer',
        customerPhoneSnapshot: '+12125550101',
        subtotal: 2000,
        deliveryFee: 0,
        discount: 0,
        total: 2000,
        paidAmount: 0,
        dueAmount: 2000,
        createdAt: new Date('2026-03-09T04:15:00.000Z'), // 2026-03-09 00:15 in NY
        updatedAt: new Date('2026-03-09T04:15:00.000Z'),
      },
    ]);

    const repo = new DrizzleDashboardRepository();
    const service = new DashboardService(repo);

    // Query NY_BIZ at 2026-03-09 06:00Z (2026-03-09 02:00 EDT in NY):
    // today = 2026-03-09 (2000), previous = 2026-03-08 (1000).
    const nyDto = await runWithContext({ businessId: NY_BIZ }, () =>
      service.getDashboard({ range: 'today' }, new Date('2026-03-09T06:00:00.000Z')),
    );
    expect(nyDto.today).toBe('2026-03-09');
    expect(nyDto.headline.bookedSales).toEqual({ current: 2000, previous: 1000 });

    // Pacific/Kiritimati (UTC+14): 2026-04-14 23:30 +14 === 2026-04-14T09:30:00Z
    await db.insert(orders).values({
      businessId: KIRITIMATI_BIZ,
      customerId: kiCust.id,
      orderNumber: 'ORD-KI-1',
      status: OrderStatus.CONFIRMED,
      customerNameSnapshot: 'Kiritimati Buyer',
      customerPhoneSnapshot: '+68675001',
      subtotal: 777,
      deliveryFee: 0,
      discount: 0,
      total: 777,
      paidAmount: 0,
      dueAmount: 777,
      createdAt: new Date('2026-04-14T09:30:00.000Z'),
      updatedAt: new Date('2026-04-14T09:30:00.000Z'),
    });

    // At 2026-04-14T11:00:00Z it is already 2026-04-15 01:00 in Kiritimati!
    const kiDto = await runWithContext({ businessId: KIRITIMATI_BIZ }, () =>
      service.getDashboard({ range: 'today' }, new Date('2026-04-14T11:00:00.000Z')),
    );
    expect(kiDto.today).toBe('2026-04-15');
    expect(kiDto.headline.bookedSales).toEqual({ current: 0, previous: 777 });

    // Corrupt stored timezone falls back to Asia/Dhaka via route.
    const corruptRes = await request(app)
      .get('/api/dashboard?range=today')
      .set(as(OWNER_TOKEN, CORRUPT_TZ_BIZ));
    expect(corruptRes.status).toBe(200);
    expect(corruptRes.body.data.timeZone).toBe('Asia/Dhaka');

    // Real PostgreSQL 22023 error rolls back first transaction and succeeds on fresh Asia/Dhaka transaction.
    await runWithContext({ businessId: BIZ }, async () => {
      await expect(
        repo.getSnapshot({
          timeZone: 'Invalid/Pg_Zone_Name',
          today: '2026-04-14',
          windows: resolveDashboardWindows('today', '2026-04-14'),
        }),
      ).rejects.toThrow();

      // Fresh transaction immediately after rollback succeeds cleanly.
      const recovered = await repo.getSnapshot({
        timeZone: 'Asia/Dhaka',
        today: '2026-04-14',
        windows: resolveDashboardWindows('today', '2026-04-14'),
      });
      expect(recovered.headline.ordersPlaced).toEqual({ current: 0, previous: 0 });
    });
  });

  // covers: AC-2, AC-16
  it('validates range query strictly and maps 57014 timeouts to 503 DASHBOARD_TIMEOUT (AC-2, AC-16)', async () => {
    const badRange = await request(app).get('/api/dashboard?range=year').set(as(OWNER_TOKEN));
    expect(badRange.status).toBe(400);
    expect(badRange.headers['cache-control']).toBe('no-store');
    expect(badRange.body).toMatchObject({ error: 'VALIDATION_ERROR', fields: ['range'] });

    const duplicateRange = await request(app)
      .get('/api/dashboard?range=today&range=7d')
      .set(as(OWNER_TOKEN));
    expect(duplicateRange.status).toBe(400);
    expect(duplicateRange.headers['cache-control']).toBe('no-store');
    expect(duplicateRange.body).toMatchObject({ error: 'VALIDATION_ERROR', fields: ['range'] });

    const timeoutRepo: IDashboardRepository = {
      findBusinessTimeZone: async () => ({ businessId: BIZ, timezone: 'Asia/Dhaka' }),
      getSnapshot: async () => {
        throw new Error('DrizzleQueryError', {
          cause: Object.assign(new Error('statement timeout'), { code: '57014' }),
        });
      },
    };
    const timeoutApp = express();
    timeoutApp.use('/api/dashboard', createDashboardRouter(new DashboardService(timeoutRepo)));

    const timeoutRes = await request(timeoutApp).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(timeoutRes.status).toBe(503);
    expect(timeoutRes.headers['cache-control']).toBe('no-store');
    expect(timeoutRes.body).toMatchObject({ error: DashboardErrorCode.DASHBOARD_TIMEOUT });
  });

  // covers: AC-11, AC-16, AC-17
  it('enforces auth, active membership, tenant isolation, and getting started existence flags (AC-11, AC-16, AC-17)', async () => {
    // Missing token -> 401 with Cache-Control: no-store
    const noAuth = await request(app).get('/api/dashboard');
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers['cache-control']).toBe('no-store');

    // Removed or invited memberships -> 403
    const removedRes = await request(app).get('/api/dashboard').set(as(REMOVED_TOKEN));
    expect(removedRes.status).toBe(403);
    const invitedRes = await request(app).get('/api/dashboard').set(as(INVITED_TOKEN));
    expect(invitedRes.status).toBe(403);

    // Outsider trying to access BIZ -> 403
    const crossTenant = await request(app).get('/api/dashboard').set(as(OUTSIDER_TOKEN, BIZ));
    expect(crossTenant.status).toBe(403);

    // Getting started progression on empty business
    const freshRes = await request(app).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(freshRes.status).toBe(200);
    expect(freshRes.body.data.gettingStarted).toEqual({
      hasAnyOrder: false,
      hasAnyActiveProduct: false,
    });

    const db = getDb();
    const [cat] = await db
      .insert(categories)
      .values({ businessId: BIZ, name: 'Goods' })
      .returning();

    // Only an archived product -> still hasAnyActiveProduct: false
    await db.insert(products).values({
      businessId: BIZ,
      categoryId: cat.id,
      name: 'Retired',
      price: 100,
      isArchived: true,
      archivedAt: new Date(),
    });
    const archivedOnlyRes = await request(app).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(archivedOnlyRes.body.data.gettingStarted).toEqual({
      hasAnyOrder: false,
      hasAnyActiveProduct: false,
    });

    // Active product -> hasAnyActiveProduct: true, hasAnyOrder: false
    await db.insert(products).values({
      businessId: BIZ,
      categoryId: cat.id,
      name: 'Active Item',
      price: 100,
      stockCount: 10,
    });
    const activeProdRes = await request(app).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(activeProdRes.body.data.gettingStarted).toEqual({
      hasAnyOrder: false,
      hasAnyActiveProduct: true,
    });

    // Any order (even CANCELLED) -> hasAnyOrder: true
    const [cust] = await db
      .insert(customers)
      .values({ businessId: BIZ, name: 'Buyer', phone: '+8801700000099' })
      .returning();
    await db.insert(orders).values({
      businessId: BIZ,
      customerId: cust.id,
      orderNumber: 'ORD-0001',
      status: OrderStatus.CANCELLED,
      customerNameSnapshot: 'Buyer',
      customerPhoneSnapshot: '+8801700000099',
      subtotal: 100,
      deliveryFee: 0,
      discount: 0,
      total: 100,
      paidAmount: 0,
      dueAmount: 0,
    });
    const hasOrderRes = await request(app).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(hasOrderRes.body.data.gettingStarted).toEqual({
      hasAnyOrder: true,
      hasAnyActiveProduct: true,
    });
  });

  // covers: AC-2, AC-3, AC-4, AC-5
  it('excludes orders and payments in the gap between non-contiguous month windows (AC-2, AC-3, AC-4, AC-5)', async () => {
    const db = getDb();
    const [cat] = await db
      .insert(categories)
      .values({ businessId: BIZ, name: 'Goods' })
      .returning();
    const [cust] = await db
      .insert(customers)
      .values({ businessId: BIZ, name: 'Month Buyer', phone: '+8801712345678' })
      .returning();
    const [prod] = await db
      .insert(products)
      .values({
        businessId: BIZ,
        categoryId: cat.id,
        name: 'Jamdani',
        price: 2400,
        cost: 900,
        stockCount: 10,
      })
      .returning();

    const [prevOrder, gapOrder, currOrder, oldOrder] = await db
      .insert(orders)
      .values([
        {
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-M-PREV',
          status: OrderStatus.DELIVERED,
          customerNameSnapshot: 'Month Buyer',
          customerPhoneSnapshot: '+8801712345678',
          subtotal: 1800,
          deliveryFee: 0,
          discount: 0,
          total: 1800,
          paidAmount: 1500,
          dueAmount: 300,
          createdAt: dhakaTime('2026-03-05', '12:00'),
          updatedAt: dhakaTime('2026-03-05', '12:00'),
        },
        {
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-M-GAP',
          status: OrderStatus.DELIVERED,
          customerNameSnapshot: 'Month Buyer',
          customerPhoneSnapshot: '+8801712345678',
          subtotal: 9000,
          deliveryFee: 0,
          discount: 0,
          total: 9000,
          paidAmount: 9000,
          dueAmount: 0,
          createdAt: dhakaTime('2026-03-20', '12:00'), // strictly between previousTo (03-10) and from (04-01)
          updatedAt: dhakaTime('2026-03-20', '12:00'),
        },
        {
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-M-CURR',
          status: OrderStatus.CONFIRMED,
          customerNameSnapshot: 'Month Buyer',
          customerPhoneSnapshot: '+8801712345678',
          subtotal: 2400,
          deliveryFee: 100,
          discount: 0,
          total: 2500,
          paidAmount: 2000,
          dueAmount: 500,
          createdAt: dhakaTime('2026-04-05', '12:00'),
          updatedAt: dhakaTime('2026-04-05', '12:00'),
        },
        {
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-M-OLD',
          status: OrderStatus.DELIVERED,
          customerNameSnapshot: 'Month Buyer',
          customerPhoneSnapshot: '+8801712345678',
          subtotal: 7000,
          deliveryFee: 0,
          discount: 0,
          total: 7000,
          paidAmount: 7000,
          dueAmount: 0,
          createdAt: dhakaTime('2026-02-28', '23:30'),
          updatedAt: dhakaTime('2026-02-28', '23:30'),
        },
      ])
      .returning();

    await db.insert(orderItems).values([
      {
        businessId: BIZ,
        orderId: prevOrder.id,
        productId: prod.id,
        productNameSnapshot: 'Jamdani',
        priceSnapshot: 1800,
        costSnapshot: 600,
        quantity: 1,
        subtotal: 1800,
      },
      {
        businessId: BIZ,
        orderId: gapOrder.id,
        productId: prod.id,
        productNameSnapshot: 'Jamdani',
        priceSnapshot: 9000,
        costSnapshot: 0, // must not leak into zeroCostLineCount
        quantity: 1,
        subtotal: 9000,
      },
      {
        businessId: BIZ,
        orderId: currOrder.id,
        productId: prod.id,
        productNameSnapshot: 'Jamdani',
        priceSnapshot: 2400,
        costSnapshot: 900,
        quantity: 1,
        subtotal: 2400,
      },
      {
        businessId: BIZ,
        orderId: oldOrder.id,
        productId: prod.id,
        productNameSnapshot: 'Jamdani',
        priceSnapshot: 7000,
        costSnapshot: 1000,
        quantity: 1,
        subtotal: 7000,
      },
    ]);

    await db.insert(payments).values([
      {
        businessId: BIZ,
        orderId: prevOrder.id,
        kind: PaymentKind.PAYMENT,
        amount: 1500,
        method: PaymentMethod.CASH,
        paymentDate: '2026-03-05',
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
      {
        businessId: BIZ,
        orderId: gapOrder.id,
        kind: PaymentKind.PAYMENT,
        amount: 9000,
        method: PaymentMethod.CASH,
        paymentDate: '2026-03-20',
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
      {
        businessId: BIZ,
        orderId: currOrder.id,
        kind: PaymentKind.PAYMENT,
        amount: 2000,
        method: PaymentMethod.CASH,
        paymentDate: '2026-04-05',
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
      {
        businessId: BIZ,
        orderId: oldOrder.id,
        kind: PaymentKind.PAYMENT,
        amount: 7000,
        method: PaymentMethod.CASH,
        paymentDate: '2026-02-28',
        recordedByUserId: OWNER,
        recordedByName: 'Owner',
      },
    ]);

    const service = new DashboardService(new DrizzleDashboardRepository());
    const monthDto = await runWithContext({ businessId: BIZ }, () =>
      service.getDashboard({ range: 'month' }, new Date('2026-04-10T06:00:00.000Z')),
    );

    expect(monthDto.range).toBe('month');
    expect(monthDto.from).toBe('2026-04-01');
    expect(monthDto.to).toBe('2026-04-10');
    expect(monthDto.previousFrom).toBe('2026-03-01');
    expect(monthDto.previousTo).toBe('2026-03-10');
    expect(monthDto.headline).toEqual({
      bookedSales: { current: 2500, previous: 1800 },
      cashCollected: { current: 2000, previous: 1500 },
      grossProfit: { current: 1500, previous: 1200 },
      ordersPlaced: { current: 1, previous: 1 },
      zeroCostLineCount: 0,
    });

    // Also verify HTTP ?range=month route contract
    const httpRes = await request(app).get('/api/dashboard?range=month').set(as(OWNER_TOKEN));
    expect(httpRes.status).toBe(200);
    expect(DashboardSchema.parse(httpRes.body.data).range).toBe('month');
  });

  // covers: AC-3, AC-7, AC-8, AC-10
  it('excludes RETURNED orders from sales/overdue, handles DST fall-back exact midnights, and tie-breaks recentOrders by id DESC (AC-3, AC-7, AC-8, AC-10)', async () => {
    const db = getDb();
    const today = todayInTimeZone('Asia/Dhaka');
    const yesterday = addDays(today, -1);
    const [cat] = await db
      .insert(categories)
      .values({ businessId: BIZ, name: 'Goods' })
      .returning();
    const [cust] = await db
      .insert(customers)
      .values({ businessId: BIZ, name: 'Return Buyer', phone: '+8801712340000' })
      .returning();
    const [prod] = await db
      .insert(products)
      .values({
        businessId: BIZ,
        categoryId: cat.id,
        name: 'Shawl',
        price: 850,
        cost: 0,
        stockCount: 10,
      })
      .returning();

    const sameTimestamp = dhakaTime(today, '11:00');
    const LOW_ID = '00000000-0000-0000-0000-00000000aa01';
    const HIGH_ID = '00000000-0000-0000-0000-00000000aa02';

    const [returnedOrder] = await db
      .insert(orders)
      .values([
        {
          id: LOW_ID,
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-RET-1',
          status: OrderStatus.RETURNED,
          customerNameSnapshot: 'Return Buyer',
          customerPhoneSnapshot: '+8801712340000',
          subtotal: 850,
          deliveryFee: 0,
          discount: 0,
          total: 850,
          paidAmount: 850,
          dueAmount: 0,
          deliveryDeadline: yesterday,
          createdAt: sameTimestamp,
          updatedAt: sameTimestamp,
        },
        {
          id: HIGH_ID,
          businessId: BIZ,
          customerId: cust.id,
          orderNumber: 'ORD-TIE-2',
          status: OrderStatus.PENDING,
          customerNameSnapshot: 'Return Buyer',
          customerPhoneSnapshot: '+8801712340000',
          subtotal: 500,
          deliveryFee: 0,
          discount: 0,
          total: 500,
          paidAmount: 0,
          dueAmount: 500,
          createdAt: sameTimestamp,
          updatedAt: sameTimestamp,
        },
      ])
      .returning();

    await db.insert(orderItems).values({
      businessId: BIZ,
      orderId: returnedOrder.id,
      productId: prod.id,
      productNameSnapshot: 'Shawl',
      priceSnapshot: 850,
      costSnapshot: 0,
      quantity: 1,
      subtotal: 850,
    });

    const res = await request(app).get('/api/dashboard?range=today').set(as(OWNER_TOKEN));
    expect(res.status).toBe(200);
    expect(res.body.data.headline.bookedSales.current).toBe(500);
    expect(res.body.data.headline.ordersPlaced.current).toBe(1);
    expect(res.body.data.headline.zeroCostLineCount).toBe(0);
    expect(res.body.data.orderQueue.overdue).toBe(0);
    expect(res.body.data.moneyDue).toEqual({
      totalDue: 500,
      dueOrderCount: 1,
      refundOwed: 850,
      refundOwedOrderCount: 1,
    });
    expect(res.body.data.recentOrders.map((o: { id: string }) => o.id)).toEqual([HIGH_ID, LOW_ID]);

    // America/New_York DST fall-back 25-hour day: 2026-11-01 (EDT UTC-4 -> EST UTC-5)
    // 2026-11-02T03:30:00Z = 2026-11-01 22:30 EST (previous)
    // 2026-11-02T04:59:59.999Z = 2026-11-01 23:59:59.999 EST (previous)
    // 2026-11-02T05:00:00.000Z = 2026-11-02 00:00:00.000 EST (current)
    const [nyCust] = await db
      .insert(customers)
      .values({ businessId: NY_BIZ, name: 'Fall Buyer', phone: '+12125550199' })
      .returning();

    await db.insert(orders).values([
      {
        businessId: NY_BIZ,
        customerId: nyCust.id,
        orderNumber: 'ORD-FB-1',
        status: OrderStatus.CONFIRMED,
        customerNameSnapshot: 'Fall Buyer',
        customerPhoneSnapshot: '+12125550199',
        subtotal: 300,
        deliveryFee: 0,
        discount: 0,
        total: 300,
        paidAmount: 0,
        dueAmount: 300,
        createdAt: new Date('2026-11-02T03:30:00.000Z'),
        updatedAt: new Date('2026-11-02T03:30:00.000Z'),
      },
      {
        businessId: NY_BIZ,
        customerId: nyCust.id,
        orderNumber: 'ORD-FB-2',
        status: OrderStatus.CONFIRMED,
        customerNameSnapshot: 'Fall Buyer',
        customerPhoneSnapshot: '+12125550199',
        subtotal: 400,
        deliveryFee: 0,
        discount: 0,
        total: 400,
        paidAmount: 0,
        dueAmount: 400,
        createdAt: new Date('2026-11-02T04:59:59.999Z'),
        updatedAt: new Date('2026-11-02T04:59:59.999Z'),
      },
      {
        businessId: NY_BIZ,
        customerId: nyCust.id,
        orderNumber: 'ORD-FB-3',
        status: OrderStatus.CONFIRMED,
        customerNameSnapshot: 'Fall Buyer',
        customerPhoneSnapshot: '+12125550199',
        subtotal: 900,
        deliveryFee: 0,
        discount: 0,
        total: 900,
        paidAmount: 0,
        dueAmount: 900,
        createdAt: new Date('2026-11-02T05:00:00.000Z'),
        updatedAt: new Date('2026-11-02T05:00:00.000Z'),
      },
    ]);

    const service = new DashboardService(new DrizzleDashboardRepository());
    const fallDto = await runWithContext({ businessId: NY_BIZ }, () =>
      service.getDashboard({ range: 'today' }, new Date('2026-11-02T12:00:00.000Z')),
    );
    expect(fallDto.today).toBe('2026-11-02');
    expect(fallDto.headline.bookedSales).toEqual({ current: 900, previous: 700 });
    expect(fallDto.headline.ordersPlaced).toEqual({ current: 1, previous: 2 });
  });

  // covers: AC-9
  it('matches products stockStatus across archived-only variants, mixed active variants, zero threshold, and id tie-breaks (AC-9)', async () => {
    const db = getDb();
    const [cat] = await db
      .insert(categories)
      .values({ businessId: BIZ, name: 'Stock' })
      .returning();

    const PROD_ID_LOW = '00000000-0000-0000-0000-00000000cc01';
    const PROD_ID_HIGH = '00000000-0000-0000-0000-00000000cc02';

    const inserted = await db
      .insert(products)
      .values([
        // All variants archived -> falls back to products.stockCount (0 -> outOfStock)
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'All Archived Variants',
          price: 500,
          stockCount: 0,
          lowStockThreshold: 5,
        },
        // Mixed active variants (10 > 5 and 0) -> inStock (excluded from alerts)
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Mixed Variant Item',
          price: 700,
          stockCount: 0,
          lowStockThreshold: 5,
        },
        // Zero threshold with stock 1 -> inStock (never lowStock)
        {
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Zero Threshold Item',
          price: 300,
          stockCount: 1,
          lowStockThreshold: 0,
        },
        // Identical low stock (2) and case-insensitively equal name -> tie-breaks by id ASC
        {
          id: PROD_ID_HIGH,
          businessId: BIZ,
          categoryId: cat.id,
          name: 'scarf',
          price: 400,
          stockCount: 2,
          lowStockThreshold: 5,
        },
        {
          id: PROD_ID_LOW,
          businessId: BIZ,
          categoryId: cat.id,
          name: 'Scarf',
          price: 400,
          stockCount: 2,
          lowStockThreshold: 5,
        },
      ])
      .returning();

    const [allArchivedProd, mixedProd] = inserted;

    await db.insert(productVariants).values([
      {
        businessId: BIZ,
        productId: allArchivedProd.id,
        combination: { Size: 'M' },
        stockCount: 50,
        position: 0,
        archivedAt: new Date(),
      },
      {
        businessId: BIZ,
        productId: mixedProd.id,
        combination: { Size: 'S' },
        stockCount: 0,
        position: 0,
        archivedAt: null,
      },
      {
        businessId: BIZ,
        productId: mixedProd.id,
        combination: { Size: 'L' },
        stockCount: 10,
        position: 1,
        archivedAt: null,
      },
    ]);

    const dashRes = await request(app).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.inventory.outOfStockCount).toBe(1);
    expect(dashRes.body.data.inventory.lowStockCount).toBe(2);
    expect(dashRes.body.data.inventory.urgent).toEqual([
      {
        id: allArchivedProd.id,
        name: 'All Archived Variants',
        stockStatus: 'outOfStock',
        availableStock: 0,
      },
      {
        id: PROD_ID_LOW,
        name: 'Scarf',
        stockStatus: 'lowStock',
        availableStock: 2,
      },
      {
        id: PROD_ID_HIGH,
        name: 'scarf',
        stockStatus: 'lowStock',
        availableStock: 2,
      },
    ]);

    // Parity with GET /api/products?stockStatus=
    const [outList, lowList, inList] = await Promise.all([
      request(app).get('/api/products?stockStatus=outOfStock&limit=50').set(as(OWNER_TOKEN)),
      request(app).get('/api/products?stockStatus=lowStock&limit=50').set(as(OWNER_TOKEN)),
      request(app).get('/api/products?stockStatus=inStock&limit=50').set(as(OWNER_TOKEN)),
    ]);
    expect(outList.body.data.items).toHaveLength(1);
    expect(lowList.body.data.items).toHaveLength(2);
    expect(inList.body.data.items).toHaveLength(2);
  });

  // covers: AC-16, AC-17
  it('rejects tampered/expired tokens and bad business headers with no-store, and maps NotFound/unexpected errors safely (AC-16, AC-17)', async () => {
    const tamperedToken = jwt.sign(
      { userId: OWNER, memberships: [{ businessId: BIZ, role: 'OWNER' }] },
      'wrong-secret',
    );
    const expiredToken = jwt.sign(
      { userId: OWNER, memberships: [{ businessId: BIZ, role: 'OWNER' }] },
      config.JWT_SECRET,
      { expiresIn: -10 },
    );

    const tamperedRes = await request(app).get('/api/dashboard').set(as(tamperedToken));
    expect(tamperedRes.status).toBe(401);
    expect(tamperedRes.headers['cache-control']).toBe('no-store');

    const expiredRes = await request(app).get('/api/dashboard').set(as(expiredToken));
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.headers['cache-control']).toBe('no-store');

    const missingBizHeader = await request(app)
      .get('/api/dashboard')
      .set({ authorization: `Bearer ${OWNER_TOKEN}` });
    expect(missingBizHeader.status).toBe(400);
    expect(missingBizHeader.headers['cache-control']).toBe('no-store');

    const invalidBizHeader = await request(app)
      .get('/api/dashboard')
      .set({ authorization: `Bearer ${OWNER_TOKEN}`, 'x-business-id': 'not-a-uuid' });
    expect(invalidBizHeader.status).toBe(400);
    expect(invalidBizHeader.headers['cache-control']).toBe('no-store');

    // Direct repository tenant guards when tenant context is absent or malformed
    const repo = new DrizzleDashboardRepository();
    expect(await repo.findBusinessTimeZone()).toBeNull();
    await expect(
      runWithContext({ businessId: 'not-a-uuid' }, () =>
        repo.getSnapshot({
          timeZone: 'Asia/Dhaka',
          today: '2026-04-14',
          windows: resolveDashboardWindows('today', '2026-04-14'),
        }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    // Controller maps NotFoundError -> 404 and unexpected errors -> 500 with Cache-Control: no-store
    const notFoundRepo: IDashboardRepository = {
      findBusinessTimeZone: async () => null,
      getSnapshot: async () => {
        throw new Error('should not run');
      },
    };
    const notFoundApp = express();
    notFoundApp.use('/api/dashboard', createDashboardRouter(new DashboardService(notFoundRepo)));

    const notFoundRes = await request(notFoundApp).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers['cache-control']).toBe('no-store');

    const crashRepo: IDashboardRepository = {
      findBusinessTimeZone: async () => ({ businessId: BIZ, timezone: 'Asia/Dhaka' }),
      getSnapshot: async () => {
        throw new Error('sensitive internal db crash');
      },
    };
    const crashApp = express();
    crashApp.use('/api/dashboard', createDashboardRouter(new DashboardService(crashRepo)));

    const crashRes = await request(crashApp).get('/api/dashboard').set(as(OWNER_TOKEN));
    expect(crashRes.status).toBe(500);
    expect(crashRes.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(crashRes.body)).not.toContain('sensitive internal db crash');
  });
});
