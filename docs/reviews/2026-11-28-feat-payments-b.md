# Review, feat/payments, 2026-11-28

**Reviewed by**: Claude Sonnet 4.6 (author on Gemini 4 Neon)
**Scope**: 70 files, feat/payments vs main
**Verdict**: Changes requested

## Summary

This change adds a full order payment ledger across PostgreSQL, Express, shared contracts, and Next.js: initial payments at order creation, later payments, owner only refunds and voids, derived payment status on order lists, live database role exposure, and a filtered `/payments` ledger with range totals. Overall the architecture is clean, tenant scoped, and backed by database check constraints, row locks, idempotency keys, and strong integration and browser tests. There is one major overflow risk in the ledger summary query that can trigger 500 errors on high volume ranges, plus a few minor edge cases in edit locking order, cleared date inputs, and test coverage.

## Major

### 🟠 Range summary cast overflows 32 bit integer, `backend/src/infrastructure/database/drizzle/repositories/payment.repository.ts:514`

**Problem**: In `listLedger`, both `collected` and `refunded` cast `coalesce(sum(...), 0)` to `::int` (PostgreSQL 32 bit signed `integer`, max `2,147,483,647`).
**Why it matters**: An individual order can reach `2,000,000,000` and a single payment can reach `100,000,000`, while `GET /api/payments` sums across every entry in a business over up to 366 days. As soon as collected or refunded volume in a filtered range passes `2,147,483,647` (just two maximum total orders or 22 maximum payments), PostgreSQL raises `integer out of range` and `/payments` fails with HTTP 500.
**Suggested fix**: Drop the `::int` cast (or cast to `::bigint`) to match `DrizzleCustomerRepository.aggregateSpend`, and rely on `Number(...)` to map the 64 bit sum into a safe JavaScript integer. Add a test covering range sums above `2,147,483,647`.

## Minor

### 🟡 Edit runs customer and no op checks before locking the row, `backend/src/application/services/order.service.ts:303`

**Problem**: `OrderService.update` reads the order unlocked via `findDetailById`, checks `ORDER_LOCKED`, `TOTAL_BELOW_PAID`, `ORDER_CHANGED`, and `CUSTOMER_ARCHIVED` (via `requireCustomer` on line 353), and only locks the order row with `FOR UPDATE` later inside `repository.update`. It also skips `repository.update` altogether when `changedFields.length === 0` (lines 391 to 394).
**Why it matters**: Your money invariant (`paidAmount <= total`) still holds under concurrency because `repository.update` rechecks `assertTotalCoversPaid` under the lock. However, if a concurrent payment commits between `findDetailById` and `requireCustomer` while a `PATCH` changes `customerId` to an archived customer and drops `total` below the new `paidAmount`, `requireCustomer` throws `409 CUSTOMER_ARCHIVED` instead of `409 TOTAL_BELOW_PAID`, breaking the spec AC-9 check order. A concurrent status move or version bump right after line 303 also goes unnoticed on a no op edit.
**Suggested fix**: Check `requireCustomer` after locking or inside the `update` transaction (after `TOTAL_BELOW_PAID` and `ORDER_CHANGED`), and acquire the lock on no op edits too before returning the fresh detail.

### 🟡 Clearing a date filter leaves `/payments` stuck loading, `frontend/src/app/payments/page.tsx:93`

**Problem**: The `onChange` handlers on the `From date` and `To date` inputs (lines 348 and 363) call `setIsLoading(true)` right away. When you clear either date input, `effectiveFrom === ''` or `effectiveTo === ''`, so the `useEffect` at line 93 returns early without fetching and never sets `isLoading` back to `false`.
**Why it matters**: Clearing a date input in the browser leaves the page showing infinite loading skeletons with no error or prompt telling you what happened.
**Suggested fix**: In the `useEffect` (or in the date `onChange` handlers), clear `isLoading` when either date is empty and show a clear message asking for both dates, or avoid calling `setIsLoading(true)` until the range is complete and valid.

### 🟡 Ledger cursor tie breaker branches are untested, `backend/src/infrastructure/database/drizzle/repositories/payment.repository.ts:482`

