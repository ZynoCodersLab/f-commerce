# Review, feat/payments, 2026-11-29

**Reviewed by**: mimo-v2.6-flash:free (author on Gemini 4 Neon)
**Scope**: 72 files, branch vs base `main` (`0b8bb12`)
**Verdict**: Approve with nits

## Summary

This branch completes the payments ledger: an optional `initialPayment` at order creation, later payments and refunds, reasoned voids, derived `paymentStatus`/`refundOwed` on every order shape, a business-wide `GET /api/payments` ledger with range totals, and the matching UI on `/orders/new`, `/orders/[id]`, `/orders`, and the new `/payments` page. The engineering is sound — every balance-changing path takes a `SELECT ... FOR UPDATE` on the order row and recomputes the cached totals from the entries inside the same transaction, and all findings from the three 2026-11-28 review passes (unlocked `TOTAL_BELOW_PAID` pre-check, bigint summary cast, backfill abort, stale ledger totals, closed-order `derivePaymentStatus`) are fixed in commit `91f3b12`. I found no blockers and no majors: the two minors are a contract query schema that is exported but never applied (carried from the previous pass) and an idempotency key that is discarded after a client timeout.

## Minor

### 🟡 `PaymentLedgerQuerySchema` is exported but never applied, so the contract's query rules drift from the ones the API enforces, `packages/contracts/src/payment.ts:145`

**Problem**: The schema (and its derived `PaymentLedgerQuery` type at `packages/contracts/src/payment.ts:167`) is referenced only by its own test (`packages/contracts/src/payment.test.ts:169`). `GET /api/payments` hand-parses every parameter in `backend/src/application/services/payment.service.ts` (`parseLedgerDate:246`, `parseMethods:256`, `parseKind:271`, `parseLimit:280`), and the two rule sets already disagree: the contract's `method` is a bare `z.string()` that accepts any text while the backend enforces the eight-method allow-list at `payment.service.ts:262`, and the contract has no expression of the 366-day range rule or the business-day defaults. This was raised in `docs/reviews/2026-11-28-feat-payments-c.md` and is still unfixed.
**Why it matters**: Spec 0010 lists `PaymentLedgerQuerySchema` as a required contract export, so consumers can reasonably validate ledger queries against it and believe the result matches the API. Its passing test creates the impression the endpoint is contract-validated when no code path uses it, and the duplicated `limit` literal (`1..50` vs `PAYMENT_MAX_PAGE_SIZE`) is a drift waiting to happen.
**Suggested fix**: Either validate the controller's query with `PaymentLedgerQuerySchema`, extending it so it can express the method allow-list, `kind` enum, and range rule, and have the service consume its parsed output; or shrink the export to exactly what the endpoint enforces so there is one owner for these rules.

### 🟡 The idempotency key is discarded after a client timeout, so a landed-but-timed-out entry can be recorded twice, `frontend/src/components/payments/order-payments-section.tsx:282`

**Problem**: The payment/refund dialogs mint one `Idempotency-Key` when they open (`order-payments-section.tsx:185`) and reuse it on retry — but only while the dialog stays open. On `isTimeoutError` the handler closes the dialog (`order-payments-section.tsx:282`), and reopening mints a fresh key. The client's `AbortController` (`frontend/src/lib/auth-client.ts:73`) only abandons the response; Express keeps processing, so a request that actually committed server-side is followed by a new key on the next attempt. The refreshed order limits the damage for payments (Record payment hides once due is consumed), but a repeat refund within the refreshed `paidAmount` still passes `assertCanRecordRefund`, so a double refund is possible.
**Why it matters**: Idempotency is the defense against duplicate money entries, and this drops it exactly when the outcome is unknown — the one moment it matters. The void path is safe (server enforces single void via `PaymentAlreadyVoidedError`); the payment and refund paths are not.
**Suggested fix**: Preserve the key from an unconfirmed (timed-out) attempt and reuse it on the next open of the same dialog mode, clearing it only after a confirmed response or a non-timeout error, so a committed request replays as a 200 instead of inserting again. The current close-on-timeout UX is deliberate and tested, so keep the visible behavior and change only key lifetime; a comment documenting the trade-off (a reused key replays rather than double-records) would help the next reader.

## Nits

- ⚪ `backend/src/presentation/controllers/payment.controller.ts:5`, the payment router imports `sendOrderError` from `order.controller.ts` and re-implements the `queryString` helper at `:12` that `order.controller.ts:183` already has. Loading the payment router executes the order controller's module side effects (service and repository construction), and the shared error mapper now lives in whichever controller happened to grow it first. Move `sendOrderError` (and `queryString`) to a small shared presentation helper so the two routers stay independent.

## Strengths

- Money correctness under concurrency: `recordEntry`, `voidEntry`, the edit transaction, and the status transaction all lock the order row `FOR UPDATE` first, recompute the balance from the entries inside the lock, and rewrite `paid_amount`/`due_amount` in the same transaction; the database backs it with `orders_paid_within_total`, `payments_amount_positive`, void-consistency checks, and a partial unique index on `(business_id, idempotency_key)`. The route suite races two concurrent payments and asserts total paid never exceeds the order total.
- Test rigor that matches the risk: a 1,755-line PostgreSQL-backed route suite covering idempotency ordering and races, live-DB-role demotion (stale OWNER JWT gets 403), AC-9 check order, cursor filter binding and same-day tie-breakers, and tenant isolation; plus 639 backend, 420 frontend, and 154 contract tests, three broad Playwright scenarios, and lint, typecheck, and `format:check` all green.

## Test coverage

`TESTS = configured` and unusually thorough for this codebase. Every suite passes locally: contracts 154, frontend 420, backend 639, with lint, typecheck, and Prettier clean. New branching and security logic is covered where it counts — idempotency lookup-before-body-validation and race handling, the AC-9 `ORDER_LOCKED → TOTAL_BELOW_PAID → ORDER_CHANGED → CUSTOMER_ARCHIVED` order, per-route role gates including the live-role case, `paymentStatus` filter and cursor binding rejecting `NONE`, business-timezone day defaults and the 366-day cap, and the UI's 409 close-vs-keep-open rules with idempotency-key reuse on retry. Two gaps remain: nothing tests the timeout-then-reopen path above (a landed-but-timed-out request must not be double-recorded), and `PaymentLedgerQuerySchema` is only ever tested against itself, never against an actual request.
