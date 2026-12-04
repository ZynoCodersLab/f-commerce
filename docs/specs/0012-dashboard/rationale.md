# 0012. Live seller dashboard: decision record

## Context

The signed in home (`/dashboard`, and `/` without any sign in check) renders `DashboardSurface`, a hardcoded sample with invented revenue, order, and stock figures. Launch is targeted before December 14, 2026, and sellers need a real daily view first: what sold, what was collected, what needs doing, and what is running out.

Forces:

- **Data already exists.** Orders carry totals, discounts, cached `paid_amount` and `due_amount`, delivery deadlines, and status; order lines carry a cost snapshot; payments are an append only ledger with business calendar `payment_date`; products derive stock status from active variants. Expenses (feature 13) do not exist yet, so only gross profit is possible.
- **Day boundaries belong to the business timezone** (spec 0008). A server or UTC day disagrees with the seller's day near midnight.
- **Consistency matters on one screen.** A seller compares numbers side by side; if sales and profit are read at different moments they can contradict each other.
- **Mobile first, slow networks.** Many sellers use phones on mobile data, so round trips cost more than server work.
- **Small team, tight sprint.** Anything that adds infrastructure (cache, jobs, rollups) competes with Password reset and the Marketing site for the same two weeks.
- **Tenant isolation is application enforced** (explicit `businessId` filters, no global plugin), so every new query is a place a leak could happen.

## Options considered

### API shape

**Option A: one aggregate endpoint.** `GET /api/dashboard?range=` returns every section from one read only transaction.

- Pros: one round trip on mobile; one consistent snapshot; one place to enforce tenant filters and the timeout.
- Cons: a slow section delays all of them; one failure fails the whole response.

**Option B: one endpoint per section.** The page loads sales, queue, due, stock, and recent orders in parallel.

- Pros: sections load and fail independently.
- Cons: five requests per load on mobile; sections can disagree because each reads a different moment; five handlers to secure and test.

**Option C: reuse existing endpoints from the browser.** Orders list, payments ledger, and products list, plus a small totals endpoint.

- Pros: least new backend code.
- Cons: the existing lists paginate and filter, they do not aggregate; the browser would have to fetch far too much or the totals endpoint grows into Option A anyway.

### Persistence

**Option 1: compute on read** from existing tables and indexes. Pros: always current, nothing to keep in sync. Cons: every load scans the window and all open orders.

**Option 2: daily rollup table** written on each order and payment write. Pros: constant time reads. Cons: every write path (create, edit, status, payment, refund, void, cancel) must update it correctly, and a status change rewrites history; drift is silent.

**Option 3: materialized view refreshed by a job.** Pros: cheap reads, no write path changes. Cons: numbers lag, a new job to run, and refresh cost grows with all tenants.

### What "sales" means

**Booked sales** (orders placed, excluding cancelled and returned), **cash collected** (ledger net by payment day), or **delivered sales**. Booked sales tracks selling activity on the day it happens; cash tracks money in hand; delivered lags by days for cash on delivery sellers.

## Rationale

**Option A with Option 1.** The phone on mobile data is the main client, so one request beats five. One read only `REPEATABLE READ` transaction gives every section the same moment, which is what a side by side view needs. Per section failure isolation (Option B) would matter if sections had different backends; here they share one database, so when one query fails the others usually do too. Computing on read keeps the numbers current after a just created order and adds nothing to operate; every hot path already has a tenant index. Rollups and views solve a performance problem that has not been measured, and the rollup in particular would add a correctness burden to seven write paths during a launch sprint. A 5 second statement limit bounds the worst case, and the follow up to measure latency on a large tenant keeps the door open.

**Booked sales headline with cash collected beside it**, chosen by the engineer, shows both selling activity and money in hand without forcing one definition. **Gross profit now, labeled before expenses**, gives sellers a useful margin figure today; excluding the delivery fee avoids counting courier pass through as profit, and the zero cost note is honest about the one known source of error (a cost snapshot of 0).

**No cache.** The core promise is "live"; a 30 second cache would hide the order a seller just created, and clearing it on every write touches the same seven write paths as a rollup.

### Calls settled while writing (recommended, engineer may override)

- **Orders placed excludes cancelled and returned orders**, so it covers the same set as booked sales and gross profit, and an average order value derived from them is coherent. Runner up: count every order placed, which reads as raw activity but no longer lines up with the money cards.
- **Previous "This month" window is the same day numbers of last month, clamped to its last day.** Comparing month to date with month to date is fair; comparing with the whole previous month would always look like a drop early in the month. Runner up: the previous 30 days, which ignores calendar months sellers think in.
- **Percent change divides by the absolute previous value**, so a move from a loss to a smaller loss reads as an improvement. Positive moves from `0` read `"New"`, negative moves from `0` read `"Down from 0"`, and tiny non zero changes that round to `0%` read `"Under 1% up"` or `"Under 1% down"` so a real change never masquerades as `"No change"`. Runner up: show no comparison when `previous` is zero or negative.
- **Day bounds computed by PostgreSQL `AT TIME ZONE` on bound parameters**, so daylight saving days have their true length and the `created_at` index still serves the range. Runner up: bucket by `(created_at AT TIME ZONE tz)::date`, which is simpler to read but cannot use the index.
- **Zone fallback retry on PostgreSQL code `22023`.** Node's ICU and PostgreSQL's zone database can disagree on a rare name; `DashboardService` lets the aborted transaction roll back, recomputes `today` and `windows` in `Asia/Dhaka`, runs a fresh read only transaction, echoes `Asia/Dhaka`, and logs the mismatch. Runner up: fail with 500, which turns a naming quirk into an outage.
- **Shared SQL and mappers (`stockStatusCondition`, `toSummary`, and `toOrderSummaryDto`)**, so the dashboard counts and recent orders can never disagree with the list screens. Runner up: a dashboard specific query, faster to write but bound to drift.
- **Heading hierarchy keeps `AppShell`'s greeting as the single `<h1>`.** Inside `<main>`, the dashboard header renders `<h2>Dashboard</h2>` and sections render `<h3>`, preserving WCAG hierarchy and existing shell greeting tests. Runner up: replace `AppShell`'s `<h1>`, which breaks existing greeting heading checks.
- **Quick actions deep link with `?new=1`** to the existing create sheets on the products and customers pages, instead of rebuilding those forms on the dashboard. Runner up: open the sheets on the dashboard, which duplicates form state and validation.
- **Section links open unfiltered lists for now.** The list pages do not read URL filters yet, and persistent filter state is feature 16's job. Runner up: add URL filters to orders and products now, which grows this slice.
- **No new rate limiter.** The route is authenticated, every load is bounded by the 5 second limit, and the client throttles focus reloads. Runner up: a per user limiter on the shared Redis store.
- **Same middleware as `GET /api/orders`, no onboarding gate on the API.** Other resource routes do not gate on onboarding, and sign in already lands an unfinished owner on `/onboarding`. Runner up: add the onboarding check, which would make the dashboard the only resource route that has it.