**Problem**: In `listLedger`, pagination adds a three way `OR` cursor condition for `(paymentDate, createdAt, id)`. The route test in `payment.controller.route.test.ts` (lines 1271 to 1341) seeds three entries on three separate dates (`2026-03-10`, `2026-03-11`, `2026-03-12`), so only the `paymentDate < cursorPaymentDate` branch ever runs.
**Why it matters**: The tie breaker branches (`paymentDate = cursorPaymentDate` with `createdAt < cursorCreatedAt`, and same timestamp with `id < cursorId`) are never exercised against PostgreSQL, so any cursor ordering or timestamp comparison bug on same day payments would slip past the suite.
**Suggested fix**: Add a route test in `payment.controller.route.test.ts` that pages across multiple entries sharing the same `paymentDate` (and ideally identical `createdAt` timestamps) to verify no rows are skipped or duplicated.

### 🟡 Client future date JS checks are not exercised by unit tests, `frontend/src/components/orders/order-form.tsx:314`

**Problem**: `OrderForm` validates `initialPayment.paymentDate` against real calendar dates and `today` on submit (lines 314 to 319), and `OrderPaymentsSection` has a fallback future date check on submit (lines 231 to 235). Neither path is exercised in `new/page.test.tsx` or `order-payments-section.test.tsx` (which only asserts native HTML5 `validity.rangeOverflow` blocks submission without checking the fallback error path).
**Why it matters**: If a browser or input interaction bypasses the HTML5 `max` attribute, the JS error path in `OrderPaymentsSection` and `OrderForm` has no automated regression check.
**Suggested fix**: Add a unit test in `new/page.test.tsx` submitting a future `initialPayment.paymentDate` to verify `initialPayment.paymentDate` highlights and blocks the POST, and test the JS date check in `order-payments-section.test.tsx` (for example by setting `noValidate` or calling submit with a date past `businessToday`).

## Nits

- ⚪ `backend/src/domain/order-payments.ts:68`, `voidedAt !== undefined` (also at line 110) works with current domain entities, though `voidedAt != null` also protects against plain objects carrying `null`.
- ⚪ `backend/src/presentation/controllers/order.controller.ts:15`, importing `PaymentKind` from `domain/entities/financial.entity.ts` into the controller is avoidable if `PaymentService` exposes dedicated payment and refund idempotency helpers or uses the contracts type.
- ⚪ `frontend/src/app/orders/[id]/page.tsx:368`, `onActionError` leaves any earlier `notice` alert visible, so a previous success banner and a new error banner can stack on top of each other after a failed action.
- ⚪ `backend/src/infrastructure/database/drizzle/repositories/payment.repository.ts:482`, mixing `eq()` with raw `sql` for `<` differs from the `lt()` style used in `order.repository.ts`.

## Strengths

- Clean, well structured three step migration (`0009` to `0011`) with timezone safe legacy date conversion, `pg_timezone_names` fallback to `Asia/Dhaka`, and database `CHECK` constraints backing `orders_paid_within_total`, `orders_due_non_negative`, `payments_amount_positive`, `payments_kind_valid`, and `payments_void_fields_consistent`.
- Solid concurrency and idempotency design on payment writes: `FOR UPDATE` row locking before balance checks, unique partial index recovery on `Idempotency-Key` races, cross order and cross kind `409 IDEMPOTENCY_KEY_CONFLICT`, and audit inserts inside the same transaction.
- Thorough integration, unit, contract, and Playwright coverage across the core payment lifecycle, role gating, live `role` refresh, currency filtering, and two tab conflict flows.

## Test coverage

Contract tests (`payment.test.ts`, `order.test.ts`, `business.test.ts`), domain unit tests (`order-payments.test.ts`, `payment-cursor.test.ts`, `order-cursor.test.ts`), application tests (`payment.service.test.ts`), PostgreSQL integration tests (`payment.controller.route.test.ts`, including migrations and failing audit trigger rollbacks), frontend component and page tests, and Playwright E2E flows (`payments.spec.ts`) cover nearly every acceptance criterion thoroughly. The two uncovered spots noted above are same day cursor pagination tie breakers and range sums exceeding 32 bit `integer` max on `GET /api/payments`, plus client future date submission tests on `/orders/new` and the payment dialog.
