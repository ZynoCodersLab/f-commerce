# 0013. Owner name on registration and existing owner confirmation

**Date**: 2026-12-04
**Status**: In Progress

## Summary

Right now the sign up screen invents the business owner's name from the part of their email before `@`, and the registration validator allows names made only of spaces. This change adds a required `Your name` field to sign up, applies one shared name rule (trimmed, 1 to 120 characters, no control characters or line breaks) across registration, staff invites, and business name saves, and tracks when a user's name has been confirmed. Existing owners whose saved name looks like an email prefix or is blank see a non blocking banner at the top of the workspace once, where they can save their real name or confirm the current one without interrupting daily work. You build it in thin vertical slices across contracts, one database migration, the auth, business, and team routes, the `/login` form, and the app shell banner.

## Requirements

**User stories**:

- As a new business owner, I want to enter my own name when I sign up so that my greeting, team list, and order activity show my real name from day one.
- As a new business owner, I want clear inline feedback if my name or business name is blank or invalid so that I can fix it right away without guessing.
- As an existing business owner whose account was created with an email prefix name, I want a simple non blocking prompt to confirm or update my real name once so that my workspace greeting and future activity show the right person without blocking my orders.
- As a staff member, I want my invited display name to be marked confirmed when I supply it on invite acceptance, and I do not want to see an owner confirmation prompt.

**Acceptance criteria**:

