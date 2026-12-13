# Scope: F-Commerce Order Manager

A mobile-first SaaS for small businesses selling products through Facebook, WhatsApp, Instagram and similar channels. Sellers create, confirm, ship and track orders while managing inventory, customers and profit.

**Build approach:** Tracer Bullet (vertical slices every feature built end to end through DB, API and UI).

**Workflow:** GA (verify, test, model review, document after develop).

_These are recommendations to keep your build orderly, not requirements. Skip anything that does not fit: if you already know how to build a feature, use `/develop` and skip `/architect`. You decide when a feature is `done`._

## At a glance

| #   | Feature                           | Phase            | Status      |
| --- | --------------------------------- | ---------------- | ----------- |
| 1   | Stack & architecture              | Foundation       | done        |
| 2   | Data model                        | Foundation       | done        |
| 3   | Coding standards & tooling        | Foundation       | done        |
| 4   | Design system & UI foundation     | Foundation       | done        |
| 5   | Authentication & tenant isolation | Slice 1          | done        |
| 6   | Business profile & onboarding     | Slice 1          | done        |
| 7   | Customers                         | Slice 1          | done        |
| 8   | Products & categories             | Slice 2          | done        |
| 9   | Orders (CRUD + status workflow)   | Slice 2          | done        |
| 10  | Payments                          | Slice 2          | done        |
| 11  | Inventory management              | Slice 4          | planned     |
| 12  | Delivery & shipping               | Slice 4          | planned     |
| 13  | Expenses & profit calculation     | Slice 4          | planned     |
| 14  | Dashboard                         | Slice 3 (Launch) | done        |
| 15  | Reports                           | Slice 5          | planned     |
| 16  | Search & filters                  | Slice 5          | planned     |
| 17  | Notifications                     | Slice 5          | planned     |
| 18  | Invoice generation                | Slice 4          | planned     |
| 19  | OAuth provider login              | Slice 5          | planned     |
| 20  | Marketing site                    | Slice 3 (Launch) | in-progress |
| 21  | Product variant archiving         | Slice 2          | done        |
| 22  | Business timezone                 | Slice 1          | done        |
| 23  | Team & staff invites              | Slice 1          | done        |
| 24  | Password reset                    | Slice 3 (Launch) | done        |
| 25  | Owner name on registration        | Slice 3 (Launch) | done        |
| 26  | Change password from settings     | Slice 5          | planned     |

## Foundations

### 1. Stack & architecture · done

Decide the full stack (frontend, backend, database) and scaffold a runnable project.
**Done when:** the chosen stack is captured in the spec, the repo boots locally, and the workspace smoke tests pass.

- [x] Design it (spec): `/architect stack & architecture`
      Spec [0001](../specs/0001-stack-and-architecture.md)
- [x] Build it: `/develop scaffold`
  - [x] Workspace monorepo and shared contracts scaffolded (AC scaffold acceptance)
  - [x] Frontend and backend runnable with health smoke test (AC frontend and backend startup)
  - [x] Local services, environment examples, lint, tests, builds, and CI added (AC local services and tooling)
- [x] Verify it: `/check verify scaffold`
- [x] Test it: `/test scaffold`
- [x] Review it (fresh model): `/check review scaffold`
- [x] Document it: `/document scaffold`
      Spec 0001 · code in `frontend/`, `backend/`, and `packages/contracts/`

### 2. Data model · done

Core entities: users, businesses, customers, products, categories, orders, order items, payments, expenses, inventory transactions.
**Done when:** schema supports full order lifecycle with tenant isolation and historical snapshots.

- [x] Design it (spec): `/architect data model`
- [x] Build it: `/develop data model`
      Spec 0002 · code in `backend/src/domain/entities` and `backend/src/infrastructure/database/drizzle/schema.ts`
- [x] Verify it: `/check verify data model`
- [x] Test it: `/test data model`
- [x] Review it (fresh model): `/check review data model`
- [x] Document it: `/document data model`

### 3. Coding standards & tooling · done

Lint, format, type checking, and project guardrails from the real scaffolded monorepo.
**Done when:** workspace conventions and automation reflect the project accurately, and the enforcement checks run clean on the main branch.

- [x] Setup tooling: `/develop tooling`
- [x] Finish workspace checks and review follow-ups: `/check verify tooling`
      Root `AGENTS.md`, workspace scripts, and repo-level tooling are in place. Startup environment validation is implemented in `backend/src/infrastructure/config.ts`; the workspace aware CI path filters remain open.

### 4. Design system & UI foundation · done

Typography, colors, spacing, and base components for mobile-first SaaS UI.
**Done when:** `design.md` defines the language; base components are accessible and keyboard friendly.

- [x] Design it (spec): `/architect design system & UI foundation`
      Spec [0001](../specs/frontend/0001-design-system-ui-foundation.md)
- [x] Build it: `/develop design system & UI foundation` - [x] Tailwind tokens, fonts, themes, and `design.md` (AC-1) - [x] Responsive seller shell and theme boundary (AC-2) - [x] Accessible primitives and shared async states (AC-3, AC-4) - [x] Replace scaffold page and add primitive tests (AC-5)
      Code in `frontend/`
- [x] Verify it: `/check verify design system & UI foundation`
- [x] Test it: `/test design system & UI foundation`
- [x] Review it (fresh model): `/check review design system & UI foundation`
- [x] Document it: `/document design system & UI foundation`

## Slice 1: Core Order Management

### 5. Authentication & tenant isolation · done

User auth, JWT tokens, role management (owner/staff), strict multi-tenant data rules.
**Done when:** users can register/login; each query enforces businessId isolation; unauthorized access is impossible.

- [x] Design it (spec): `/architect authentication & tenant isolation`
      Spec [0003](../specs/0003-authentication-tenant-isolation/index.md)
- [x] Build it: `/develop authentication & tenant isolation`
      Code in `backend/src/`
  - [x] Auth & Tenant Infrastructure (AC-4)
  - [x] Core Authentication Flow & Data Models (AC-1, AC-2, AC-3)
  - [x] OAuth & Role-based Access (AC-1, AC-5, AC-6)
- [x] Verify it: `/check verify authentication & tenant isolation`
- [x] Test it: `/test authentication & tenant isolation`
- [x] Review it (fresh model): `/check review authentication & tenant isolation`
      Review [2026-09-20-feat-auth-tenant-isolation](../reviews/2026-09-20-feat-auth-tenant-isolation.md)
- [x] Document it: `/document authentication & tenant isolation`

### 6. Business profile & onboarding · done

Registration flow creates business account, collects business info (name, logo, currency, address).
**Done when:** new user can complete onboarding and see their business data isolated from others.

- [x] Design it (spec): `/architect business onboarding`
      Spec [0004](../specs/0004-business-profile-onboarding.md) - [x] Data model migration (Business entity fields + Drizzle schema) - [x] BusinessService and repository - [x] Business controller (GET/PUT /api/business/me, POST /api/business/logo, PUT /api/business/onboarding, draft endpoints) - [x] Onboarding gate middleware - [x] Frontend onboarding wizard (/onboarding route, 4-step flow) - [x] Settings business profile section (/settings route)
