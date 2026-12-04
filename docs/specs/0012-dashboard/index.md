# 0012. Live seller dashboard from one aggregate read

**Date**: 2026-12-03
**Status**: Accepted

## Summary

This replaces the hardcoded sample dashboard with a live one. A seller picks Today, Last 7 days, or This month and sees booked sales, cash collected, gross profit (before expenses), and orders placed, each compared with the previous period, plus a live order queue, money still due, stock alerts, and the five newest orders. All numbers come from one new read only endpoint (`GET /api/dashboard`) that reads existing tables in one consistent snapshot, using the business timezone for every day boundary. There is no schema change, no cache, and no chart; `/` now redirects to `/dashboard` until the marketing site takes it over.

## Requirements

**User stories**:

- As an owner or staff member, I want to open the app and see today's sales, collections, and profit next to yesterday's so that I know how the business is doing at a glance.
- As an owner or staff member, I want to switch to the last 7 days or this month so that I can see the trend without opening reports.
- As an owner or staff member, I want to see how many orders need confirming, shipping, or are overdue so that I know what to do next.
- As an owner or staff member, I want to see the money still owed to me and the refunds I owe so that nothing slips through.
- As an owner or staff member, I want the products that are out of stock or running low called out so that I restock before orders fail.
- As a new seller, I want a short getting started panel so that I know to add a product and create my first order.

**Acceptance criteria**:

- **AC-1**: `/dashboard` is the signed in home. It renders inside `AppShell` and shows nothing until `useRequireAuth` reports ready, so a signed out visitor goes to `/login`. `/` answers a temporary redirect (307, never permanent) to `/dashboard`. `DashboardSurface`, the sample `MetricCard` figures, the sample `orders` array, and the `/reports` link are deleted from `frontend/src/components/shell/shell.tsx`; no hardcoded figure, sample order, or sample copy remains anywhere in the dashboard.
- **AC-2**: `GET /api/dashboard?range=today|7d|month` resolves a window of business calendar days `[from, to]` (inclusive). `businesses.timezone` is canonicalized through `resolveTimeZone` from `@f-commerce/contracts`, and a missing, corrupt, or invalid stored zone falls back to `Asia/Dhaka` (spec 0008). `today` (written D) is `todayInTimeZone(timeZone)` at request time. Windows: `today` is `[D, D]`; `7d` is `[D minus 6, D]`; `month` is `[first day of D's month, D]`. Previous windows: `today` is `[D minus 1, D minus 1]`; `7d` is `[D minus 13, D minus 7]`; `month` runs from the first day of the previous month to the same day number in that month, clamped to that month's last day (March 31 compares with February 1 to February 28, or 29 in a leap year). A missing `range` means `today`. The controller validates `req.query` directly with `DashboardQuerySchema` without coercing arrays to undefined, so any invalid or duplicate value (such as `?range=today&range=7d`) returns 400 `VALIDATION_ERROR` with `fields: ['range']`. The response echoes `range`, `timeZone` (the zone actually used, including `Asia/Dhaka` when the AC-16 retry runs), `today`, `from`, `to`, `previousFrom`, `previousTo`, and `generatedAt`.
- **AC-3**: **Booked sales** is the sum of `orders.total` and **Orders placed** is the count, over orders whose `created_at` falls inside the window and whose current status is not `CANCELLED` or `RETURNED`. "Inside the window" means `created_at >= (from at 00:00 in the business zone)` and `created_at < (to plus 1 day at 00:00 in the business zone)`, both computed by PostgreSQL `AT TIME ZONE`, so a daylight saving day has its real length and the `orders_business_created_idx` index serves the range. The previous window uses the same rule. Because the rule uses the current status, an order cancelled today leaves the window it was placed in on the next load. PostgreSQL sums use `COALESCE(SUM(...), 0)::bigint` (never `::int`) parsed with `Number(...)` so large totals never overflow 32 bit integers.
- **AC-4**: **Cash collected** is the sum of non voided `PAYMENT` amounts minus the sum of non voided `REFUND` amounts whose `payment_date` lies between `from` and `to` inclusive. It equals the `net` of `GET /api/payments?from=&to=` for the same days and may be negative. The previous window uses the same rule. Sums use `COALESCE(SUM(...), 0)::bigint` parsed with `Number(...)`.
- **AC-5**: **Gross profit** is, over the AC-3 order set, the sum of `(subtotal minus discount)` minus the sum of `order_items.cost_snapshot::bigint × order_items.quantity`. The delivery fee is excluded. It may be negative (including when a valid discount exceeds `subtotal`). `order_items` is aggregated in its own query or subquery rather than joined directly into the `orders` totals query so multi line orders never multiply order totals. The card is titled "Gross profit" with the visible qualifier "before expenses". The response carries `zeroCostLineCount`, the number of order lines in the AC-3 set whose `cost_snapshot` is 0; when it is above 0 the card shows "N sold items have no cost set, so profit may be overstated" ("1 sold item has" for one). The previous window uses the same rule (no zero cost count needed for it). All multiplications and sums use `::bigint` (never `int4 * int4` or `::int`) parsed with `Number(...)`.
- **AC-6**: Each of the four headline cards (Booked sales, Cash collected, Gross profit, Orders placed) shows its current value and a comparison with the previous window, using the window phrases `"yesterday"` (`today`), `"previous 7 days"` (`7d`), and `"same days last month"` (`month`):
  - When `current === previous` (including both `0`): text is `"No change"` (no window phrase), neutral tone, neutral minus icon.
  - When `previous === 0` and `current > 0`: text is `"New"` (no percent, no window phrase), positive tone, up icon.
  - When `previous === 0` and `current < 0`: text is `"Down from 0"` (no percent, no window phrase, never `"New"`), danger tone, down icon.
  - When `current !== previous` and `previous !== 0`, compute `Math.round(((current - previous) / Math.abs(previous)) * 100)`. If that rounded value is `0` or `-0`: text is `"Under 1% up vs <period>"` with positive tone and up icon when `current > previous`, or `"Under 1% down vs <period>"` with danger tone and down icon when `current < previous`.
  - Otherwise: text is the signed whole percent (`"+12% vs <period>"` or `"−8% vs <period>"`, using Unicode minus `−`), positive tone with up icon when positive, danger tone with down icon when negative.
  - Direction is carried by the sign, the icon, and the text, never by color alone.