- **AC-1**: `@f-commerce/contracts` exports shared `PersonNameSchema` and `BusinessNameSchema` validators. Both trim outer whitespace, require 1 to 120 `UTF-16` code units (`string.length`, matching HTML `maxLength={120}` and existing `InviteAcceptSchema`) after trimming, allow Unicode text (including Bengali and Latin scripts), internal spaces, and punctuation, and reject control characters and Unicode line breaks matching `/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/`. Checks run in Zod chain order (trim, non empty, max 120, control and line break check) so error precedence is deterministic. Error messages are `'Name is required'`, `'Name must be 120 characters or fewer'`, `'Name cannot include control characters or line breaks'` for `PersonNameSchema`, and `'Business name is required'`, `'Business name must be 120 characters or fewer'`, `'Business name cannot include control characters or line breaks'` for `BusinessNameSchema`. `RegisterSchema` uses `PersonNameSchema` for `name` and `BusinessNameSchema` for `businessName` (keeping existing email and 8 character password rules). `UpdateOwnNameSchema` (`z.object({ name: PersonNameSchema })`) validates self service name updates. `InviteAcceptSchema.name` uses `PersonNameSchema.optional()`. Write schemas `BusinessProfileSchema.name`, `BusinessProfileUpdateSchema.name` (optional), and the `name` variant of `DraftSaveSchema` use `BusinessNameSchema`, while read DTO schemas `BusinessResponseSchema.data.name` (`z.string()`) and `OnboardingDraftSchema.name` (`z.string().optional()`) stay permissive so reading legacy stored business names or drafts never fails.
- **AC-2**: Drizzle migration `0013` adds nullable `name_confirmed_at` (`timestamp with time zone`) to `users` and runs an idempotent backfill setting `name_confirmed_at = created_at` for rows where `name_confirmed_at IS NULL`, `name` contains no control characters or Unicode line separators (`!~ E'[\u0001-\u001F\u007F-\u009F\u2028\u2029]'`), the Unicode whitespace trimmed name (stripping leading and trailing `[[:space:]]`, `\u00A0`, `\u1680`, `\u2000-\u200A`, `\u2028`, `\u2029`, `\u202F`, `\u205F`, `\u3000`, and `\uFEFF` via `regexp_replace`, matching JavaScript `String.prototype.trim()`) is 1 to 120 characters (`<> ''` and `char_length(...) <= 120`), and `lower(trimmed_name) <> lower(split_part(email, '@', 1))`. Existing rows whose saved name is blank, Unicode whitespace only, over 120 characters, contains control characters or line breaks, or matches the email local part (case insensitive) stay `name_confirmed_at = NULL`.
- **AC-3**: `POST /api/auth/register` validates the request body with `RegisterSchema`, defensively trims `name` and `businessName` in `AuthService.register`, stores the trimmed owner name in `users.name`, sets `users.name_confirmed_at` to the server time, and stores the trimmed business name in `businesses.name`. Blank, whitespace only, over 120 character, or control character values for `name` or `businessName` return `400` and create no user, business, or membership rows.
- **AC-4**: When `POST /api/auth/register` fails schema validation, it returns `400` with `{ error: 'Invalid input', message, fields, details }`. Existing `error` and `details` (`parsed.error.format()`) stay intact for backwards compatibility; `message` is the first issue message (falling back to `'Invalid input'`), and `fields` is a flat `Record<string, string>` mapping each failing top level field name (`String(issue.path[0])`) to its first error message. Root level validation issues with an empty path populate `message` and leave `fields` as `{}`.
- **AC-5**: `POST /api/invitations/:token/accept` validates any supplied `name` using `PersonNameSchema` (AC-1) while keeping spec 0009's `optionalAuth` and `maySetPassword` authorization rule (`TeamService.accept`): unauthenticated callers cannot accept for an existing passworded account (`SignInRequiredError`), and already signed in accounts with a password ignore `request.name` so accepting another business invite never overwrites their `users.name` or `users.name_confirmed_at`. Only when `TeamService.accept` applies `requestedName` (a new account, or an existing passwordless account completing setup) does the acceptance transaction write the trimmed `users.name` and set `users.name_confirmed_at` to the server time (even if the supplied name matches the prior value). When `requestedName` is absent, a newly created fallback account (spec 0009 AC-9) keeps `users.name_confirmed_at = NULL`, and an existing account keeps its prior `name_confirmed_at` unchanged.
- **AC-6**: `BusinessResponseSchema.data` adds optional `needsNameConfirmation: z.boolean().optional()` (matching `role`, `userName`, and `userEmail`, which are omitted on write routes). Every successful `GET /api/business/me` response from the updated backend populates `needsNameConfirmation` as a boolean computed on the server from the live database lookup as `req.businessRole === 'OWNER' && identity !== null && identity.nameConfirmedAt === null`. Active `STAFF` members always receive `needsNameConfirmation: false` regardless of `users.name_confirmed_at`. Frontend parsing treats an omitted field (for example during a rolling deploy) as `false`. `GET /api/auth/me` includes `nameConfirmedAt: string | null` (ISO 8601 UTC string or `null`) inside `user`.
- **AC-7**: `PATCH /api/auth/me/name` requires a valid session via `requireAuth` (no `x-business-id` header required) and updates only the authenticated user (`req.user.userId`), ignoring any user id in the request body. It validates `{ name }` with `UpdateOwnNameSchema`; invalid input returns `400 { error: 'VALIDATION_ERROR', message, fields }` (using the same flat `fields` map and `{}` root error convention as AC-4). Missing or inactive user records return `404 { error: 'NOT_FOUND', message: 'User not found' }`. Missing or invalid credentials return `401`. On success, `AuthService.updateOwnName` captures one server timestamp `confirmedAt = new Date()`, trims and stores `users.name`, sets both `users.name_confirmed_at` and `users.updated_at` to `confirmedAt`, and returns `200 { name, nameConfirmedAt }` with the persisted trimmed name and ISO 8601 UTC timestamp. Submitting the same name again is safe to retry and returns `200` with the refreshed timestamp.
- **AC-8**: `PATCH /api/auth/me/name` applies a dedicated per user rate limiter (`nameUpdateRateLimiter`, mounted after `requireAuth` and built with `createGeneralLimiter`) allowing 10 requests per 15 minutes keyed by `name-update:${req.user.userId}` (falling back to IP when absent), backed by the shared Redis store with in process fallback and respecting `RATE_LIMIT_DISABLED` outside production. Requests above the limit return `429 { error: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' }` with `RateLimit` and `Retry-After` headers.
- **AC-9**: On `/login` in Register mode (`Create your account`), fields render in this order: `Business name` (`id="business-name"`, `name="businessName"`, `autoComplete="organization"`, `maxLength={120}`), `Your name` (`id="owner-name"`, `name="name"`, `autoComplete="name"`, `maxLength={120}`), `Email` (`id="email"`, `name="email"`, `type="email"`, `autoComplete="email"`), and `Password` (`id="password"`, `name="password"`, `type="password"`, `autoComplete="new-password"`). Registration submits trimmed `name` and `businessName` and never derives `name` from the email address. The form uses `noValidate`, validates inputs client side with `RegisterSchema` (Register mode) or `LoginSchema` (Sign in mode) before calling the API, renders per field errors via `Field`, clears a field's error on edit, moves focus to the first invalid input on validation failure, and maps server `400` `fields` back onto the matching inputs. When a server `400` response has both mapped field errors and unmapped or root errors (or no mapped field errors at all), unmapped messages show in the top `FormMessage` alert alongside any mapped inline errors; `409`, `429`, and `500` responses show in the top `FormMessage` alert. Switching between Sign in and Register clears all inline field errors and the top error banner, clears `password`, and keeps typed `email`, `businessName`, and `name`.
- **AC-10**: After registering and completing onboarding, `AppShell` greets the owner by their trimmed `userName` (falling back to `userEmail` only when blank) and does not display the confirmation banner. `/onboarding` continues to greet the business name. New activity records (`order_status_history.changed_by_name`, `payments.recorded_by_name`, `payments.voided_by_name`), the team list, and outgoing invitation emails use the current `users.name`. Existing historical snapshot rows in `order_status_history` and `payments` are never rewritten.
- **AC-11**: `BusinessSettingsProvider` keeps `needsNameConfirmation` in memory only (never in `localStorage`), defaulting to `false` in `SERVER_SNAPSHOT`, `EMPTY_ACTOR`, during loading or fetch errors, and immediately on sign out or business switch (`liveSnapshot = null`) so the banner never flashes before a live `GET /api/business/me` response arrives. `BusinessSettingsProvider` parses `needsNameConfirmation` defensively as `record.needsNameConfirmation === true`, guards `GET /api/business/me` with a monotonically increasing `requestSeq` (plus active `businessId` and active `userId` from `getUserIdFromToken`) so out of order fetches never overwrite newer state, and exposes `confirmActorName(name, targetUserId, targetBusinessId)`. When `needsNameConfirmation` is `true`, `AppShell` renders a non blocking banner above the page content that mentions the current saved name (when non blank), starts its `Your name` input (`id="confirm-owner-name"`, `autoComplete="name"`, `maxLength={120}`) empty, and offers **Save** (`type="submit"`, validating client side with `UpdateOwnNameSchema` and sending trimmed input) plus **Keep current name** (`type="button"`, shown only when the saved `userName` passes `PersonNameSchema`, sending `userName.trim()`). The banner has no temporary dismiss control and stays visible until confirmed. All banner saves call `apiFetch('/api/auth/me/name', { method: 'PATCH', ... })` so `401` triggers the standard silent token refresh and clears auth back to `/login` if refresh is rejected. While submitting, the input and buttons are disabled with a busy label (`Saving...` or `Keeping...`). On any client validation error, network or timeout failure, or non 2xx response (`400`, `401`, `404`, `429`, `5xx`, or unexpected status), controls always re enable, typed text stays intact, and an error shows inside `role="alert"` using the `UpdateOwnNameSchema` message (client side), the server `message` (`400`, `404`, `429`), `'Your session expired. Sign in again to save your name.'` (`401` if still on page), or `'Could not save your name. Please try again.'` (fallback). On `200`, `confirmActorName` advances `requestSeq` (dropping older in flight `GET /api/business/me` reads) and checks the active session: if signed out or a different user (`activeUserId !== targetUserId`, or changed `authSessionGeneration` when `targetUserId` is `null`) signed in, the commit is dropped; if the same user is still signed in on the active business (including after a silent token refresh or a switch to another business whose `liveSnapshot` is loaded), it updates `liveSnapshot.userName` and sets `needsNameConfirmation` to `false` immediately; if the same user switched businesses and the new business's `liveSnapshot` has not loaded yet, it triggers a fresh `GET /api/business/me` fetch so the new workspace reflects the confirmed name without a reload.
- **AC-12**: The `/login` form and `AppShell` confirmation banner meet WCAG AA. Every input has a visible associated `<label>`, and inline errors bind via `Field` (`aria-invalid` and `aria-describedby`). The confirmation banner sits in a labelled landmark (`role="region"` with `aria-label="Confirm your display name"`), announces errors in `role="alert"`, keeps full keyboard access and visible focus rings at desktop and mobile viewports in both light and dark themes, and never communicates error state by color alone.

