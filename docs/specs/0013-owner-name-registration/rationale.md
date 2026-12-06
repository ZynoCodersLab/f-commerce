# 0013. Rationale: Owner name on registration and existing owner confirmation

## Context

In the current sign up flow (`frontend/src/app/login/page.tsx`), the registration form collects only `Business name`, `Email`, and `Password`, then invents the owner's `name` on the client by taking `email.split('@')[0]`. Because `users.name` feeds the `AppShell` header greeting, the team directory, outgoing staff invite emails, and actor snapshots on order status changes and payments, every owner who registers today appears across the app as an email prefix such as `sales` or `admin123`.

Validation is also uneven across the shared contracts (`packages/contracts/src/`). `RegisterSchema` checks `z.string().min(1)` on `name` and `businessName` without trimming, length caps, or control character checks, so a caller can register with `"   "` or multi line control characters. Business profile writes (`BusinessProfileSchema`, `BusinessProfileUpdateSchema`, and `DraftSaveSchema` for `name`) share the same gap, while staff invite acceptance (`InviteAcceptSchema`) already trims and caps `name` at 120 characters. On top of that, `POST /api/auth/register` returns only `{ error: 'Invalid input', details }` on validation failures, and the `/login` page relies on browser native validation popups with a single top error banner that displays generic `"Invalid input"` when the server rejects a field.

The product is targeting launch before December 14, 2026 (`docs/scope/scope.md`, Slice 3). Real owner accounts already exist in the database with prefix derived names, yet a full User profile settings screen is intentionally deferred until after launch so launch work stays tight. Any solution therefore needs to fix new registrations cleanly, keep existing accounts moving without a blocking gate or a forced profile settings rewrite, preserve existing API compatibility, and avoid rewriting immutable historical snapshots on past orders and payments.

## Options considered

### Option 1: Registration form and schema fix only (minimal fix in place)

Add `Your name` to `/login`, apply trimmed 1 to 120 character validation in `@f-commerce/contracts`, enrich `400` validation errors for `/login`, and leave existing owner accounts untouched until the post launch User profile settings feature ships.

**Pros**:

- Zero database migration, zero new endpoints, and minimal test surface.
- Fastest path to ship before launch.

**Cons**:

- Existing owners who already signed up keep seeing an email prefix in their header greeting, team list, outgoing staff invite emails, and every new order or payment audit trail until a post launch profile screen exists.
- Gives no durable signal of whether a user ever entered a real name.

### Option 2: Registration fix with nullable `name_confirmed_at` and a one time shell banner (targeted in place enhancement with incremental self migration)

Fix `/login` and unify trimmed 1 to 120 character validation across registration, staff invites, and business name writes. Add a nullable `users.name_confirmed_at` column via one Drizzle migration, backfill existing rows whose stored name is valid and does not match an email prefix, expose `needsNameConfirmation` on `GET /api/business/me` (and `nameConfirmedAt` on `GET /api/auth/me`), add a small authenticated `PATCH /api/auth/me/name` endpoint with per user rate limiting, and render a non blocking banner at the top of `AppShell` for unconfirmed owners only.

**Pros**:

- Fixes new sign ups on day one and lets existing owners fix legacy prefix names right away without blocking orders or building a full settings page before launch.
- Adds zero extra read requests on workspace load because `GET /api/business/me` already fetches the signed in user row from PostgreSQL.
- `PATCH /api/auth/me/name` is reusable directly by the post launch User profile settings feature, so none of the backend work is throwaway.
- Safe online migration: nullable column plus idempotent backfill, with zero breaking changes to existing `POST /api/auth/register` error fields.

**Cons**:

- Adds one database migration and one temporary shell banner compared with Option 1.
- Owners whose real single word name matches their email local part see the banner once and click **Keep current name** to confirm it.

### Option 3: Build full User profile settings now (direct replacement of the name lifecycle)

Combine registration fixes with a full `/settings/profile` page where any signed in owner or staff member can view and edit their display name, and point existing owners there.

**Pros**:

- Delivers permanent self service profile editing immediately with no one time banner.
- Covers both owners and staff from launch day.

**Cons**:

- Expands launch scope right before the December 14, 2026 deadline by pulling in a deferred navigation item, route, layout, and staff profile permissions design.
- Without a prompt or `name_confirmed_at` check, existing owners with email prefix names may never notice or visit the new settings page.

## Rationale

Option 2 fits the launch constraints and existing architecture cleanly. Fixing only new registrations (Option 1) leaves existing owners sending staff invites and logging order activity under email prefixes through launch, while building a full profile settings area now (Option 3) pulls deferred scope into Slice 3 with days left before launch.

Adding nullable `users.name_confirmed_at` is cheap, reversible, and gives an exact server side record of who still needs a prompt rather than guessing on every page load from fragile heuristics. Piggybacking `needsNameConfirmation` onto `GET /api/business/me` avoids adding another startup HTTP request to `AppShell` and keeps the role check (`role === 'OWNER'`) anchored to the live PostgreSQL membership query already running on that route. Allowing any signed in user to call `PATCH /api/auth/me/name` (scoped strictly to `req.user.userId` with a dedicated per user Redis limiter) keeps authorization simple, blocks IDOR by design, and turns the confirmation endpoint into the exact write path the post launch User profile settings screen will call.

Sharing `PersonNameSchema` and `BusinessNameSchema` across registration, staff invites, name confirmation, and business profile writes removes the drift between `RegisterSchema`, `InviteAcceptSchema`, and `BusinessProfileSchema` while preserving full Unicode support for Bengali and Latin names. Enriching `POST /api/auth/register` `400` responses with `message` and `fields` while keeping `error` and `details` lets `/login` highlight individual inputs inline without breaking any existing API client or integration test.