- **AC-7**: The **order queue** ignores the window and counts live orders: **Pending** (status `PENDING`), **To ship** (`CONFIRMED` plus `PROCESSING`), **Shipped** (`SHIPPED`), and **Overdue** (`delivery_deadline < D` and status in `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, the same rule as the Overdue badge in spec 0007 and spec 0008). The section header includes an `"Open orders"` link to `/orders`.
- **AC-8**: The **money due** section ignores the window: **Total due** is the sum of `due_amount` and **orders with money due** is the count, over orders whose status is not `CANCELLED` or `RETURNED` and whose `due_amount > 0`. **Refunds owed** is the sum of `paid_amount` and its order count over `CANCELLED` or `RETURNED` orders with `paid_amount > 0` (spec 0010). It also shows the window's Cash collected figure from AC-4. The section header includes `"Open orders"` (to `/orders`) and `"View payments"` (to `/payments`) links.
- **AC-9**: The **stock** section counts non archived products (`is_archived = false`) whose derived stock status is low stock and out of stock, using the same SQL rule as `GET /api/products?stockStatus=` (only active variants count, specs 0006 and 0011; the shared `stockStatusCondition` wraps its outer `OR` in parentheses), so the counts always match that filter. It lists at most 5 urgent products: out of stock first, then low stock by available stock ascending, then `lower(name)` ascending, then `id` ascending. Each row shows the name, a text stock status label, and the available stock (product `stock_count` for a product with no active variants, else the sum of active variant stock), and links to `/products/:id`. In stock products never appear. A "Review stock" link goes to `/products`.
- **AC-10**: **Recent orders** lists the 5 newest orders of any status, ordered by `created_at` then `id`, both descending, in the existing `OrderSummary` shape. Each shows the order number, customer name, order status badge, payment status badge, total, and time placed formatted with `formatDateTime` in the business zone, and opens `/orders/:id`. An "Open orders" link goes to `/orders`. Phones show cards; wider screens show a table.
- **AC-11**: When the business has no order at all (any status, any date), a **getting started** panel appears immediately below the dashboard header and above the headline cards (in both phone and desktop order) with two steps: "Add your first product" (shown done when at least one non archived product exists, otherwise linking to `/products?new=1`) and "Create your first order" (linking to `/orders/new`). Every section still renders with zeros and its empty state ("No orders yet" for recent orders, "No stock alerts" when both stock counts are 0). The panel disappears once any order exists.
- **AC-12**: The dashboard header offers three quick actions to both roles: **Create order** (`/orders/new`), **Add product** (`/products?new=1`), and **Add customer** (`/customers?new=1`). On `/products?new=1`, the page waits until both `useRequireAuth` (`ready === true`) and the initial `listCategories()` load finish before consuming `new=1` and calling `openCreate()`; if the business has zero categories, it still opens the `Add product` sheet (which already links to `"Manage categories"`). On `/customers?new=1`, the page waits for `ready === true` before consuming `new=1` and opening its create sheet. Both pages remove only `new` with `router.replace` (preserving any other query parameters) so refresh and back do not reopen the sheet, and wrap their `useSearchParams` reader in a `<Suspense>` boundary so Next 16 builds succeed.
- **AC-13**: The range switch writes the choice to the URL (`?range=7d` or `?range=month`; Today removes the `range` parameter) with `router.replace`, so refresh, back, and shared links keep it. Navigating to `/dashboard?range=today` or an unknown `?range` treats the range as Today and removes `range` via `router.replace` on load. Every `router.replace` builds from the current `URLSearchParams` so unrelated query parameters stay intact. The switch is keyboard operable and exposes the selected option to assistive technology.
- **AC-14**: Data loads on open and always reloads immediately on range change, on business change, and on manual **Refresh**. It also reloads when the window regains focus or becomes visible, throttled only for focus and visibility reloads so they run only when `lastSuccessfulLoadAt` is at least 60 seconds old (and never auto retrying on focus when the first load failed and `lastSuccessfulLoadAt` is null). An in flight guard ensures rapid `visibilitychange` plus `focus` events fire at most one request. Switching `businessId` immediately clears `data`, `lastSuccessfulLoadAt`, and `error` back to the initial loading skeleton state so another business's numbers never stay on screen. The freshness label reads `"Updated just now"` (under 1 minute), `"Updated 1 min ago"` (1 minute), `"Updated N min ago"` (2 to 59 minutes), or `"Updated over 1 hr ago"` (60 minutes or more), updating locally every 30 seconds with no network polling. A response for an older range or business is discarded so the latest request always wins.
- **AC-15**: A failed first load (network error, request timeout, 5xx, 503 `DASHBOARD_TIMEOUT`, or an unhandled non ok response such as a raw `401` when refresh is unreachable) shows a full error state (`ErrorState` with `retryLabel="Retry"` so the button reads **Retry**, while existing screens keep `"Try again"`). A failed later load keeps the last good numbers on screen and shows a "Could not refresh" notice using `Alert` with `variant="warning"` (announced through `role="status"` and `aria-live="polite"`, never `variant="danger"` which uses `role="alert"`) with **Retry**. The first load shows skeletons per section; later loads keep content visible and mark the Refresh button busy. Session expiry and `BUSINESS_ACCESS_DENIED` follow the existing `apiFetch` lifecycle.
- **AC-16**: Every query behind one response runs inside one read only `REPEATABLE READ` transaction with `SET LOCAL statement_timeout = '5s'` (per SQL statement), so all sections describe the same moment. PostgreSQL error codes `57014` and `22023` are detected by walking `error.cause` through a shared helper in `backend/src/application/services/database-errors.ts` (since Drizzle wraps driver errors in `DrizzleQueryError`). A statement timeout (`57014`) returns 503 `{ error: 'DASHBOARD_TIMEOUT', message }`. Every response sends `Cache-Control: no-store`. If PostgreSQL rejects the zone name (`22023`), the first transaction rolls back (an aborted transaction cannot run more queries), and `DashboardService` recomputes `today` and `windows` in `Asia/Dhaka`, runs a brand new read only `REPEATABLE READ` transaction in `Asia/Dhaka`, echoes `timeZone: 'Asia/Dhaka'` with the recomputed window fields, and logs a warning.
- **AC-17**: The route uses `requireAuth` and `requireBusinessRole(['OWNER', 'STAFF'])`, the same as `GET /api/orders`, so only an `ACTIVE` membership passes. Owners and staff get the identical payload. Every query filters by the request tenant's `businessId`; another business's orders, payments, or products never count. No token returns 401; a missing or inactive membership returns the existing 403.
- **AC-18**: Money uses `formatMoney(value, currency)` with the currency from `BusinessSettingsProvider`; negative values show a minus sign. Timestamps use `formatDateTime` in the business zone, and time dependent labels render only after the provider reports mounted. Each section has a labeled heading, interactive targets are at least 44 px (`min-h-11`), colors use the semantic tokens at WCAG AA contrast, and the layout works from 360 px wide up to desktop.
- **AC-19**: On a phone the sections stack in this order: header (title, range switch, Refresh with its updated label, quick actions), getting started panel (when shown), headline cards (Booked sales, Cash collected, Gross profit, Orders placed), order queue, money due, stock, recent orders. Wider screens arrange the same sections in a grid that keeps this DOM and reading order. Inside `<main>`, the dashboard header title uses `<h2>Dashboard</h2>` (keeping `AppShell`'s greeting as the single `<h1>` on the page) and each section heading uses `<h3>`.

## Decision

**Chosen option**: one aggregate read endpoint over existing tables, computed on read inside one read only snapshot, with no cache and no schema change.

Add `GET /api/dashboard`, backed by a pure window resolver in `domain`, a thin `DashboardService`, and a `DrizzleDashboardRepository` that runs every aggregate in one read only transaction; the frontend `/dashboard` page renders it with the existing design system.

**Implementation skills**: `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `vercel-composition-patterns` (`vercel-labs/agent-skills`, `.agents/skills/vercel-composition-patterns/`) · `web-design-guidelines` (`vercel-labs/agent-skills`, `.agents/skills/web-design-guidelines/`) · `lucide-icons` (`aksuharun/skills`, `.agents/skills/lucide-icons/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Design source**: the existing `frontend/design.md` and current UI. Reuse `AppShell`, `Card`, `DataTable`, `RecordCard`, `EmptyState`, `Button`, `OrderStatusBadge`, and `PaymentStatusBadge`; move the sample `MetricCard` into `frontend/src/components/dashboard/` as a real, prop driven component with a comparison line.

**Data model sketch**: no new table, column, index, or migration. The endpoint reads:

| Table              | Columns read                                                                                                                                     | Used for                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `businesses`       | `timezone`, `currency` (currency is shown from the provider, not the API)                                                                        | Window bounds                     |
| `orders`           | `id`, `status`, `total`, `subtotal`, `discount`, `paid_amount`, `due_amount`, `delivery_deadline`, `created_at`, plus the `OrderSummary` columns | Sales, profit, queue, due, recent |
| `order_items`      | `order_id`, `cost_snapshot`, `quantity`                                                                                                          | Item cost, zero cost lines        |
| `payments`         | `kind`, `amount`, `payment_date`, `voided_at`                                                                                                    | Cash collected                    |
| `products`         | `id`, `name`, `stock_count`, `low_stock_threshold`, `is_archived`                                                                                | Stock counts and urgent list      |
| `product_variants` | `product_id`, `stock_count`, `archived_at`                                                                                                       | Active variant stock              |

All rows are tenant scoped by `business_id`. Indexes already present serve the hot paths: `orders_business_created_idx` (window and recent orders), `orders_business_status_created_idx` (queue counts), `payments_business_date_idx` (cash collected), `order_items_order_idx` (cost join).

**State transitions**: none; the feature is read only.

**API surface**:

| Endpoint         | Method | Key inputs                                                 | Key outputs                                                                                               | Auth                       | Key errors                                                                      |
| ---------------- | ------ | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------- |
| `/api/dashboard` | GET    | `range`: `today` \| `7d` \| `month` (opt, default `today`) | `{ success: true, data: DashboardDto, message: 'Dashboard retrieved' }`, header `Cache-Control: no-store` | bearer, `OWNER` or `STAFF` | 400 `VALIDATION_ERROR` (`fields: ['range']`), 401, 403, 503 `DASHBOARD_TIMEOUT` |

Contract (new `packages/contracts/src/dashboard.ts`, exported from `src/index.ts`):

```ts
export const DASHBOARD_RANGES = ['today', '7d', 'month'] as const;
export const DashboardRangeSchema = z.enum(DASHBOARD_RANGES);
export const DashboardQuerySchema = z.object({ range: DashboardRangeSchema.default('today') });
export const DashboardErrorCode = { DASHBOARD_TIMEOUT: 'DASHBOARD_TIMEOUT' } as const;

const Count = z.number().int().min(0);
const DashboardMetricSchema = z.object({ current: z.number().int(), previous: z.number().int() });

export const DashboardSchema = z.object({
  range: DashboardRangeSchema,
  timeZone: z.string(),
  today: IsoDateSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
  previousFrom: IsoDateSchema,
  previousTo: IsoDateSchema,
  generatedAt: IsoDateTimeSchema,
  headline: z.object({
    bookedSales: DashboardMetricSchema,
    cashCollected: DashboardMetricSchema,
    grossProfit: DashboardMetricSchema,
    ordersPlaced: DashboardMetricSchema,
    zeroCostLineCount: Count,
  }),
  orderQueue: z.object({ pending: Count, toShip: Count, shipped: Count, overdue: Count }),
  moneyDue: z.object({
    totalDue: Count,
    dueOrderCount: Count,
    refundOwed: Count,
    refundOwedOrderCount: Count,
  }),
  inventory: z.object({
    lowStockCount: Count,
    outOfStockCount: Count,
    urgent: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          stockStatus: z.enum(['lowStock', 'outOfStock']),
          availableStock: z.number().int(),
        }),
      )
      .max(5),
  }),
  recentOrders: z.array(OrderSummarySchema).max(5),
  gettingStarted: z.object({ hasAnyOrder: z.boolean(), hasAnyActiveProduct: z.boolean() }),
});
export type DashboardRange = z.infer<typeof DashboardRangeSchema>;
export type DashboardDto = z.infer<typeof DashboardSchema>;
```

`timeZone` checks presence only (a response schema must still read a legacy value, per the contracts convention).

**Layers**:

- `backend/src/domain/dashboard-window.ts`: pure `resolveDashboardWindows(range, today)` returning `{ from, to, previousFrom, previousTo }` with calendar date math on `YYYY-MM-DD` strings (UTC date arithmetic on a plain date, never a local `Date`), including the month clamp.
- `backend/src/application/ports/dashboard.repository.ts`: `IDashboardRepository.getSnapshot({ timeZone, today, windows })` returning a plain DTO shaped like `DashboardDto` minus the echo fields.
- `backend/src/application/services/dashboard.service.ts`: parses `req.query` directly with `DashboardQuerySchema` (failure becomes `ValidationError` with `fields: ['range']`), reads the tenant's stored zone, canonicalizes it with `resolveTimeZone(stored) ?? DEFAULT_TIME_ZONE`, computes `today` with `todayInTimeZone`, resolves windows, and calls the repository. If the repository throws PostgreSQL code `22023` (via `hasPostgresCode` exported from `backend/src/application/services/database-errors.ts`), the service logs a warning, recomputes `today` and `windows` in `Asia/Dhaka`, runs a fresh repository call in `Asia/Dhaka`, and echoes `timeZone: 'Asia/Dhaka'` with those recomputed window fields.
- `backend/src/infrastructure/database/drizzle/repositories/dashboard.repository.ts`: one `getDb().transaction(..., { isolationLevel: 'repeatable read', accessMode: 'read only' })`, `SET LOCAL statement_timeout = '5s'` first (per SQL statement), then the aggregates. Day bounds are bound parameters: `created_at >= ($from::date)::timestamp AT TIME ZONE $tz AND created_at < (($to::date) + 1)::timestamp AT TIME ZONE $tz`. Conditional sums for `current` and `previous` each check explicit lower and upper bounds (`>= prevStart AND < prevEnd`) over the union filter because `month` windows are not contiguous. `order_items` cost and zero cost counts are aggregated in their own query or subquery (never joined directly into the `orders` totals query). All sums and `cost_snapshot::bigint * quantity` cast to `::bigint` and parse with `Number(...)`.
- Move `stockStatusCondition` (wrapping its outer `OR` in parentheses) and `activeVariantExists` out of `product.repository.ts` into `backend/src/infrastructure/database/drizzle/stock-status-sql.ts` and import it from both repositories. For recent orders, reuse `toSummary` and `ORDER_ITEM_COUNT` from `order.repository.ts` alongside `toOrderSummaryDto` from `backend/src/application/services/order-dto.ts` so `paymentStatus` and `refundOwed` match `GET /api/orders` exactly.
- `backend/src/presentation/controllers/dashboard.controller.ts`: `dashboardRouter` mounted at `/api/dashboard` in `server.ts`; passes `req.query` straight to `DashboardService`, maps `ValidationError` to 400 through the existing error helper, detects `57014` via `hasPostgresCode` and returns 503 `DASHBOARD_TIMEOUT`, and sets `Cache-Control: no-store` on every response.
- Frontend: `frontend/src/app/dashboard/page.tsx` (client page, `useRequireAuth`, a `<Suspense>` boundary around the part that reads `useSearchParams`; read the Next 16 guide in `node_modules/next/dist/docs/` first), `frontend/src/components/dashboard/` (view, metric card, range switch, order queue, money due, stock alerts, recent orders, getting started), `frontend/src/lib/dashboard-client.ts` (fetch through `apiFetch`, treat any non ok response including unhandled 401/403 as an error, parse with `DashboardSchema`, `REQUEST_TIMEOUT_MS`), `frontend/src/lib/dashboard-format.ts` (pure `compareMetric`, comparison wording, updated label, range parsing). Add an optional `retryLabel?: string` prop defaulting to `'Try again'` on `ErrorState` in `frontend/src/components/ui/primitives.tsx`, and use `Alert` with `variant="warning"` for `"Could not refresh"` (`role="status"`). Wrap `useSearchParams` readers on `frontend/src/app/products/page.tsx` and `frontend/src/app/customers/page.tsx` in `<Suspense>` as well. `frontend/src/app/page.tsx` becomes a server component calling `redirect('/dashboard')`.

**Value sourcing**:

| Action          | Value produced / displayed                 | Source                                                                                                                    |
| --------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Resolve tenant  | `businessId`                               | `getTenantId()` from the request context (spec 0003)                                                                      |
| Resolve window  | business zone                              | `businesses.timezone`, canonicalized with `resolveTimeZone` and falling back to `Asia/Dhaka` (including on `22023` retry) |
| Resolve window  | `today` (D)                                | `todayInTimeZone(zone)` at request time (`backend/src/domain/timezone.ts`)                                                |
| Resolve window  | `from`, `to`, `previousFrom`, `previousTo` | `resolveDashboardWindows(range, today)`; `range` from the query, default `today`                                          |
| Headline        | Booked sales, Orders placed                | `orders.total`, count; filter `created_at` bounds (AC-3) and status not `CANCELLED`/`RETURNED`                            |
| Headline        | Cash collected                             | `payments.amount` by `kind`, `voided_at IS NULL`, `payment_date` in `[from, to]`                                          |
| Headline        | Gross profit                               | `orders.subtotal`, `orders.discount` minus `order_items.cost_snapshot::bigint × quantity` over the AC-3 set               |
| Headline        | `zeroCostLineCount`                        | count of `order_items` in the AC-3 set with `cost_snapshot = 0`                                                           |
| Headline        | Comparison text, icon, and tone            | derived in `compareMetric(current, previous, range)` from the two values and the range                                    |
| Order queue     | Pending, To ship, Shipped                  | count of `orders.status` values (AC-7)                                                                                    |
| Order queue     | Overdue                                    | `orders.delivery_deadline < today` and active status                                                                      |
| Money due       | Total due, order count                     | `orders.due_amount`, status not closed, `due_amount > 0`                                                                  |
| Money due       | Refunds owed, order count                  | `orders.paid_amount` on `CANCELLED`/`RETURNED` with `paid_amount > 0`                                                     |
| Stock           | Low and out counts                         | `stockStatusCondition` over non archived `products` with active `product_variants`                                        |
| Stock           | Urgent rows' available stock               | `products.stock_count` when no active variant, else sum of active `product_variants.stock_count`                          |
| Recent orders   | Order rows                                 | `orders` plus `ORDER_ITEM_COUNT` through `toSummary` and `toOrderSummaryDto`                                              |
| Getting started | `hasAnyOrder`, `hasAnyActiveProduct`       | `EXISTS` on `orders`; `EXISTS` on `products` with `is_archived = false`                                                   |
| Render          | Currency                                   | `BusinessSettingsProvider` (`businesses.currency`), formatted by `formatMoney`                                            |
| Render          | Placed time, updated label                 | `formatDateTime(createdAt, provider timeZone)`; last successful load time held in page state                              |
| Render          | Selected range                             | `?range` in the URL, `today` or unknown removed via `router.replace`                                                      |
| Response        | `generatedAt`                              | server clock at the start of the transaction                                                                              |

**Key invariants**:

- Every query filters by the request tenant's `businessId`; there is no cross tenant aggregate.
- All numbers in one response come from one snapshot (read only `REPEATABLE READ`).
- Booked sales, Orders placed, and Gross profit use exactly the same order set (AC-3).
- Cash collected for `[from, to]` equals the payment ledger summary `net` for the same range.
- Stock counts equal the counts `GET /api/products?stockStatus=` returns, because both use one shared SQL condition.
- Recent orders' `paymentStatus` and `refundOwed` equal the list endpoint's, because both use `toSummary` and `toOrderSummaryDto`.
- Overdue uses the same statuses and day rule as the Overdue badge.
- The endpoint never writes and never caches.

**Security model**: authenticated route, `OWNER` and `STAFF` with an `ACTIVE` membership, identical payload for both (staff already see totals, the payment ledger, and product cost elsewhere). Tenant isolation through `AsyncLocalStorage` plus an explicit `businessId` filter in every query. The payload carries customer names already visible on the orders list; nothing new is exposed. No audit log (read only). No new rate limiter: the route is authenticated and the client throttles focus reloads to once a minute.

**Observability**: log a warning with `businessId`, `range`, and duration in ms when a request takes over 1000 ms, times out, or falls back to `Asia/Dhaka` after a PostgreSQL zone error. Never log customer names or amounts.

**Configuration required**: none. No new environment variable or credential.

**Critical test scenarios**:

- Happy path: a seeded business with orders across statuses, payments, refunds, voids, zero cost lines, and low and out of stock products returns the exact expected numbers for all three ranges, and the page renders them, verifies **AC-3**, **AC-4**, **AC-5**, **AC-7**, **AC-8**, **AC-9**, **AC-10**
- Window math: `today`, `7d`, `month` for a mid month day, the 1st of a month, March 31 (February clamp, leap and non leap), and January (previous month is December of the prior year), verifies **AC-2**
- Timezone and `22023` retry: a business on `Pacific/Kiritimati` and one on `America/New_York` across a daylight saving change count an order placed at 23:30 local in the right day; a corrupt stored zone uses `Asia/Dhaka`; a PostgreSQL `22023` error rolls back and retries in a fresh transaction with recomputed `today`, `windows`, and `timeZone: 'Asia/Dhaka'`, verifies **AC-2**, **AC-3**, **AC-16**
- Integer overflow guard: orders whose `total` sums exceed `2^31 - 1` and order lines where `cost_snapshot * quantity` exceeds `2^31 - 1` return exact `Number` sums without `int4` overflow, and multi line orders do not multiply order totals, verifies **AC-3**, **AC-5**
- Comparison edge cases: previous 0 with current above 0 reads `"New"`; previous 0 with current below 0 reads `"Down from 0"`; equal values read `"No change"`; non zero changes rounding to `0%` read `"Under 1% up vs ..."` or `"Under 1% down vs ..."`; negative and positive percents show `"−8% vs ..."` and `"+12% vs ..."` with matching icons and tones, verifies **AC-6**
- Cancellation moves history: cancelling an order placed yesterday removes it from yesterday's booked sales on the next load, and its payment moves to Refunds owed, verifies **AC-3**, **AC-8**
- Cross checks: Cash collected equals the payments ledger `net`; stock counts equal the products list filter totals, verifies **AC-4**, **AC-9**
- Timeout: a forced `statement_timeout` (`57014` unwrapped through `error.cause`) returns 503 `DASHBOARD_TIMEOUT`, and the page keeps the last good data with a `role="status"` `"Could not refresh"` notice and `"Retry"` button, verifies **AC-15**, **AC-16**
- Bad range and URL normalization: `?range=year` and duplicate `?range=today&range=7d` return 400 with `fields: ['range']`; `/dashboard?range=year` and `/dashboard?range=today&foo=1` show Today and rewrite to `/dashboard` and `/dashboard?foo=1`, verifies **AC-2**, **AC-13**
- Auth/permission: no token returns 401; a removed or invited (not `ACTIVE`) member gets 403; owner and staff get identical payloads; a second business's data never appears, verifies **AC-17**
- New business: zero orders shows the getting started panel immediately below the header and above the headline cards with zeroed sections; it disappears after the first order, verifies **AC-11**, **AC-19**
- Quick actions: `/products?new=1` waits for `ready` and `listCategories()` (including zero categories) before opening the sheet, `/customers?new=1` waits for `ready`, and both clean only `new` while preserving unrelated query params, verifies **AC-12**
- Freshness and business switch: a focus within 60 seconds of the last load does not refetch; after 60 seconds it does; simultaneous `visibilitychange` + `focus` fires one request; a failed first load does not auto retry on focus; switching `businessId` clears previous business data to skeletons immediately; a slow response for an old range is discarded, verifies **AC-14**, **AC-15**
- Sample removal and redirect: `/` returns 307 to `/dashboard`; no sample figure renders, verifies **AC-1**
- Accessibility and layout: keyboard use of the range switch, single `<h1>` in `AppShell` with `<h2>Dashboard</h2>` and `<h3>` section headings, labeled sections, status announcements, and the phone section order at 360 px, on desktop and mobile Playwright projects, verifies **AC-13**, **AC-18**, **AC-19**

## Build plan

Ordered as tracer bullet slices: the first slice runs one real number through contracts, domain, repository, API, and page; later slices thicken it.

1. **Thin thread**: add `packages/contracts/src/dashboard.ts` (full schema, with sections the slice does not compute yet returning zeros and empty arrays), `resolveDashboardWindows` with its unit tests, `hasPostgresCode` exported from `database-errors.ts`, the port, `DashboardService` (canonical `resolveTimeZone`, `req.query` direct validation, and the fresh transaction `22023` retry with `Asia/Dhaka` window recomputation), the repository transaction (read only, `REPEATABLE READ`, 5 s per statement timeout) computing Booked sales and Orders placed for both windows with `::bigint` sums, the controller mounted at `/api/dashboard` with `no-store`, 400, and 503 handling, and the `/dashboard` page (`<Suspense>` around `useSearchParams`) with the range switch, URL sync (normalizing `today` and preserving other params), two headline cards, and Refresh. Make `/` redirect, delete `DashboardSurface` and its sample data, and update existing tests that asserted the sample dashboard (`frontend/e2e/scaffold.spec.ts`, `frontend/e2e/business-onboarding.spec.ts`, `frontend/src/app/dashboard/page.test.tsx`, `frontend/src/app/page.test.tsx`), satisfies **AC-1**, **AC-2**, **AC-3**, **AC-13**, **AC-16**, **AC-17**
2. **Complete the headline**: Cash collected, Gross profit with `zeroCostLineCount` (`::bigint` multiplication and sums, separate `order_items` aggregation to prevent fan out, and explicit lower and upper bounds on both `current` and `previous` sums for non contiguous `month` windows), Orders placed comparison, `compareMetric` edge cases (`"New"`, `"Down from 0"`, `"No change"`, `"Under 1% up/down"`) with unit tests, and the real `MetricCard`, satisfies **AC-4**, **AC-5**, **AC-6**
3. **Live operational sections**: order queue and Overdue, money due and refunds owed, the shared `stock-status-sql.ts` move (with outer parentheses on `stockStatusCondition`) with the stock counts and urgent list (`lower(name) asc, id asc`), recent orders through `toSummary`, `ORDER_ITEM_COUNT`, and `toOrderSummaryDto`, each section with its header links (`"Open orders"`, `"View payments"`, `"Review stock"`) and empty state, satisfies **AC-7**, **AC-8**, **AC-9**, **AC-10**
4. **Getting started and quick actions**: the existence flags, the panel between the header and headline cards, the three header actions, `<Suspense>` boundaries around `useSearchParams` on `/products/page.tsx` and `/customers/page.tsx`, waiting for `ready` (and `listCategories()` on products) before consuming `new=1` while preserving other params, and updating `useSearchParams` mocks in `products/page.test.tsx` and `customers/page.test.tsx`, satisfies **AC-11**, **AC-12**
5. **Freshness, failure, and layout**: focus and visibility reload with the 60 second throttle and in flight guard, business switch state reset to skeletons, the updated label, latest request wins, non ok response error handling in `dashboard-client.ts`, first load skeletons, `ErrorState` `retryLabel="Retry"`, `Alert variant="warning"` (`role="status"`) for `"Could not refresh"`, the phone stacking order and desktop grid, `<h2>Dashboard</h2>` and `<h3>` heading hierarchy, and money and time formatting after mount, satisfies **AC-14**, **AC-15**, **AC-18**, **AC-19**
6. **Harden and test**: the timezone and daylight saving cases, `22023` retry, `int4`/`bigint` overflow, month clamp, cancellation movement, ledger and stock cross checks, tenant and role matrix, forced timeout, and Playwright flows on desktop and mobile (including the redirect and the empty business), satisfies **AC-1** to **AC-19**

## Consequences

**Positive**:

- One request, one snapshot: the numbers on screen always agree with each other.
- No schema, migration, cache, job, or new dependency; nothing new to operate.
- Sharing the stock SQL and the order summary mapper keeps the dashboard and the list screens from drifting apart.

**Negative / tradeoffs**:

- Past windows move: booked sales use the current status, so cancelling an old order lowers an earlier day's figure. Reports (feature 15) may need a different rule.
- Booked sales and cash collected answer different questions and will often differ; the labels must stay clear.
- Gross profit is overstated wherever a product had no cost when it was sold; the zero cost note only warns.
- Live queue and due totals scan every open order of the business on each load. Fine at MVP scale; a large tenant may need an index or a lower bound later.
- The 5 second limit fails the whole response rather than one section.
- Section links open unfiltered lists until the list pages accept URL filters.
- PostgreSQL's zone names can differ from the browser's ICU names in rare cases; the retry with `Asia/Dhaka` keeps the page up but shows that zone's days.

**Neutral**:

- `/` redirecting is temporary; the marketing site (feature 20) replaces it.
- `stockStatusCondition` and `ORDER_ITEM_COUNT` / `toSummary` move to shared modules alongside the existing `toOrderSummaryDto`; their behavior does not change.

## Follow-up

- [ ] When Expenses (feature 13) ships, add net profit beside or in place of gross profit. Expenses store `date` as a timestamp, so that spec must bucket expenses by business day with the same `AT TIME ZONE` rule.
- [ ] Filtered deep links (`/orders?status=`, `/orders?overdue=1`, `/products?stockStatus=`) belong to Search and filters (feature 16); wire the dashboard links to them then.
- [ ] Measure dashboard latency on a realistic large tenant; add a partial index for open orders with money due if the live scans exceed the 1000 ms warning.
- [ ] A sales trend chart belongs to Reports (feature 15).
- [ ] When Inventory management (feature 11) changes how stock is reserved, keep the dashboard stock section on the same shared stock SQL.
- [ ] Marketing site (feature 20) replaces the `/` redirect.