- [x] Verify it — runtime verified: backend + frontend dev servers started; all API endpoints exercised via curl and through frontend proxy (:3000); full e2e flow (register → 403 gate → draft save → complete onboarding → 200 access); draft cleared from DB after completion; STAFF single-membership permissions verified (OWNER write 200, STAFF write 403, STAFF read 200); magic-byte validation confirmed (spoofed .png text file rejected with 400); DraftSaveSchema field whitelist verified (isAdmin/$where rejected); Zod validation confirmed (400 on invalid currency/missing address); tenant isolation gate confirmed (403 for incomplete, 200 for complete); auth middleware 403 responses include `message` field (review's Major fixed). ⚠️ STAFF multi-membership gate bug confirmed at runtime: STAFF user with incomplete business at memberships[0] gets 403 "Onboarding required" when accessing a completed business via x-business-id — AC-5 PARTIAL.
- [x] Test it: `/test business onboarding` — 88 backend tests (10 files) + 46 frontend unit tests (7 files) passing; auth controller integration tests time out due to pre-existing MongoDB connectivity issue (not related to feature changes) — traced to spec 0004 AC-1/3/4/5
- [x] Review it (fresh model): `/check review business onboarding`
      Findings [2026-09-24-feat-business-backend](https://github.com/review) — 3 blockers, 3 major, 6 minor, 6 nits. Verified by claude-sonnet-4-6. All 3 blockers addressed in commit 9196280: (1) onboarding gate now runs inside `runWithContext` with proper error handling, (2) `DraftSaveSchema` Zod validation added for field whitelist, (3) `onboarding.middleware.ts` deleted.

### 7. Customers · done

Customer CRUD, search/filter, order history and spending view, clickable phone on mobile.
**Done when:** user can create/edit/search customers and see customer profile with order history.

- [x] Design it (spec): `/architect customers`
      Spec [0005](../specs/0005-customers/index.md)
- [x] Build it: `/develop customers`
  - [x] Data and transaction foundation, indexes, backfill, and legacy order handling (AC-4, AC-5, AC-7, AC-8, AC-10, AC-12)
  - [x] Customer domain and API for create, edit, archive, restore, validation, and concurrency (AC-1, AC-2, AC-3, AC-4, AC-8, AC-9, AC-10)
  - [x] Search, profile totals, order history, cursors, and tenant access (AC-5, AC-6, AC-7, AC-11, AC-12)
  - [x] Customer screens for search, create, edit, profile, archive, restore, and timeout recovery (AC-1, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-12)
        Code in `backend/src/application/services/customer.service.ts`, `backend/src/presentation/controllers/customer.controller.ts`, `frontend/src/app/customers/`
- [x] Verify it: `/check verify customers` — all acceptance criteria verified at runtime: backend + frontend dev servers started; all API endpoints tested; typecheck clean; 245 backend tests pass; 55 frontend tests pass; 18 e2e tests pass; profile, search, duplicate block, archive, restore, and timeout recovery driven in the browser. Atlas index creation and the `version` backfill still owe a real target database.
- [x] Test it: `/test customers`
- [x] Review it (fresh model): `/check review customers` — See [2026-10-16-feat-customers.md](../reviews/2026-10-16-feat-customers.md)
- [x] Document it: `/document customers` — See [2026-10-16-feat-customers.md](../PRs/2026-10-16-feat-customers.md)

### 22. Business timezone · done

Every business stores one IANA timezone and the console uses it for delivery deadline checks, timestamps, and future server day boundaries. Onboarding asks for the zone, settings can change it with a confirmation, and existing businesses start on `Asia/Dhaka`.

**Done when:** every console date and the Overdue badge follow the stored business timezone, two viewers in different browser zones see the same result for the same deadline, onboarding sets the zone, and settings can change it with a clear warning.

- [x] Design it (spec): `/architect business timezone`
      Spec [0008](../specs/0008-business-timezone/index.md)
- [x] Build it: `/develop business timezone`
  - [x] Data, contracts, and profile API: the column, entity, draft type, schema, migration, repository, and read and write endpoints (AC-1, AC-2, AC-3, AC-4)
  - [x] Shared provider, cache, auth change signal, shell badge, header date, and currency call replacement (AC-7, AC-11)
  - [x] Onboarding and settings fields, grouped select, prefill, draft, confirmation dialog, and provider update (AC-5, AC-6, AC-12)
  - [x] Timestamp formatters, deadline warning, Overdue badge, backend day helper, and tests (AC-8, AC-9, AC-10)
  - [x] Harden and verify: two zone, daylight saving, invalid, cache, accessibility, and regression cases (AC-1 to AC-12)
- [x] Verify it: `/check verify business timezone` — all 12 acceptance criteria met; API, onboarding, settings, two zone, midnight, corrupt data, cache, and backend down checks pass; tests, lint, typecheck, format, and build clean. See [verify.md](../specs/0008-business-timezone/verify.md). Re-verified 2026-10-31 after the logo fix: the live column, a wizard completed without a logo, every business read path answering `null`, and the full browser suite pass.
- [x] Test it: `/test business timezone` — 387 backend (1 skipped), 277 frontend and 112 contract tests pass; added shell day and mobile menu, customer detail timestamps, auth subscription, business day warning, draft race guard, validated settings write, dialog focus trap, token refetch, storage failure, daylight saving, next render after midnight, in flight business switch, the AC-5 and AC-6 field, baseline, corrupt value, and unchanged save coverage, a draft save that answers 409 once onboarding is complete, the post sign in destination that sends a finished owner to the dashboard, a corrupt response schema that still reads, the onboarding read that returns the stored and draft zone, browser prefill and draft resume, a corrupt stored zone falling back to Asia/Dhaka, and two browser zones agreeing on one business timestamp and badge; lint, typecheck and format clean. E2E specs pass on desktop and mobile: 42 passed, including a business on `Pacific/Kiritimati` proving the badge and timestamps use the business zone, and a sign in that never shows the wizard to a completed owner.
- [x] Review it (fresh model): `/check review business timezone` — See [2026-10-29-feat-business-timezone.md](../reviews/2026-10-29-feat-business-timezone.md), approve with nits on GLM-5.3-Flash, all suites rerun; every open finding from the four earlier passes is fixed and pinned by a named test. Earlier passes: [2026-10-26](../reviews/2026-10-26-feat-business-timezone.md), [2026-10-27](../reviews/2026-10-27-feat-business-timezone.md), [2026-10-28](../reviews/2026-10-28-feat-business-timezone.md), [2026-10-28 2](../reviews/2026-10-28-feat-business-timezone-2.md), [2026-10-28 3](../reviews/2026-10-28-feat-business-timezone-3.md); the stale draft guard and the validated settings write all hold. Whole branch pass: [2026-10-31](../reviews/2026-10-31-feat-business-timezone-review.md), approve with nits on GLM-5.3-Flash, 1 minor and 8 nits, no blockers; the three minors from [2026-10-30](../reviews/2026-10-30-feat-business-timezone-whole-branch.md) are fixed and pinned by tests. The one 2026-10-31 minor is fixed too: a logo cleared at onboarding reads as `null` from the repository up, pinned by integration and contract tests. Second pass the same day: [2026-10-31 review 2](../reviews/2026-10-31-feat-business-timezone-review-2.md), approve with nits on GLM-5.3-Flash, 1 minor and 8 nits, no blockers; the logo fix holds on every read path, and the one minor is stale test fixtures that still use the empty string. That minor is fixed too: the onboarding and route test fixtures now use the shapes the API and entity produce. Third pass the same day, after `/check verify` and a full suite run: [2026-10-31 review 3](../reviews/2026-10-31-feat-business-timezone-review-3.md), approve with nits on GLM-5.3-Flash, 0 minors and 9 nits, no blockers; all four earlier findings are re-verified as holding and the open items are cleanup (dead statements, one duplicated pattern, one comment naming an error code that does not exist). All nine nits from that third pass are now cleared: dead statements and the duplicate export removed, the fallback operator aligned, the comment quoting the real error payload, the draft typed from the contracts, the suppression explained, the backend zone check reusing the contracts helper, the zone to country map pinned by a test, and the customer profile using the shared money format with its browser test updated. Fourth pass the same day, after the nit sweep: [2026-10-31 review 4](../reviews/2026-10-31-feat-business-timezone-review-4.md), approve on GLM-5.3-Flash with 1 nit, no blockers, majors or minors; all nine nits verified genuinely closed in code and tests, every earlier fix re-verified as holding, and the one suspected regression (the backend zone check now accepting padded zone strings) refuted because the previous local copy also trimmed. The one nit, a stale frontend test count in the spec verify notes, is fixed.
- [x] Document it: `/document business timezone` — See [2026-10-29-feat-business-timezone.md](../PRs/2026-10-29-feat-business-timezone.md). Merged in [PR #22](https://github.com/ZynoCodex/f-commerce/pull/22), whose body is the current description of the shipped change.

### 23. Team & staff invites · done

Finish the staff invite that spec 0003 AC-5 requires. `POST /api/auth/invite` already creates an `INVITED` business member, but nothing delivers the invite, nothing accepts it, `INVITED` never becomes `ACTIVE`, and there is no team screen. Owners manage staff from settings: invite by email, see pending and active members, and change or remove a member's role. Staff keep the permissions the other slices already grant them.

**Done when:** an owner invites a staff member by email, the invitee accepts through a link and sets a password, the membership becomes `ACTIVE`, the invited person can sign in with the permissions of their role, and the owner can view, change, and remove members from a team screen. An invited membership that is never accepted grants no access.

- [x] Design it (spec): `/architect team & staff invites`
      Spec [0009](../specs/0009-team-staff-invites/index.md)
- [x] Build it: `/develop team & staff invites` (branch `feat/team-staff-invites`, [spec](../specs/0009-team-staff-invites/index.md), [verify](../specs/0009-team-staff-invites/verify.md))
  - [x] Data, contracts, and migration: invitations, membership status, case insensitive email, and legacy cleanup (AC-1, AC-5 to AC-8, AC-10, AC-14, AC-16, AC-18, AC-22)
  - [x] Thin invite path: team repository and service, active membership check, queue, worker, Resend, and public accept API (AC-1 to AC-4, AC-6 to AC-11, AC-14, AC-15, AC-17, AC-19, AC-20, AC-23, AC-24)
  - [x] Team and invite screens: member list, pending invites, invite dialog, copy link, poll, and accept states (AC-1, AC-5 to AC-9, AC-21)
  - [x] Manage and harden: resend, cancel, role change, removal, token protections, audit, and access denial handling (AC-2, AC-4, AC-12 to AC-16, AC-18 to AC-20, AC-22, AC-24)
  - [x] Deploy and test: root dev, worker start, CI with Redis and worker, deployment notes, and the full test matrix (AC-1 to AC-24)
- [x] Verify it: `/check verify team & staff invites` — all 24 acceptance criteria met against the running app on 2026-11-12, including real Resend delivery, the retry schedule, queue outage, no provider, production startup refusal, fresh database migration, and the last owner race. The only platform limit: Windows cannot deliver an external POSIX SIGTERM, so the worker shutdown handler was exercised by emitting the SIGTERM event in the worker process, which drained, closed Redis and the database, and exited 0.
- [x] Test it: `/test team & staff invites` — backend 506 passed, 1 skipped; frontend 315 passed; contracts 119 passed. Added the write and preview rate limit cases (AC-24), the full owner only route matrix and self removal (AC-2, AC-15), the last owner demotion and removal race (AC-14, AC-15), and AC traceability headers on the team test files.
- [x] Review it (fresh model): `/check review team & staff invites` — See [2026-11-03-feat-team-staff-invites.md](../reviews/2026-11-03-feat-team-staff-invites.md), changes requested on GLM-5.3-Flash-Free; no blockers, 1 major (the accept transaction ignores the locked invitation state), 7 minors, 8 nits. Fresh pass after all findings were fixed: [2026-11-04-feat-team-staff-invites.md](../reviews/2026-11-04-feat-team-staff-invites.md), approve on grok-4.7, no blockers, majors, minors, or verified nits. Follow-up passes on GLM-5.3-Flash-Free: [b](../reviews/2026-11-04-feat-team-staff-invites-b.md) blocked on the invite Referrer-Policy and a signed in password reset hole; [c](../reviews/2026-11-04-feat-team-staff-invites-c.md) changes requested on an AC-9 passwordless regression introduced by the reset fix; [d](../reviews/2026-11-04-feat-team-staff-invites-d.md) approve with nits, no blockers or majors, 3 minors and 5 nits, every earlier finding verified fixed and pinned by a test. Latest whole branch pass on Crouton Alpha: [2026-11-08 c](../reviews/2026-11-08-feat-team-staff-invites-c.md), approve with nits, no blockers or majors, 5 minors and 4 nits. New whole branch pass on Crouton Alpha at [2026-11-08 d](../reviews/2026-11-08-feat-team-staff-invites-d.md), approve with nits, no blockers or majors, 5 minors and 4 nits. Latest pass: [2026-11-10 b](../reviews/2026-11-10-feat-team-staff-invites-b.md), approve with nits on GLM 5.3 Flash Free, no blockers or majors, 1 minor and 5 nits; the three minors from the earlier 2026-11-10 pass are fixed at HEAD. Latest pass: [2026-11-11](../reviews/2026-11-11-feat-team-staff-invites.md), approve with nits on MiniMax-M2.7, no blockers or majors, 2 minors and 3 nits. Whole branch pass including uncommitted work: [2026-11-11 b](../reviews/2026-11-11-feat-team-staff-invites-b.md), approve with nits on GLM-5.3-Flash-Free, no blockers or majors, 4 minors and 4 nits. Latest pass: [2026-11-12 b](../reviews/2026-11-12-feat-team-staff-invites-b.md), approve on MiniMax-M2.7, no blockers or majors. Whole branch pass after the email helper and rate limit outage fixes: [2026-11-15](../reviews/2026-11-15-feat-team-staff-invites.md), approve with nits on MiniMax-M2.7 against the `deepseek-v4-1-flash` author, no blockers or majors, 3 nits.
- [x] Document it: `/document team & staff invites` — See [PR #24](https://github.com/ZynoCodersLab/f-commerce/pull/24), whose body is the current description of the change.

## Slice 2: Product & Order Workflow

### 8. Products & categories · done

Product CRUD with images, SKU, stock tracking, categories, low-stock thresholds, archive.
**Done when:** user can add products with variants, see stock status (in stock/low/out), and archive them.

- [x] Design it (spec): `/architect products`
      Spec [0006](../specs/0006-products-categories-variants/index.md)
- [x] Build it: `/develop products`
  - [x] Data, contracts and category foundation with indexes and backfill (AC-1, AC-3, AC-4, AC-8, AC-12, AC-14)
  - [x] Product create, list and search with derived stock, filters and cursor paging (AC-1, AC-2, AC-3, AC-4, AC-6, AC-7, AC-8, AC-13)
  - [x] Images, edits, archive, restore and hard delete with version and audit transactions (AC-5, AC-9, AC-10, AC-11, AC-14)
  - [x] Tenant guards, timeout handling and catalog screens for list, detail and variants (AC-6, AC-9, AC-10, AC-11, AC-12, AC-13, AC-15, AC-16)
- [x] Verify it: `/check verify products` — See [verify.md](../specs/0006-products-categories-variants/verify.md).
- [x] Test it: `/test products` — 290 backend, 87 frontend and 32 contract tests pass; typecheck, lint and format checks clean.
- [x] Review it (fresh model): `/check review products` — See [2026-10-21-feat-products.md](../reviews/2026-10-21-feat-products.md), approve with nits.
- [x] Document it: `/document products` — See [2026-10-21-feat-products.md](../PRs/2026-10-21-feat-products.md).

### 9. Orders (CRUD + status workflow) · done

Order creation from customer/product selection, status states, order history, source tracking, formula calculations.
**Done when:** user can create order in ~60 seconds, see status timeline, and order persists correctly.

- [x] Design it (spec): `/architect orders`
      Spec [0007](../specs/0007-orders/index.md)
- [x] Build it: `/develop orders`
  - [x] Data, contracts and migration: snapshots, version, line identity, history, counters, indexes and backfills (AC-2, AC-3, AC-11, AC-17)
  - [x] Create path and first screens: transactional create with counter, merging, totals and audit, plus `/orders`, `/orders/new` and a minimal detail page (AC-1, AC-2, AC-4, AC-11, AC-17)
  - [x] Detail, timeline, search and paging: stored snapshots, history, status filters, digit phone search, cursor binding and Load more (AC-7, AC-8, AC-14, AC-16, AC-18)
  - [x] Edits, concurrency and workflow: `lineId` replacement, version guards, transition table, history rows and in place edit (AC-3, AC-9, AC-10, AC-13, AC-16, AC-18)
  - [x] Duplicate guard and hardening: idempotency replay, 24 hour warning, tenant and archived cases, rollback, accessibility and empty states (AC-5, AC-6, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17)
  - [x] Promised delivery date: nullable `delivery_deadline` date column in string mode, `deliveryDeadline` on the create, update, list, and detail contracts, the form field with a clear control, the date only formatter and `localToday()` helper, the derived `Overdue` badge, and the edit lock and audit (AC-1, AC-7, AC-8, AC-9, AC-11, AC-14, AC-15, AC-16, AC-17, AC-19)
        Code in `packages/contracts/src/order.ts`, `backend/src/application/services/order.service.ts`, `backend/src/presentation/controllers/order.controller.ts`, `frontend/src/app/orders/`, `frontend/src/components/orders/order-deadline.tsx`
- [x] Verify it: `/check verify orders` — all 19 acceptance criteria verified at runtime; backend, frontend and contract suites pass; lint, typecheck, format and build clean. See [verify.md](../specs/0007-orders/verify.md).
- [x] Test it: `/test orders` — 362 backend, 166 frontend and 93 contract tests pass; 6 orders E2E runs pass on desktop and mobile; typecheck, lint and format checks clean.
- [x] Review it (fresh model): `/check review orders` — See [2026-10-24-feat-orders.md](../reviews/2026-10-24-feat-orders.md)
- [x] Document it: `/document orders` — See [2026-10-25-feat-orders.md](../PRs/2026-10-25-feat-orders.md)

### 10. Payments · done

Payment methods (cash, cash on delivery, bKash, Nagad, bank transfer, debit or credit card, PayPal, and other; bKash and Nagad are Bangladesh only), partial and full payments, due tracking, payment records. Order creation also captures the first payment and its method, so the money taken at the sale is recorded against the order it pays for.
**Done when:** user can capture a first payment and its method while creating an order, add later payments against the same order, and see the correct paid and due amounts.

- [x] Design it (spec): `/architect payments`
      Spec [0010](../specs/0010-payments/index.md)
- [x] Build it: `/develop payments` (branch `feat/payments`, [spec](../specs/0010-payments/index.md), [verify](../specs/0010-payments/verify.md))
  - [x] Thin payment thread: contracts, three step migration, domain balance, record payment API, and order detail Payments section (AC-3, AC-4, AC-7, AC-11, AC-12, AC-13, AC-14, AC-15, AC-22)
  - [x] First payment at order create: initial payment contract, validation before duplicate check, and Payment received form section (AC-1, AC-2, AC-18)
  - [x] Refunds, voids, live role, and closing: live role on business profile, owner only refund and void endpoints and dialogs, locked edit and status transactions (AC-5, AC-6, AC-8, AC-9, AC-16, AC-19)
  - [x] Order list payment filter and business wide ledger: derived payment status SQL filter, `/orders` badge and filter, `GET /api/payments`, `/payments` screen, and nav link (AC-10, AC-17, AC-20, AC-21)
  - [x] Harden and test: concurrency, idempotency, role and tenant matrix, migration backfill, accessibility, and full test matrix (AC-1 to AC-22)
        Code in `packages/contracts/src/payment.ts`, `backend/src/domain/order-payments.ts`, `backend/src/application/services/payment.service.ts`, `backend/src/presentation/controllers/payment.controller.ts`, `frontend/src/components/payments/`, `frontend/src/app/payments/page.tsx`
- [x] Verify it: `/check verify payments` · all 22 acceptance criteria and 48 checks verified at runtime on 2026-11-27 against the live frontend proxy, Express API, and PostgreSQL (fresh and seeded migrations with corrupt timezone fallback, live schema checks, 151 contract, 629 backend, and 34 frontend test files, lint, typecheck, format, production build, 20 API checks, and 21 desktop and mobile browser flows). See [verify.md](../specs/0010-payments/verify.md).
- [x] Test it: `/test payments` · 154 contract, 635 backend, and 416 frontend Vitest tests pass; 6 payments E2E runs pass on desktop and mobile; lint, typecheck, and format checks clean.
- [x] Review it (fresh model): `/check review payments` · earlier pass on MiniMax M2.7 over Gemini 4 Neon ([2026-11-28](../reviews/2026-11-28-feat-payments.md)); pass on Claude Sonnet 4.6 over Gemini 4 Neon on 2026-11-28 requested changes, 1 major (`::int` overflow in ledger summary), 4 minors, 4 nits, see [2026-11-28 b](../reviews/2026-11-28-feat-payments-b.md); latest pass on GLM-5.3-Flash over Gemini 4 Neon on 2026-11-29 approved with nits, 2 minors and 3 nits, see [2026-11-29 c](../reviews/2026-11-29-feat-payments-c.md).
- [x] Document it: `/document payments` · PR description drafted on 2026-11-29.

### 21. Product variant archiving · done

Let a seller retire a variant without deleting it, so past order lines keep a live reference and a later restock or restore can find it again.
**Done when:** an archived variant leaves the new order and product pickers, stays readable on old orders through its stored label, and can be restored with its identity and SKU intact.

- [x] Design it (spec): `/architect product variant archiving`
      Spec [0011](../specs/0011-product-variant-archiving/index.md)
- [x] Build it: `/develop product variant archiving`
  - [x] Thin archive thread: migration, contracts, domain rules, archive and restore endpoints, active stock sums, and detail controls (AC-1, AC-2, AC-3, AC-4, AC-8, AC-12, AC-16, AC-18)
  - [x] Orders and locking: `FOR SHARE` product locks, `VARIANT_ARCHIVED` check, order line badges, picker filtering, and form error alert (AC-9, AC-10, AC-11, AC-15, AC-17)
  - [x] Set aside on product edit: matrix versus set aside save, effective SKU checks, batched `hasOrders`, Set aside section, edit warning, and shared count labels (AC-5, AC-6, AC-7, AC-8, AC-11, AC-13, AC-14, AC-15, AC-16)
  - [x] Harden and test: concurrency loops, role and tenant matrix, audit rollback, migration checks, accessibility, and desktop and mobile browser flows (AC-1 to AC-19)
        Code in `packages/contracts/src/product.ts`, `packages/contracts/src/order.ts`, `backend/drizzle/migrations/0012_variant_archiving.sql`, `backend/src/domain/variant-archiving.ts`, `backend/src/application/services/product.service.ts`, `backend/src/infrastructure/database/drizzle/repositories/product.repository.ts`, `backend/src/infrastructure/database/drizzle/repositories/order.repository.ts`, `frontend/src/app/products/[id]/page.tsx`, `frontend/src/components/catalog/product-form.tsx`, `frontend/src/components/orders/order-form.tsx`
- [x] Verify it: `/check verify product variant archiving` · all 19 acceptance criteria and every specced surface verified at runtime on 2026-11-30 against the live Next.js proxy, Express API, PostgreSQL (migration `0012` columns, check constraint, and partial index live on `f-commerce` and `f-commerce-test`), and Cloudinary (155 contract, 434 frontend, and 14 PostgreSQL backend integration tests, lint, typecheck, format check, workspace build, 21 live API checks, 4 Playwright E2E runs, and all 14 live desktop and mobile browser scenarios in light and dark themes with zero console, page, or 5xx errors). See [verify.md](../specs/0011-product-variant-archiving/verify.md).
- [x] Test it: `/test product variant archiving` · 163 contract, 671 backend, and 450 frontend Vitest tests pass; 6 variant archiving Playwright E2E runs pass on desktop and mobile; lint, typecheck, and format checks clean.
- [x] Review it (fresh model): `/check review product variant archiving` — See [2026-12-02 c](../reviews/2026-12-02-feat-product-variant-archiving-c.md), changes requested on moonshotai/kimi-k3.1-pro, 1 major and no blockers: the archived-variant 409 guard ran before the required 400 merge and total validation. Fixed in `c0cd0b3` (deferring `VARIANT_ARCHIVED` until after `mergeOrderLines` and `computeOrderTotals` across service and locked repository paths) and pinned by unit, HTTP, and direct repository tests. Earlier passes: [2026-11-30](../reviews/2026-11-30-feat-product-variant-archiving.md) (DeepSeek V4.1 Flash, approve with nits), [2026-12-01](../reviews/2026-12-01-feat-product-variant-archiving.md) (gpt-6-luna, approve with nits), [2026-12-01 b](../reviews/2026-12-01-feat-product-variant-archiving-b.md) (GLM-5.3-Flash, approve with nits), [2026-12-02](../reviews/2026-12-02-feat-product-variant-archiving.md) (MiniMax-M2.7, approve with nits), and [2026-12-02 b](../reviews/2026-12-02-feat-product-variant-archiving-b.md) (Kimi K3.1 Pro, locked snapshots and variant labels fixed in `9800946`; pre-existing stock lost-update gap deferred to Feature 11 in spec 0011). Latest pass: [2026-12-02 d](../reviews/2026-12-02-feat-product-variant-archiving-d.md), approve with nits on Kimi K3.1 Pro, no blockers or majors, 1 minor: padded combination text in the pre-validation effective-SKU matching could reject a valid returning set-aside row with a misleading duplicate SKU 409 (now fixed by trimming keys and values in `combinationKey` and pinned by domain, service, and PostgreSQL route tests); the AC-9 precedence fix is verified and all configured suites pass.
- [x] Document it: `/document product variant archiving` · PR description drafted on 2026-12-02.

## Slice 3: Launch

Target: launch before December 14, 2026. Remaining MVP features stay planned in Slices 4 and 5 right after launch.

### 14. Dashboard · done

Mobile first dashboard replacing the placeholder home screen with live sales summary, order summary, payment and due summary, inventory status, and recent orders (net profit plugs in once expenses ship in feature 13).
**Done when:** signed in sellers see live business metrics and recent orders in their business timezone on both mobile and desktop, and the hardcoded sample dashboard is gone.

- [x] Design it (spec): `/architect dashboard`
      Spec [0012](../specs/0012-dashboard/index.md)
- [x] Build it: `/develop dashboard`
  - [x] Thin dashboard thread: contracts, window resolver, read only snapshot API, range URL sync, `/` redirect, and sample removal (AC-1, AC-2, AC-3, AC-13, AC-16, AC-17)
  - [x] Complete headline metrics: cash collected, gross profit with zero cost warning, comparison formatting, and real metric cards (AC-4, AC-5, AC-6)
  - [x] Live operations sections: order queue with overdue, money due and refunds owed, shared stock alerts, and recent orders (AC-7, AC-8, AC-9, AC-10)
  - [x] Getting started, quick actions, freshness, and failure states: new business panel, `?new=1` sheet links, focus throttle, error recovery, and responsive order (AC-11, AC-12, AC-14, AC-15, AC-18, AC-19)
  - [x] Harden and test: timezone and daylight saving, month clamp, overflow and timeout guards, tenant and role matrix, and desktop and mobile Playwright flows (AC-1 to AC-19)
        Code in `packages/contracts/src/dashboard.ts`, `backend/src/domain/dashboard-window.ts`, `backend/src/application/services/dashboard.service.ts`, `backend/src/infrastructure/database/drizzle/stock-status-sql.ts`, `backend/src/infrastructure/database/drizzle/repositories/dashboard.repository.ts`, `backend/src/presentation/controllers/dashboard.controller.ts`, `frontend/src/app/page.tsx`, `frontend/src/app/dashboard/page.tsx`, `frontend/src/components/dashboard/`, `frontend/src/lib/dashboard-client.ts`, `frontend/src/lib/dashboard-format.ts`
- [x] Verify it: `/check verify dashboard` · all 19 acceptance criteria and 18 checklist items verified at runtime on 2026-12-04 against the live Next.js proxy, Express API, and PostgreSQL (4 required indexes, 26 required columns, and 13 applied migrations live; 167 contract, 14 dashboard backend unit and PostgreSQL route tests, 52 frontend dashboard tests, 26 desktop and mobile Playwright runs, lint, typecheck, production build, and all 16 live API and browser flows in light and dark themes at 360 px and 1280 px with zero console, page, or hydration errors). See [verify.md](../specs/0012-dashboard/verify.md).
- [x] Test it: `/test dashboard` · 170 contract, 704 backend, and 504 frontend Vitest tests pass; 6 dashboard Playwright E2E runs (28 total with scaffold and onboarding) pass on desktop and mobile; lint, typecheck, and code format checks clean.
- [x] Review it (fresh model): `/check review dashboard`
- [x] Document it: `/document dashboard`

### 25. Owner name on registration · done

Collect the owner's name on the registration screen alongside business name, email, and password instead of deriving it from the email address. Trimmed and validated through the existing registration contract so the header greeting and activity trail show the real person from day one.
**Done when:** registering a new business requires the owner's name on the sign up form, rejects blank or whitespace only names cleanly, stores the trimmed name on the user account, and greets the owner by that name after sign in.

- [x] Design it (spec): `/architect owner name on registration`
      Spec [0013](../specs/0013-owner-name-registration/index.md)
- [x] Build it: `/develop owner name on registration`
  - [x] Shared contracts and database migration: `PersonNameSchema`, `BusinessNameSchema`, `UpdateOwnNameSchema`, optional `needsNameConfirmation`, migration `0013` backfill, and auth repository updates (AC-1, AC-2, AC-3, AC-6, AC-7)
  - [x] Registration end to end: `AuthService.register`, enriched `400` validation `fields`, `/login` `Your name` field, `noValidate` client and server inline error mapping, and mode switch reset (AC-1, AC-3, AC-4, AC-9, AC-10, AC-12)
  - [x] Existing owner confirmation backend: invite acceptance alignment (`maySetPassword`), `GET /api/auth/me` and `GET /api/business/me` flags, `PATCH /api/auth/me/name`, and per user rate limiter (AC-5, AC-6, AC-7, AC-8, AC-10)
  - [x] Existing owner banner and end to end tests: `BusinessSettingsProvider` session and fetch guards, accessible `AppShell` confirmation banner, component tests, and Playwright flows (AC-10, AC-11, AC-12)
        Code in `packages/contracts/src/name.ts`, `backend/drizzle/migrations/0013_user_name_confirmed_at.sql`, `backend/src/application/services/auth.service.ts`, `backend/src/presentation/controllers/auth.controller.ts`, `backend/src/presentation/controllers/business.controller.ts`, `backend/src/presentation/middlewares/rate-limit.middleware.ts`, `backend/src/infrastructure/database/drizzle/repositories/team.repository.ts`, `frontend/src/app/login/page.tsx`, `frontend/src/lib/auth-client.ts`, `frontend/src/components/business/business-settings-provider.tsx`, `frontend/src/components/shell/owner-name-banner.tsx`, `frontend/src/components/shell/shell.tsx`, `frontend/e2e/owner-name-registration.spec.ts`
- [x] Verify it: `/check verify owner name on registration`
- [x] Test it: `/test owner name on registration`
- [x] Review it (fresh model): `/check review owner name on registration`
- [x] Document it: `/document owner name on registration` · See [PR #32](https://github.com/ZynoCodersLab/f-commerce/pull/32).

### 24. Password reset · done

Self serve forgot password flow from the sign in screen so an owner or staff member who forgets their password can request a time limited reset link by email, choose a new password, and revoke existing sessions without admin help.
**Done when:** a seller can request a reset email from sign in without leaking whether the address exists, follow a single use expiring link to set a new password, sign in with the new password, and any old refresh session is invalidated.

- [x] Design it (spec): `/architect password reset`
      Spec [0014](../specs/0014-password-reset/index.md)
- [x] Build it: `/develop password reset`
  - [x] Data and contracts: `password_reset_tokens` migration, shared `NewPasswordSchema` on register and invite accept, reset schemas, TTL constant, and token helpers (AC-4, AC-5, AC-6, AC-18)
  - [x] Thin reset thread end to end: request and queue, worker issue and send, verify, transactional confirm with refresh revocation, minimal pages, and the sign in link and success message (AC-1, AC-2, AC-3, AC-4, AC-7, AC-8, AC-9)
  - [x] Harden: user row locks, serialised refresh, retry safe token reuse, rate limiters, `503` path, response headers, error envelope, and JSON logs (AC-6, AC-8, AC-11, AC-12, AC-14, AC-15, AC-16)
  - [x] Emails and screens: device, timezone, and IP lines, the password changed email, full screen copy, Send again countdown, page headers, and accessibility (AC-4, AC-10, AC-13, AC-15, AC-17)
        Code in `packages/contracts/src/auth.ts`, `packages/contracts/src/team.ts`, `backend/drizzle/migrations/0014_password_reset_tokens.sql`, `backend/src/domain/password-reset-token.ts`, `backend/src/domain/user-agent.ts`, `backend/src/domain/repositories/password-reset.repository.ts`, `backend/src/infrastructure/database/drizzle/repositories/password-reset.repository.ts`, `backend/src/infrastructure/database/drizzle/repositories/auth.repository.ts`, `backend/src/application/services/auth.service.ts`, `backend/src/application/services/password-reset.service.ts`, `backend/src/application/services/password-reset-job.ts`, `backend/src/application/services/password-reset-logger.ts`, `backend/src/application/services/password-reset-worker.ts`, `backend/src/infrastructure/queue/password-reset-queue.ts`, `backend/src/infrastructure/services/password-reset-email.ts`, `backend/src/infrastructure/services/resend-email.service.ts`, `backend/src/presentation/middlewares/password-reset-rate-limit.middleware.ts`, `backend/src/presentation/controllers/password-reset.controller.ts`, `backend/src/server.ts`, `backend/src/worker.ts`, `frontend/next.config.ts`, `frontend/src/lib/password-reset-client.ts`, `frontend/src/components/auth/auth-page-frame.tsx`, `frontend/src/app/login/page.tsx`, `frontend/src/app/forgot-password/page.tsx`, `frontend/src/app/reset-password/page.tsx`
- [x] Verify it: `/check verify password reset`
- [x] Test it: `/test password reset`
- [x] Review it (fresh model): `/check review password reset` · See [2026-12-09 b](../reviews/2026-12-09-feat-password-reset-b.md), changes requested on Kimi K3.1 Pro over Gemini 4 Neon, no blockers, 2 majors (an old password login already in flight can outlive the reset revoke, and the timeout cancellation fence is best effort), no minors or nits. Latest pass [2026-12-10](../reviews/2026-12-10-feat-password-reset.md): changes requested on Kimi K3.1 Pro over Gemini 4 Neon, both earlier majors fixed and pinned, no blockers, 1 major (late approval cleanup can still send an email after a `503`) and 1 minor (the spec does not describe the final approval protocol), no nits.
- [x] Document it: `/document password reset`

### 20. Marketing site · in-progress

A public multipage site that explains the product, builds trust, and sends visitors into sign up. The first version covers Home, Features, Pricing, About, Contact, FAQ, Customer Stories, Privacy, and Terms. The pricing page presents the plans and a sign up path while subscription billing stays deferred.

**Done when:** Home is the public root route and every listed page is reachable from shared public navigation, works on mobile and desktop, has a clear call to action, and routes interested visitors to register or sign in while signed in sellers can reach the dashboard.

- [x] Design it (spec): `/architect marketing site`
      Spec [0015](../specs/0015-marketing-site/index.md)
- [x] Build it: `/develop marketing site`
  - [x] Route groups and thin public thread: seller routes into `(app)` with the business provider, marketing layout with header and footer, signed in header swap, thin Home at `/`, full page links into the app, and `/login?mode=register` (AC-1, AC-2, AC-3, AC-4, AC-5, AC-21)
  - [x] Contact end to end: contracts, Turnstile check, rate limits, staged `contact-email` queue, worker and email, logging, the Contact page with fallbacks, and the `/contact` CSP (AC-13 to AC-19, AC-26)
  - [x] Content and pages: typed content modules, full Home, Features, Pricing with the currency switch, Customer Stories, About, FAQ, Privacy, and Terms (AC-6 to AC-12, AC-25)
  - [x] Discoverability and polish: metadata, Open Graph images, sitemap, robots, JSON-LD, the 404 page, the design.md marketing section, accessibility and responsive pass, screenshots, the marketing e2e suite, and Lighthouse (AC-11, AC-20, AC-22, AC-23, AC-24, AC-26, AC-27)
        Code in `packages/contracts/src/contact.ts`, `backend/src/infrastructure/config.ts`, `backend/src/infrastructure/services/turnstile-verifier.ts`, `backend/src/infrastructure/services/contact-email.ts`, `backend/src/infrastructure/services/resend-email.service.ts`, `backend/src/infrastructure/queue/contact-queue.ts`, `backend/src/application/services/contact-job.ts`, `backend/src/application/services/contact-logger.ts`, `backend/src/application/services/contact-service.ts`, `backend/src/application/services/contact-worker.ts`, `backend/src/presentation/middlewares/contact-rate-limit.middleware.ts`, `backend/src/presentation/controllers/contact.controller.ts`, `backend/src/server.ts`, `backend/src/worker.ts`, `frontend/next.config.ts`, `frontend/design.md`, `frontend/src/lib/site-env.ts`, `frontend/src/lib/auth-session.ts`, `frontend/src/lib/marketing-routes.ts`, `frontend/src/lib/contact-client.ts`, `frontend/src/lib/marketing/`, `frontend/src/content/marketing/`, `frontend/src/components/marketing/`, `frontend/src/app/(app)/`, `frontend/src/app/(marketing)/`, `frontend/src/app/not-found.tsx`, `frontend/src/app/sitemap.ts`, `frontend/src/app/robots.ts`, `frontend/public/marketing/`, `frontend/e2e/marketing.spec.ts`
- [x] Verify it: `/check verify marketing site`
- [x] Test it: `/test marketing site` · 194 contracts tests (13 files), 599 frontend Vitest tests (58 files), 855 backend tests (73 files pass; 2 unrelated pre-existing failures in `payment.controller.route.test.ts` from empty `TEST_DATABASE_URL`, with all marketing, contact, server, and worker files green), 16 Playwright E2E runs (`e2e/marketing.spec.ts`) across desktop and mobile, plus lint, typecheck, and changed file Prettier checks clean. Covers all 16 uncommitted frontend debug files and Spec 0015 AC-1 through AC-27 (deferring visual contrast, mobile Lighthouse performance, and live Resend delivery to manual verification).
- [x] Review it (fresh model): `/check review marketing site` · See [2026-12-13 b](../reviews/2026-12-13-feat-marketing-site-b.md), changes requested on Kimi K3.1 Pro over Gemini 4 Neon, no blockers, 1 major (a late successful approval can still send after the API answered `503` because cleanup is best effort) and 1 minor (the no script contact links are below the 44 pixel target height), no nits. Earlier pass the same day: [2026-12-13](../reviews/2026-12-13-feat-marketing-site.md), changes requested, 1 major and 1 minor; both are fixed and pinned by tests at this revision.
- [x] Document it: `/document marketing site` — PR body written for branch `feat/marketing-site`; the PR itself is not open yet.

## Slice 4: Operations & Financials

### 11. Inventory management · needs a decision

Stock reservation on create, deduction on confirm, restoration on cancel or return, transaction history, safe handling of archived variants, and protection against stale product edits overwriting moved stock.
**Done when:** inventory transactions are auditable, negative stock is prevented, and concurrent order moves and product edits never clobber stock counts.

- [ ] Design it (spec): `/architect inventory`

### 12. Delivery & shipping · needs a decision

Courier selection, tracking number, shipping address, delivery status history (manual tracking for MVP).
**Done when:** user can assign courier, track delivery progress, and see status changes.

- [ ] Design it (spec): `/architect delivery`

### 18. Invoice generation · needs a decision

Printable invoice with business info, customer info, items, totals, payment method.
**Done when:** user can print invoice or save as PDF via browser print.

- [ ] Design it (spec): `/architect invoices`

### 13. Expenses & profit calculation · needs a decision

Expense categories, expense CRUD, profit formula (revenue minus cost, delivery, and expenses).
**Done when:** user can record expenses and see accurate profit on dashboard.

- [ ] Design it (spec): `/architect expenses & profit`

## Slice 5: Growth, Reporting & Polish

### 19. OAuth provider login · needs a decision

Real Google and Facebook sign in end to end: the backend verifies the provider token and links the identity to an existing account by email, and the sign in screen offers both provider buttons. This replaces the development mock route, which returns 501 in production.
**Done when:** a seller signs in with Google or Facebook through the browser, an existing email account links rather than fails (spec 0003 AC-6), a bad or expired provider token is rejected, and the mock route is gone.

- [ ] Design it (spec): `/architect oauth provider login`

### 26. Change password from settings · needs a decision · from spec 0014

A signed in owner or staff member changes their password from settings by entering the current password and a new one, reusing the shared `NewPasswordSchema`, the password changed email, and the session revocation that password reset introduces.
**Done when:** a signed in seller changes their password after confirming the current one, a wrong current password is rejected and rate limited, other sessions are signed out, and the password changed email arrives.

- [ ] Design it (spec): `/architect change password from settings`

### 15. Reports · needs a decision

Sales, orders, products, customer, source reports with date filters.
**Done when:** user can generate each report type with appropriate metrics.

- [ ] Design it (spec): `/architect reports`

### 16. Search & filters · needs a decision

Global search (order number, customer, product, tracking); order, product, and customer filters.
**Done when:** user finds records quickly with debounced search and persistent filter state.

- [ ] Design it (spec): `/architect search & filters`

### 17. Notifications · needs a decision

Email and SMS notifications for order updates, payment reminders, and low stock alerts.
**Done when:** user receives configured notifications through their email or SMS.

- [ ] Design it (spec): `/architect notifications`

## /scope replan · F-Commerce Order Manager

**11 features planned (13 done, 0 in progress, 9 deferred), build approach Tracer Bullet, workflow GA.**
Next: `/architect dashboard`, then `/architect password reset`, then `/architect marketing site`
Heads up: shipping Dashboard (14), Password reset (24), and Marketing site (20, nine public pages) at GA rigor before December 14 is a tight sprint; keep each spec lean and build Dashboard on live order, payment, and stock data without waiting on feature 13. Scope written to `docs/scope/scope.md`.

## Legend

**The decision box.** Every feature carries exactly one, the sub-task whose label ends with `(spec)`. Its wording varies (`Design it (spec)` normally, `Decide the stack (spec)` on Stack & architecture), so skills locate it by that `(spec)` suffix, never by an exact label. Every other box is an execution box and `/architect` never ticks one.

**Feature lifecycle:** the scope updates as a feature moves; each row is what it shows and who sets it:

| State                    | Set by                           | The feature shows                                                            |
| ------------------------ | -------------------------------- | ---------------------------------------------------------------------------- |
| `planned`                | `/scope`                         | one box: `Design it (spec): /architect <feature>`                            |
| `in-progress` (designed) | **`/architect` at spec capture** | `Design it` ticked; spec linked; `Build it: /develop <feature>` + milestones |
| `in-progress` (building) | `/develop`                       | milestone sub-boxes tick one by one                                          |
| `in-progress` (verified) | `/check verify`                  | `Build it` + milestones ticked; `Verify it` ticked                           |
| `done`                   | **you, when you decide it is**   | boxes you ran ticked; tier's last stage completed                            |

- **Approach tag** beside heading overrides project default for that feature.
- **Workflow tier tag** sets one feature's rigor (GA = verify, test, review, document).
- **Pointer line** (`spec <n> · code in <path>`) appears only after those exist.

## Deferred

Out of scope for the current build pass, kept so the plan stays honest.

- **Subscription billing**: integrate Stripe/checkout once MVP proves fit
- **Online payment collection (from spec 0010)**: online payment links through bKash, SSLCommerz, or Stripe for buyers to pay orders directly, deferred until the manual ledger proves fit; when added, it should write ledger entries through the same domain rules
- **Option and value renames that keep variant identity (from spec 0011)**: rename an option name or value in place without treating the change as a remove plus an add, deferred until sellers hit stranded set aside variants in practice
- **Courier API integrations**: live tracking once core workflow is stable
- **Social channel APIs**: Facebook/WhatsApp order import via future integrations
- **Advanced analytics**: AI insights after basic reporting works
- **Platform admin console**: a console for the people who run F-Commerce itself, deferred until the MVP proves fit. It is the first feature that may read across tenants, so it needs its own admin role, its own audit trail naming the admin, the target, and what changed, and a deliberate route around the tenant isolation that every seller-facing query enforces. The first version covers finding and opening any business or user, resetting a locked-out account, and the support actions existing slices already assume someone can do by hand, such as cleaning up orphaned Cloudinary assets. Seller-facing isolation must stay unchanged, and a business OWNER or STAFF gets 403 on every admin route
- **Team follow-ups from spec 0009**: Resend bounce and complaint webhooks, an invitation retention job, email delivery metrics and alerts, team seat limits when plans and billing exist, an owner leave business flow, OAuth only acceptance when real OAuth ships, a team history view for accepted, revoked, and removed members, dropping the redundant case sensitive `users.email` unique constraint once a migration can be scheduled (identity is already enforced by `users_email_lower_unq`), and a periodic sweep of expired buckets in the in process rate limit fallback so memory does not wait for a thousand keys. None blocks the invite slice.
- **Follow-ups from the retired `nextTask.txt`**: block disposable or temporary mail addresses at registration in production.
- **Superuser dependency in a backend test** (resolved): `backend/src/presentation/controllers/product.controller.route.test.ts` used to manufacture a failed audit write by deleting a `users` row, first behind `ALTER TABLE ... DISABLE TRIGGER ALL` and then behind `SET session_replication_role = replica`. The first leaves foreign-key (RI) triggers firing, so the delete was refused; the second works only for a superuser. The test now installs a `reject_broken_audit` trigger on `audit_logs` that raises for the test actor only, keeps the membership row real so auth passes, and drops the trigger and function in a `finally` block. No foreign key is bypassed and no elevated role is needed. Recorded next to spec 0001 for the two dead ends, not because work remains. None blocks the invite slice.
- **Password reset follow-ups (from spec 0014)**: a cleanup sweep for expired `password_reset_tokens` rows to bound stored IP and user agent data; a project wide decision on bcrypt's 72 byte input limit versus the 128 character password maximum; hashing `refresh_tokens.token` at rest; a deterministic `ORDER BY` in `findUserBusinesses` so sign in always lands in the same business; and an immediate access token cutoff (`users.password_changed_at`) if the 15 minute tail after a reset becomes unacceptable. None blocks the reset slice.
- **Dashboard query index tuning (from spec 0012)**: measure live queue and money due scan latency on a large tenant and add a partial index for open orders with a due balance if scans exceed 1000 ms
- **Marketing site follow-ups (from spec 0015)**: a privacy friendly, cookieless analytics decision (left out of version one on purpose); Bangla localisation of the marketing content modules with routing, a language switch, and `hreflang`; updating the pricing buttons, badges, and `SoftwareApplication` offers once subscription billing ships. Launch blockers (real plan numbers, stories, About copy, support contacts, screenshots, legal review, Turnstile and inbox setup, a verified Resend domain) live in the spec's Follow-up and must be cleared before launch, not deferred.
- **User profile settings**: let any signed in owner or staff member view and update their personal display name from a dedicated profile page after launch · needs a decision