## Decision

**Chosen option**: Option 2: Registration fix with nullable `name_confirmed_at` and a one time shell banner

Collect and validate trimmed owner and business names through shared `@f-commerce/contracts` schemas on registration, record name confirmation with nullable `users.name_confirmed_at` (backfilling existing accounts whose stored name is valid and does not match an email prefix), expose `PATCH /api/auth/me/name`, and prompt only unconfirmed active owners through a non blocking banner inside `AppShell`.

**Implementation skills**: `web-design-guidelines` (`vercel-labs/agent-skills`, `.agents/skills/web-design-guidelines/`) · `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch** (one migration, `backend/drizzle/migrations/0013_*`, generated with `npm run db:generate --workspace @f-commerce/backend` plus the backfill statement):

- **`users` table** (`backend/src/infrastructure/database/drizzle/schema.ts`):
  - Keep `name: text('name').notNull()` (no new PostgreSQL `CHECK` constraint so legacy rows with blank or unconfirmed names never block the migration).
  - Add `nameConfirmedAt: timestamp('name_confirmed_at', { withTimezone: true })` (nullable, default `NULL`).
  - Backfill inside migration `0013` (stripping Unicode whitespace to match JavaScript `String.prototype.trim()`, and rejecting blank, over 120 character, control character, Unicode line separator, or email prefix rows):
    ```sql
    WITH normalized AS (
      SELECT
        "id",
        regexp_replace(
          "name",
          E'^[[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
          '',
          'g'
        ) AS "trimmed_name"
      FROM "users"
      WHERE "name_confirmed_at" IS NULL
    )
    UPDATE "users" AS u
    SET "name_confirmed_at" = u."created_at"
    FROM normalized AS n
    WHERE u."id" = n."id"
      AND n."trimmed_name" <> ''
      AND char_length(n."trimmed_name") <= 120
      AND u."name" !~ E'[\u0001-\u001F\u007F-\u009F\u2028\u2029]'
      AND lower(n."trimmed_name") <> lower(split_part(u."email", '@', 1));
    ```
- **Domain and repository interfaces**:
  - `User` (`backend/src/domain/entities/user.entity.ts`): add `nameConfirmedAt: Date | null`.
  - `IAuthRepository` (`backend/src/domain/repositories/auth.repository.ts`): support `nameConfirmedAt` in `createUser` and `updateUser`, and add `updateUserName(userId: string, name: string, confirmedAt: Date): Promise<User | null>` (atomic update setting `name`, `name_confirmed_at = confirmedAt`, and `updated_at = confirmedAt`, returning the updated row only when the user exists and `is_active = true`, avoiding a separate read after write).
  - `DrizzleTeamRepository.acceptInvitation` (`backend/src/infrastructure/database/drizzle/repositories/team.repository.ts`): set `nameConfirmedAt: now` whenever `trimmedRequestedName` is passed in by `TeamService.accept` (which happens only under `maySetPassword`, for new accounts or existing passwordless accounts completing setup); leave `users.name` and `users.name_confirmed_at` untouched when `trimmedRequestedName` is absent.
- **No new tables** and **no changes** to `businesses`, `business_members`, `order_status_history`, or `payments` schemas.

**State transitions**:

- `users.name_confirmed_at` moves from **Unconfirmed** (`NULL`) to **Confirmed** (non null UTC timestamp). It never returns to `NULL` once confirmed.
  - New registration (`POST /api/auth/register`) starts directly in **Confirmed**.
  - Staff invite acceptance (`POST /api/invitations/:token/accept`) starts or moves to **Confirmed** when `TeamService.accept` applies a supplied `requestedName` (new account or passwordless setup); new accounts using the email prefix fallback start in **Unconfirmed**, and existing passworded accounts keep their existing `users.name` and `name_confirmed_at` unchanged.
  - Existing accounts after migration `0013` start in **Confirmed** (`created_at`) when their saved name is valid (1 to 120 Unicode trimmed characters, no control characters or Unicode line separators) and does not match their email prefix, and stay **Unconfirmed** (`NULL`) otherwise.
  - `PATCH /api/auth/me/name` moves any account to **Confirmed** (or refreshes `name_confirmed_at` and `updated_at` if already confirmed).
- Banner visibility in `AppShell` is derived, not stored separately: defaults to `false` until live `GET /api/business/me` resolves, and is `true` only when `role === 'OWNER'` and `users.name_confirmed_at IS NULL`.

**API surface**:

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
| --- | --- | --- | --- | --- | --- |
| `/api/auth/register` | POST | `email`, `password`, `name` (`PersonNameSchema`), `businessName` (`BusinessNameSchema`) | `201 { accessToken, businessId }` + `refreshToken` cookie | public (rate limited) | `400 { error, message, fields, details }`, `409`, `429` |
| `/api/auth/me` | GET | none | `200 { user: { id, email, name, isActive, nameConfirmedAt }, businesses }` | `requireAuth` | `401`, `404` |
| `/api/auth/me/name` | PATCH | `{ name }` (`UpdateOwnNameSchema`) | `200 { name, nameConfirmedAt }` | `requireAuth` + `nameUpdateRateLimiter` | `400 { error: 'VALIDATION_ERROR', message, fields }`, `401`, `404`, `429` |
| `/api/business/me` | GET | `x-business-id` header | `200 { success, data: { ..., role, userName, userEmail, needsNameConfirmation }, message }` | `requireAuth` + `requireBusinessRole(['OWNER', 'STAFF'])` | `401`, `403`, `404` |
| `/api/invitations/:token/accept` | POST | existing fields + optional `name` (`PersonNameSchema.optional()`) | existing `200` payload | `optionalAuth` + token (spec 0009 `SignInRequiredError` for existing passworded accounts) | existing `400`, `401`, `403`, `404`, `409`, `410` |
| `/api/business/onboarding` | POST | existing fields with `name` (`BusinessNameSchema`) | existing `200` payload | `requireAuth` + `requireBusinessRole(['OWNER'])` | existing `400`, `401`, `403` |
| `/api/business/onboarding/draft` | PATCH | `{ field: 'name', value }` (`BusinessNameSchema`) or other fields | existing `200` payload | `requireAuth` + `requireBusinessRole(['OWNER'])` | existing `400`, `401`, `403` |
| `/api/business/me` | PUT | partial profile with optional `name` (`BusinessNameSchema.optional()`) | existing `200` payload | `requireAuth` + `requireBusinessRole(['OWNER'])` | existing `400`, `401`, `403` |

**Value sourcing**:

| Action | Value produced / displayed | Source |
| --- | --- | --- |
| `POST /api/auth/register` | `users.name` | Request body `name`, trimmed and validated by `PersonNameSchema` (AC-1, AC-3) |
| `POST /api/auth/register` | `users.name_confirmed_at` | Server clock `new Date()` at registration time (AC-3) |
| `POST /api/auth/register` | `businesses.name` | Request body `businessName`, trimmed and validated by `BusinessNameSchema` (AC-1, AC-3) |
| `POST /api/auth/register` (400) | `message` and `fields` | Derived from `parsed.error.issues`: first issue message for `message`, first message per `String(issue.path[0])` for `fields` (`{}` for root issues with empty path) (AC-4) |
| Migration `0013` backfill | `users.name_confirmed_at` on existing rows | `users.created_at` when raw `name` has no control characters or Unicode line separators, Unicode trimmed `name` is 1 to 120 characters, and `lower(trimmed_name) <> lower(split_part(email, '@', 1))`, else `NULL` (AC-2) |
| `POST /api/invitations/:token/accept` | `users.name_confirmed_at` | Server clock `new Date()` when `TeamService.accept` applies `requestedName` under `maySetPassword`; `NULL` for new fallback user or existing DB value when omitted or ignored for passworded accounts (AC-5) |
| `GET /api/business/me` | `data.userName`, `data.userEmail` | Live `users.name` and `users.email` for `req.user.userId` via `BusinessService.getUserIdentity` |
| `GET /api/business/me` | `data.needsNameConfirmation` | Derived on server: `req.businessRole === 'OWNER' && identity !== null && identity.nameConfirmedAt === null` (optional on `BusinessResponseSchema`, always returned by updated `GET /api/business/me`, defaulted to `false` client side when omitted) (AC-6) |
| `GET /api/auth/me` | `user.nameConfirmedAt` | `users.name_confirmed_at` formatted as ISO 8601 UTC string, or `null` when unset (AC-6) |
| `PATCH /api/auth/me/name` | Target user id | Authenticated `req.user.userId` from `requireAuth` JWT verification, never from request params or body (AC-7) |
| `PATCH /api/auth/me/name` | `users.name_confirmed_at`, `users.updated_at`, and response `name` / `nameConfirmedAt` | One server timestamp `confirmedAt = new Date()` written to both columns, plus persisted trimmed `users.name` and `confirmedAt.toISOString()` returned by `updateUserName` (AC-7) |
| `PATCH /api/auth/me/name` | Rate limit bucket key | `name-update:${req.user.userId}` (IP fallback if missing) in `nameUpdateRateLimiter` (AC-8) |
| `AppShell` confirmation banner | Displayed current saved name | `userName` from `BusinessSettingsProvider` (in memory, loaded from `GET /api/business/me`) |
| `AppShell` confirmation banner | Visibility of **Keep current name** button | Derived client side: `PersonNameSchema.safeParse(userName).success` (AC-11) |
| `AppShell` confirmation banner | Payload on **Save** or **Keep current name** click | Client trimmed `UpdateOwnNameSchema` output (on **Save**) or `userName.trim()` (on **Keep current name**) sent to `PATCH /api/auth/me/name` via `apiFetch` (AC-11) |
| `AppShell` confirmation banner | Inline error alert copy | `UpdateOwnNameSchema` issue message on client validation, server `message` on `400`/`404`/`429`, `'Your session expired. Sign in again to save your name.'` on `401`, or `'Could not save your name. Please try again.'` on network, timeout, or unexpected non 2xx responses (AC-11) |
| `AppShell` header greeting | Greeting name after save or keep | Updated in memory `userName` via `confirmActorName(response.name, targetUserId, targetBusinessId)` guarded by `getUserIdFromToken` (or `authSessionGeneration` fallback) and `requestSeq`, with `userEmail` fallback only if blank (AC-10, AC-11) |
| `/onboarding` welcome heading | Welcome target name | `businesses.name` from `GET /api/business/onboarding` (unchanged, AC-10) |
| Future orders, payments, team list, invite emails | Actor display name | Existing `users.name` reads in `order.repository.ts`, `payment.repository.ts`, and `team.repository.ts` (AC-10) |

**Key invariants**:

- One canonical control and Unicode line break pattern (`/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/`) and 1 to 120 `UTF-16` `.length` trimmed limit govern both `PersonNameSchema` and `BusinessNameSchema` in `@f-commerce/contracts`, shared by backend routes and frontend client validation so rules never drift.
- Write schemas (`RegisterSchema`, `BusinessProfileSchema`, `BusinessProfileUpdateSchema`, `DraftSaveSchema`) enforce `BusinessNameSchema`, while read DTO schemas (`BusinessResponseSchema.data.name` and `OnboardingDraftSchema.name`) stay permissive so legacy stored business names never break page reads.
- Backend services (`AuthService.register`, `AuthService.updateOwnName`) trim defensively rather than trusting callers to have run Zod first.
- `users.name_confirmed_at` is server controlled; no client payload can supply or clear `nameConfirmedAt`.
- `needsNameConfirmation` lives only in `BusinessSettingsProvider` memory state (never written to `localStorage`), defaults to `false` until a live `GET /api/business/me` arrives, and guards both `GET /api/business/me` and `confirmActorName` with `requestSeq` plus `getUserIdFromToken` (falling back to `authSessionGeneration` when non JWT) so neither out of order fetches nor a different user signing into the same business can contaminate active state.
- Historical snapshots in `order_status_history.changed_by_name`, `payments.recorded_by_name`, and `payments.voided_by_name` remain immutable records of what was recorded at the time.
- Validation failures on `POST /api/auth/register` never break existing callers reading `error` or `details`.

**Security model**:

- **Authentication and ownership**: `PATCH /api/auth/me/name` sits behind `requireAuth` and scopes its `UPDATE` strictly to `WHERE id = req.user.userId AND is_active = true`. Because no user id is accepted in the route path or body, cross user modification (IDOR, insecure direct object reference) is impossible. No `x-business-id` header is required because `users.name` is user scoped across all business memberships.
- **Invite acceptance rename protection**: `POST /api/invitations/:token/accept` preserves spec 0009's `optionalAuth` and `maySetPassword` check (`TeamService.accept`), so holding an invite token can never rename an existing passworded account.
- **Role gating of prompt**: Only active `OWNER` memberships receive `needsNameConfirmation: true` from `GET /api/business/me`, computed on the server after `requireBusinessRole(['OWNER', 'STAFF'])` verifies active membership in PostgreSQL. A staff member cannot be prompted, and an unauthenticated caller receives `401`.
- **Abuse prevention**: `nameUpdateRateLimiter` (10 requests per 15 minutes per verified `userId`) runs after `requireAuth` in `auth.controller.ts`, mirroring `uploadRateLimiter`. Registration keeps the existing `registerRateLimiter` (5 requests per hour per IP).
- **Input hygiene**: Rejecting C0 and C1 control characters plus Unicode line and paragraph separators (`\u2028`, `\u2029`) prevents header injection in outgoing invitation emails and broken multi line UI headings while permitting full Unicode names including Bengali.

**Critical test scenarios**:

- Happy path (registration): Registering via `/login` with `"  Farhana Rahman  "` and `"  Maya Traders  "` sends trimmed values, stores trimmed `users.name` and `businesses.name`, sets `users.name_confirmed_at`, skips the shell banner after onboarding, and greets `"Farhana Rahman"` in `AppShell` while `/onboarding` still greets `"Maya Traders"`, verifies **AC-1**, **AC-3**, **AC-6**, **AC-9**, **AC-10**.
- Validation and error mapping: Submitting blank, whitespace only (`"   "`, `"\u00A0"`), 121 character, newline (`"Maya\nAdmin"`), or Unicode line separator (`"Maya\u2028Admin"`) owner or business names to `POST /api/auth/register` returns `400` with `error`, `message`, `fields` (`{}` for root errors), and `details` and writes zero DB rows; `/login` blocks invalid submits client side, focuses the first invalid field, maps server `400` `fields` inline (showing any unmapped messages in the top alert), and clears errors plus `password` while keeping `email`, `businessName`, and `name` on mode switch, verifies **AC-1**, **AC-3**, **AC-4**, **AC-9**, **AC-12**.
- Migration backfill: Running migration `0013` over seeded users leaves `name_confirmed_at = NULL` for `name = 'maya'` with `email = 'Maya@shop.com'`, for Unicode whitespace only `name = '\u00A0\t'`, for a 121 character name, and for a name containing `\n` or `\u2028`, while setting `name_confirmed_at = created_at` for valid `name = 'Maya Rahman'` with `email = 'maya@shop.com'`, and re running the update is idempotent, verifies **AC-2**.
- Existing owner banner flow (Save and Keep): Unconfirmed `OWNER` sees `needsNameConfirmation: true` from `GET /api/business/me` and the `AppShell` banner with an empty input and **Keep current name** button; clicking **Save** with `"ফারহানা রহমান"` calls `PATCH /api/auth/me/name`, updates the header greeting immediately, hides the banner across reloads, and leaves prior `order_status_history` and `payments` snapshots unchanged; clicking **Keep current name** confirms via the same endpoint; blank or invalid saved name hides **Keep current name**, verifies **AC-6**, **AC-7**, **AC-10**, **AC-11**.
- Banner error handling, out of order fetches, and session switch guard: When `PATCH /api/auth/me/name` returns `400`, `401` (refresh unavailable), `404`, `429`, `500`, unexpected status, or network error, the banner keeps typed input, re enables controls, and announces the error in `role="alert"` (`401` with rejected refresh returns to `/login` via `apiFetch`); if user A signs out and user B signs into the same business while A's `PATCH` is in flight, A's response is dropped; if user A switches businesses while `PATCH` is in flight, the new business updates or refreshes cleanly without stale banner state; an older `GET /api/business/me` resolving after `confirmActorName` cannot flip the banner back on, verifies **AC-7**, **AC-8**, **AC-11**, **AC-12**.
- Staff invite alignment and role separation: New or passwordless invitee accepting with a valid `name` gets `users.name_confirmed_at` set; new invitee accepting without `name` (prefix fallback) stays `NULL`; existing signed in passworded user accepting a second invite keeps their existing `users.name` and `users.name_confirmed_at` unchanged; active `STAFF` always receives `needsNameConfirmation: false` and never sees the banner, verifies **AC-1**, **AC-5**, **AC-6**.
- Auth, IDOR, and rate limit: `PATCH /api/auth/me/name` rejects unauthenticated requests with `401`, rejects inactive users with `404`, ignores any `userId` field in the JSON body so only `req.user.userId` changes, writes the same `confirmedAt` timestamp to `name_confirmed_at` and `updated_at`, and returns `429 RATE_LIMITED` on the 11th request within 15 minutes for the same user while another user's bucket stays unaffected, verifies **AC-7**, **AC-8**.
- Business name alignment and permissive reads: `POST /api/business/onboarding`, `PATCH /api/business/onboarding/draft` (`field: 'name'`), and `PUT /api/business/me` trim business names and reject whitespace only, over 120 character, or control/line separator values, while `GET /api/business/me` and `GET /api/business/onboarding` (`BusinessResponseSchema` and `OnboardingDraftSchema`) still read legacy stored names safely, verifies **AC-1**.

## Migration plan

**Strategy**: Single online deploy with an additive nullable column and an idempotent backfill inside Drizzle migration `0013`.

**Phases**:

1. Run migration `0013` before starting the updated backend instances: PostgreSQL adds nullable `users.name_confirmed_at` as an instant metadata change (no table rewrite), then updates existing `users` rows where `name_confirmed_at IS NULL` and the stored name is valid (1 to 120 Unicode trimmed characters, no control characters or Unicode line separators) and does not match the email prefix to `created_at`. Because pre launch `users` row count is small (dozens to low hundreds), the single `UPDATE` completes in milliseconds without meaningful lock contention (if ever run on a large table later, batch by primary key).
2. Roll out the updated backend (`POST /api/auth/register`, `GET /api/auth/me`, `PATCH /api/auth/me/name`, `GET /api/business/me`, invite acceptance, and aligned business name schemas) followed by the updated frontend (`/login` and `AppShell` banner). Because `RegisterSchema` validation responses keep `error` and `details`, `needsNameConfirmation` is optional on `BusinessResponseSchema`, and the frontend parses an omitted `needsNameConfirmation` as `false`, mixed versions during a rolling deploy stay compatible.

**Rollback**: Revert frontend and backend releases first. Leave `users.name_confirmed_at` in place (older backend versions ignore the extra column safely), or drop the column in a follow up down migration only if you intentionally want to discard confirmation timestamps.

**Risks**:

- An existing owner whose real single word name happens to match their email local part (for example `farhana` for `farhana@shop.com`), or whose legacy stored name exceeds 120 characters or contains a control character, will have `name_confirmed_at = NULL` after backfill. Mitigation: the banner is non blocking, offers one click **Keep current name** when the saved name is valid, and lets the owner replace any invalid legacy name immediately.
- An existing business whose stored `businesses.name` contains a control character or exceeds 120 characters will need to fix the name the next time they save business settings. Mitigation: read DTOs (`BusinessResponseSchema.data.name` and `OnboardingDraftSchema.name`) stay permissive `z.string()` so `GET /api/business/me` and `GET /api/business/onboarding` never fail on legacy rows.

## Build plan

Ordered in Tracer Bullet vertical slices (following root `AGENTS.md` and `docs/scope/scope.md`): first ship the core registration path end to end (contracts, schema and migration, register route, `/login` form), then add the existing owner confirmation thread end to end (invite alignment, read endpoints, `PATCH /api/auth/me/name` with rate limiting, `BusinessSettingsProvider` and `AppShell` banner), then lock automated verification across layers.

1. **Shared name contracts**: Add `PersonNameSchema`, `BusinessNameSchema`, and `UpdateOwnNameSchema` in `@f-commerce/contracts` (blocking `/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/`, deterministic Zod chain order); wire them into write schemas (`RegisterSchema`, `InviteAcceptSchema`, `BusinessProfileSchema`, `BusinessProfileUpdateSchema`, and `DraftSaveSchema` for `field: 'name'`) while keeping read DTOs (`BusinessResponseSchema.data.name` and `OnboardingDraftSchema.name`) permissive, and add optional `needsNameConfirmation` to `BusinessResponseSchema`, with contract unit tests, satisfies **AC-1**, **AC-6**.
2. **Database schema and migration `0013`**: Add nullable `nameConfirmedAt` to `users` in Drizzle schema, generate migration `0013` with the Unicode aware idempotent backfill SQL, and update `User`, `IAuthRepository`, and `DrizzleAuthRepository` (`toUser`, `createUser`, `updateUser`, `updateUserName` writing `confirmedAt` to both `name_confirmed_at` and `updated_at`), satisfies **AC-2**, **AC-3**, **AC-7**.
3. **Registration backend slice**: Update `AuthService.register` to trim `name` and `businessName` defensively and set `nameConfirmedAt = new Date()`, and update `POST /api/auth/register` in `auth.controller.ts` to include `message` and `fields` (`{}` on root issues) alongside `error` and `details` on `400`, with route and unit tests, satisfies **AC-1**, **AC-3**, **AC-4**.
4. **Registration frontend slice**: Update `frontend/src/app/login/page.tsx` to render `Business name`, `Your name`, `Email`, and `Password`, drop the email prefix derivation, add `noValidate` client validation using `RegisterSchema` and `LoginSchema`, map inline and server `400` `fields` errors via `Field` (surfacing any unmapped messages in the top alert), focus the first invalid field, and clear errors plus `password` while keeping `email`, `businessName`, and `name` on mode switch, with component tests, satisfies **AC-9**, **AC-10**, **AC-12**.
5. **Invite alignment and identity read endpoints**: Update `DrizzleTeamRepository.acceptInvitation` to set `users.name_confirmed_at` only when `TeamService.accept` passes `requestedName` (preserving spec 0009's `maySetPassword` guard for existing passworded accounts), expose `nameConfirmedAt` in `AuthService.getProfile` (`GET /api/auth/me`), and expose `needsNameConfirmation` in `BusinessService.getUserIdentity` and `GET /api/business/me` (true only for active `OWNER` with `nameConfirmedAt === null`), satisfies **AC-5**, **AC-6**, **AC-10**.
6. **Self service name confirmation endpoint and rate limiter**: Add `nameUpdateRateLimiter` (10 per 15 minutes per `userId`) in `rate-limit.middleware.ts`, add `AuthService.updateOwnName`, and mount `PATCH /api/auth/me/name` behind `requireAuth` and `nameUpdateRateLimiter` in `auth.controller.ts`, with PostgreSQL integration and rate limit tests, satisfies **AC-7**, **AC-8**.
7. **Existing owner banner in `AppShell`**: Extend `BusinessSettingsProvider` with in memory `needsNameConfirmation` (default `false`), `requestSeq` fetch ordering, `getUserIdFromToken` (and `authSessionGeneration` fallback) session guard, cross business reconciliation, and `confirmActorName(name, targetUserId, targetBusinessId)`; build the accessible non blocking confirmation banner in `AppShell` using `apiFetch` (empty input, client trimmed **Save**, conditional **Keep current name**, busy states, catch all error handling across `400`/`401`/`404`/`429`/`5xx`/network, immediate greeting refresh), and add frontend component and Playwright end to end tests covering both new registration and existing owner confirmation, satisfies **AC-10**, **AC-11**, **AC-12**.

## Consequences

**Positive**:

- New business owners enter their real name once at sign up, so the header greeting, team list, invite emails, and future activity logs show a real person instead of an email prefix.
- One shared validation boundary in `@f-commerce/contracts` stops whitespace only, overlong, or control character names across registration, staff invites, self service confirmation, and business profile writes.
- Existing unconfirmed owners get a clear, non blocking way to fix legacy prefix names without delaying launch or building a full profile settings section early.
- `PATCH /api/auth/me/name` is already clean, authenticated, and rate limited for the post launch User profile settings feature to reuse directly.

**Negative / tradeoffs**:

- Existing owners whose real single word name matches their email prefix see the confirmation banner once and must click **Keep current name** to dismiss it.
- Adds one nullable column (`users.name_confirmed_at`) and one UI banner component inside `AppShell` that will remain lightly used once pre launch accounts confirm their names (though it still covers future unconfirmed owners if any ever arise).
- Existing historical snapshots in `order_status_history` and `payments` retain the email prefix name recorded before the owner confirmed their real name.

**Neutral**:

- Requires running Drizzle migration `0013` (additive nullable column plus small `users` backfill) during deploy.
- Introduces no new environment variables, external services, or database tables.

## Follow-up

- [ ] Reuse `PATCH /api/auth/me/name` when designing and building the post launch **User profile settings** feature (`docs/scope/scope.md` Deferred) so owners and staff can edit their display name at any time.
- [ ] Keep the P2 cleanup item in `docs/follow-ups.md` (dropping the redundant case sensitive `users.email` unique constraint) out of migration `0013` unless you choose to batch it separately, so migration `0013` stays focused and trivial to verify.
