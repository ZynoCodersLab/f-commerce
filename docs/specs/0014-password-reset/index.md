# 0014. Self serve password reset by emailed single use link

**Date**: 2026-12-07
**Status**: Accepted

## Summary

A seller who forgets their password can ask for a reset link from the sign in screen, open it from their email, and choose a new password. The link works once, lasts one hour, and only the newest one works. Saving the new password ends every other session (refresh tokens are revoked), sends a "your password was changed" email, and sends the person back to sign in. The API answers the same way for every address, so nobody can use this screen to learn which emails have accounts.

## Requirements

**User stories**:

- As an owner or staff member who forgot my password, I want to get a reset link by email so that I can get back into my account without asking anyone.
- As an account holder, I want to be told when my password changes and where the request came from so that I notice if it was not me.
- As the business, I want the reset screen to reveal nothing about which emails have accounts so that it cannot be used to collect them.

**Acceptance criteria**:

- **AC-1**: The sign in mode of `/login` shows a "Forgot password?" link under the password field that opens `/forgot-password`. That page has one email field and a "Send reset link" button.
- **AC-2**: `POST /api/auth/password-reset/request` answers `202` with the same body and headers for every valid email address, whether it belongs to an eligible account, an ineligible account, or no account. The request handler never reads the `users` table; it only queues a job, so its timing does not depend on whether the account exists.
- **AC-3**: Only an eligible account gets an email: a `users` row matched on `lower(email)` (after `normaliseEmail`) with `is_active = true` and a non null `password_hash`. An unknown address, an inactive account, or an account with no password (an invited or OAuth only account) gets no email of any kind.
- **AC-4**: The reset email links to `<APP_ORIGIN>/reset-password#<token>`, where the token is 32 random bytes in base64url. Only its SHA 256 hash is stored, and the raw token never appears in a log, an error, or an API response. The email shows when the link expires, when it was requested, the device (for example "Chrome on Android"), and the IP address. Times are shown in the timezone of the account's first active business, falling back to `Asia/Dhaka`. It ends with "If you did not ask for this, ignore this email; your password will not change."
- **AC-5**: A link stops working 60 minutes after it is issued.
- **AC-6**: Issuing a new link revokes every earlier unused link for that account. The database allows at most one live link per account.
- **AC-7**: `/reset-password` reads the token from the URL fragment, removes it from the address bar with `history.replaceState`, and checks it with `POST /api/auth/password-reset/verify`. A live link shows "Choose a new password for `<full email>`" with one password field and a show or hide toggle. An unknown, expired, used, or replaced link, or a missing token, shows one generic message, "This link is no longer valid", with a "Request a new link" button that opens `/forgot-password`.
- **AC-8**: `POST /api/auth/password-reset/confirm` with a live token and a valid password does all of this in one transaction: saves the new bcrypt hash, marks the link used, and revokes every refresh token of the account. After that, any `POST /api/auth/refresh` with an earlier refresh cookie answers `401`, including a refresh that was already running while the reset committed. A link works once; a second or concurrent confirm with the same token answers `400 RESET_LINK_INVALID`.
- **AC-9**: After a successful confirm, no session is issued. The page goes to `/login?reset=success`, which shows "Password updated. Sign in with your new password." The old password then fails at `/api/auth/login` and the new one works.
- **AC-10**: After a successful confirm, the account gets a "Your F Commerce password was changed" email with the time, device, and IP of the confirm request (same timezone rule as AC-4). If that email cannot be queued, the reset still succeeds and the failure is logged.
- **AC-11**: Rate limits answer `429 RATE_LIMITED` the same way for any address. Request: 5 per 15 minutes per IP and 3 per hour per normalised email. Verify and confirm share one bucket: 10 per 15 minutes per IP.
- **AC-12**: If the queue cannot accept the job within the bounded wait, the request answers `503 PASSWORD_RESET_UNAVAILABLE` for every address, any job Redis accepts after the timeout is removed, and `/forgot-password` shows "We could not send the email right now. Try again in a minute."
- **AC-13**: After a `202`, `/forgot-password` shows a "Check your email" state with the address typed, a line saying the link lasts 1 hour, a "Send again" button that unlocks 60 seconds after each send, and a link back to sign in. A `429` or `503` on "Send again" shows its message in that state.
- **AC-14**: The worker retries a failed send up to 4 attempts (1, 2, then 4 minute backoff). A retry reuses the same link and the same Resend idempotency key, so a lost response never produces a second email or a dead first link. A job whose link was used, revoked, or expired sends nothing. A permanent provider error ends the job at once.
- **AC-15**: Every reset API response, including `429` and `503`, sends `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex`. The `/forgot-password` and `/reset-password` pages send `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex, nofollow` as HTTP headers from `next.config.ts`.
- **AC-16**: The backend logs one JSON line (see Logging below) for each of `password_reset.requested`, `password_reset.skipped` (with reason `NO_ACCOUNT`, `INACTIVE`, or `NO_PASSWORD`), `password_reset.sent`, `password_reset.send_failed`, `password_reset.rejected` (on an invalid verify or confirm), and `password_reset.completed`. Events carry the user id when known and never the email, the token, or its hash.
- **AC-17**: All three screens meet WCAG AA: labelled fields, errors announced in `role="alert"` and tied to their field, focus moved to the first error or the new state heading, a toggle named "Show password" or "Hide password" with `aria-pressed`, full keyboard use, and both themes at 375px and 1280px.
- **AC-18**: One `NewPasswordSchema` in `@f-commerce/contracts` (8 to 128 characters) validates the new password on reset, invite accept, and registration. Registration gains the 128 character maximum it lacks today.

## Decision

**Chosen option**: Option 1: Queue first reset with hashed single use links issued by the worker

The API only validates and queues the request; the existing BullMQ worker looks up the account, issues a hashed single use link in a new `password_reset_tokens` table, and sends it through Resend. Confirming the link swaps the password and revokes every refresh token in one transaction.

**Implementation skills**: `resend` (`resend/resend-skills`, `.agents/skills/resend/`) · `email-best-practices` (`resend/email-best-practices`, `.agents/skills/email-best-practices/`) · `bullmq-specialist` (`sickn33/agentic-awesome-skills`, `.agents/skills/bullmq-specialist/`) · `web-design-guidelines` (`vercel-labs/agent-skills`, `.agents/skills/web-design-guidelines/`) · `lucide-icons` (`aksuharun/skills`, `.agents/skills/lucide-icons/`)

## Rationale

Reasoning and options: see [rationale.md](./rationale.md).

## Feature design

**Data model sketch**:

New table `password_reset_tokens` (one row per issued link; `users` 1 to many `password_reset_tokens`):

| Column               | Type          | Null     | Notes                                                                       |
| -------------------- | ------------- | -------- | --------------------------------------------------------------------------- |
| `id`                 | `uuid`        | not null | Primary key, `defaultRandom()`                                              |
| `user_id`            | `uuid`        | not null | FK `users.id`, `on delete cascade`                                          |
| `token_hash`         | `text`        | not null | SHA 256 hex of the raw token; unique `password_reset_tokens_token_hash_unq` |
| `expires_at`         | `timestamptz` | not null | Issue time plus 60 minutes                                                  |
| `used_at`            | `timestamptz` | null     | Set once by a successful confirm                                            |
| `revoked_at`         | `timestamptz` | null     | Set when a newer link replaces this one                                     |
| `request_ip`         | `text`        | null     | `req.ip` of the request, with an IPv4 mapped `::ffff:` prefix stripped      |
| `request_user_agent` | `text`        | null     | `User-Agent` header cut to 512 characters                                   |
| `requested_at`       | `timestamptz` | not null | `defaultNow()`; request timestamp used to ignore stale queued jobs          |
| `created_at`         | `timestamptz` | not null | `defaultNow()`                                                              |

Indexes and constraints:

- `password_reset_tokens_user_live_unq`: unique partial index on `(user_id)` where `used_at is null and revoked_at is null` (one live link per account, AC-6).
- `password_reset_tokens_one_end_chk`: check `used_at is null or revoked_at is null` (a link ends once, one way).
- `password_reset_tokens_created_at_idx` on `created_at`, for the deferred cleanup sweep.
- `password_reset_tokens_user_requested_at_idx` on `(user_id, requested_at)`, to fence stale queued jobs quickly.
- `refresh_tokens_user_live_idx`: partial index on `refresh_tokens(user_id)` where `revoked = false`, speeding up bulk session revocation on confirm.

No change to `users`. Three migrations, generated by `db:generate` (`0014_password_reset_tokens.sql`, `0015_refresh_tokens_user_live_idx.sql`, and `0016_marvelous_glorian.sql`).

**State transitions** (per link): `LIVE` (both end columns null and now is before `expires_at`) → `USED` (confirm sets `used_at`) or `REVOKED` (a newer link sets `revoked_at`). `EXPIRED` is derived from `expires_at`, never written. `USED` and `REVOKED` are terminal. An expired row still holds the live slot in the partial index until the next issue revokes it.

**Flows**:

1. **Request** (API): IP limiter, then email limiter, then `PasswordResetRequestSchema`. Queue a `RESET_LINK` job `{ email, requestIp, requestUserAgent, requestedAt }` with a random `jobId` (`password-reset-<uuid>`, never keyed by email) using a fail closed delayed staging protocol inside a bounded 2 second budget (`ENQUEUE_TIMEOUT_MS`):
   - Call `redis.time()` in parallel with `queue.add(...)` delayed by `RESET_LINK_STAGING_DELAY_MS` (10 seconds).
   - Once both return inside `2_000 - APPROVAL_REPLY_BUFFER_MS` (250ms reply buffer), compute `redisApprovalDeadlineMs` on Redis's own clock from the remaining cutoff budget and run `APPROVE_RESET_JOB_LUA`. The Lua script atomically checks Redis `TIME <= redisApprovalDeadlineMs` and only then writes `password-reset:approved:<jobId>` with a 2 hour TTL (`APPROVED_RESET_JOB_TTL_SECONDS`).
   - Only when both steps confirm within the 2 second budget does the producer fire a best effort `job.promote()` (logging any failure without failing the request) and answer `202 { message }`.
   - When enqueue, `TIME`, or approval fails or misses the deadline (or arrives late after the budget), Redis either rejects the write atomically inside `APPROVE_RESET_JOB_LUA` or fallback `DEL` plus `job.remove()` runs with cleanup warnings logged, and the API answers `503`.
2. **Issue and send** (worker, `RESET_LINK` job). `processPasswordResetJob` lives in the application layer, takes injected deps, and never imports BullMQ. `worker.ts` injects `saveIssuedToken(tokenId, token)` (calling `job.updateData`) and `isJobApproved(jobId)` (checking `EXISTS password-reset:approved:<jobId>`).
   - Before checking eligibility or issuing a token, call `isJobApproved(jobId)`. If unapproved, return `IGNORED` (`UNAPPROVED`) so an unapproved or late `503` job never touches the database or email provider.
   - When the job data has no `tokenId` (branch on that, never on the attempt number): find the user by `lower(email)`; if not eligible, log `skipped` and finish. Otherwise, in one transaction: lock the `users` row `FOR UPDATE`, re check eligibility on the locked row, check for any existing `password_reset_tokens` row for that user with `requested_at > job.requestedAt` (returning `STALE`, worker outcome `IGNORED` with reason `STALE_REQUEST`, so an older job never revokes a newer link), set `revoked_at = now()` on earlier live rows, and insert the new row with `requested_at`. Then call `saveIssuedToken`.
   - Every attempt: re read the row by `tokenId`. If it is not live, finish as stale. Re check `isJobApproved(jobId)` right before `sendResetLink` (returning `IGNORED` if unapproved). Otherwise build the email and send with idempotency key `password-reset-<tokenId>`.
   - A crash between insert and `saveIssuedToken` leaves no `tokenId` in the job, so the retry issues a fresh link, which revokes the orphan.
3. **Verify** (API): hash the token, read the row joined to its user. Answer `200` only when the link is live, the user is active, and the user has a password.
4. **Confirm** (API):
   - Validate the body, then do the same read only check as verify. Hash the password with bcrypt at cost 10 outside the transaction.
   - In one transaction: lock `users` `FOR UPDATE` and re check `is_active = true AND password_hash IS NOT NULL` on the locked row (false means `RESET_LINK_INVALID`, so an account deactivated during hashing is never changed). Then run `UPDATE password_reset_tokens SET used_at = now() WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now() RETURNING id` (zero rows means `RESET_LINK_INVALID`), set `password_hash` and `updated_at`, and run `UPDATE refresh_tokens SET revoked = true WHERE user_id = $1 AND revoked = false`.
   - After commit: `res.clearCookie('refreshToken', refreshCookieOptions)`, then queue a `PASSWORD_CHANGED` job `{ userId, tokenId, changedAt, ip, userAgent }` with `jobId` `password-changed-<tokenId>`, the same 2 second bounded wait (a timeout is logged and never fails the confirm, and a late job is kept because it is deduplicated by `jobId`), 4 attempts with the 1, 2, 4 minute backoff, and idempotency key `password-changed-<tokenId>`.
5. **Refresh and login serialisation** (`AuthService.refresh` and `AuthService.login`):
   - `AuthService.refresh` runs in one transaction: lock the `users` row `FOR SHARE` (refreshes and logins do not block each other, but they wait for a confirm's `FOR UPDATE` and confirm waits for them), revoke the presented token with a conditional `UPDATE ... WHERE token = $1 AND revoked = false RETURNING`, check the user is active, and insert the new refresh token before commit.
   - `AuthService.login` runs `bcrypt.compare` before calling `createLoginRefreshToken`, which runs in one transaction: lock the `users` row `FOR SHARE`, confirm `password_hash` still equals the hash just checked by bcrypt (rejecting with `401 Invalid credentials` if a confirm committed during hashing), read active memberships, and insert the new refresh token before commit.
   - Either flow losing to confirm sees the changed state and answers `401`; confirm winning later commits its password swap and bulk revokes every live refresh token of the user (AC-8).

**Lock order**: issue, confirm, refresh, and login all lock `users` first (issue and confirm `FOR UPDATE`; refresh and login `FOR SHARE`), then `password_reset_tokens` or `refresh_tokens`, so none of them can deadlock with another.

**API surface** (all public, no bearer; mounted under the existing `/api/auth` router):

| Endpoint                           | Method | Key inputs                                      | Key outputs                                                               | Auth | Key errors                                                                                      |
| ---------------------------------- | ------ | ----------------------------------------------- | ------------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------- |
| `/api/auth/password-reset/request` | POST   | `email: string` (req)                           | `202 { message: "If an account exists for this email, we sent a link." }` | none | `400 VALIDATION_ERROR` (bad email shape), `429 RATE_LIMITED`, `503 PASSWORD_RESET_UNAVAILABLE`  |
| `/api/auth/password-reset/verify`  | POST   | `token: string` (req)                           | `200 { email, expiresAt }`                                                | none | `400 RESET_LINK_INVALID` (any bad, missing, malformed, expired, used, or replaced token), `429` |
| `/api/auth/password-reset/confirm` | POST   | `token: string` (req), `password: string` (req) | `200 { success: true }`, clears `refreshToken` cookie                     | none | `400 VALIDATION_ERROR` with `fields.password`, `400 RESET_LINK_INVALID`, `429`                  |

Validation runs first, so a bad password answers `VALIDATION_ERROR` before the token is checked. A token that is not 43 base64url characters answers `RESET_LINK_INVALID`, never a field error.

Every error body uses the `{ error, message, fields? }` shape of `PATCH /api/auth/me/name`:

| Status | `error`                      | `message`                                                               |
| ------ | ---------------------------- | ----------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`           | First issue message; `fields` maps `email` or `password` to its message |
| 400    | `RESET_LINK_INVALID`         | `This link is no longer valid.`                                         |
| 429    | `RATE_LIMITED`               | `Too many attempts. Try again later.`                                   |
| 503    | `PASSWORD_RESET_UNAVAILABLE` | `We could not send the email right now. Try again in a minute.`         |

**Rate limiters** (new file `password-reset-rate-limit.middleware.ts`, on the shared `RedisRateLimitStore` with its in process fallback, mounted in `server.ts` before `authRouter` like the login limiters; its `429` handler sets the three AC-15 headers, as `invite-rate-limit.middleware.ts` does):

- `password-reset-request-ip`: 5 per 15 minutes, key `ip:<ipKeyGenerator(req.ip)>`.
- `password-reset-request-email`: 3 per 60 minutes, key `email:<sha256(normaliseEmail(body.email))>`, with `skip: (req) => typeof req.body?.email !== 'string'` (the body is parsed by then because `express.json()` runs first).
- `password-reset-token-ip`: 10 per 15 minutes shared by verify and confirm, key `ip:<ipKeyGenerator(req.ip)>`.
- All three count every request (`skipSuccessfulRequests: false`). The existing `globalRateLimiter` still applies, and `RATE_LIMIT_DISABLED` behaves as it does for the other limiters.
- A reset router level middleware sets the three AC-15 headers on every reset response, including `503` and `500`.

**Contracts** (`packages/contracts/src/auth.ts`): `NewPasswordSchema` (`z.string().min(8, 'Password must be at least 8 characters').max(128, 'Password must be at most 128 characters')`), `PasswordResetRequestSchema` (`email` through the existing email normaliser), `PasswordResetVerifySchema`, `PasswordResetConfirmSchema`, the `PasswordResetVerifyResponse` type, and `PASSWORD_RESET_TTL_MINUTES = 60`. `RegisterSchema` and `InviteAcceptSchema` switch their `password` to `NewPasswordSchema`; invite accept keeps it optional.

**Backend placement**:

- **Domain**: `password-reset-token.ts` (generate, hash, `hashesMatch`, `buildPasswordResetUrl`, TTL) and `user-agent.ts` (`describeDevice`).
- **Repository**: an `IPasswordResetRepository` port and its `DrizzlePasswordResetRepository`, plus `findPrimaryTimeZone(userId)`.
- **Application**: `PasswordResetService` (verify, confirm), `password-reset-job.ts` (job types, attempts), and `password-reset-worker.ts` (`processPasswordResetJob` with injected deps, like `invite-worker.ts`). The email port gains `PasswordResetEmailContent` and `PasswordChangedEmailContent`.
- **Infrastructure**: `password-reset-queue.ts` (queue `password-reset-email`, jobs `send-reset-link` and `send-password-changed`, `removeOnComplete` and `removeOnFail` true), the email builders in `password-reset-email.ts`, and `sendPasswordResetEmail` and `sendPasswordChangedEmail` in `resend-email.service.ts`.
- **Process**: `worker.ts` starts a second `Worker` (concurrency 4) and closes it on shutdown alongside the invite worker.

**Emails** (builders in `password-reset-email.ts`, inline styles and HTML escaping like `invite-email.ts`, each with a plain text and an HTML part, sent from `EMAIL_FROM` with `EMAIL_REPLY_TO`):

- **Time format**: `formatInTimeZone(date, zone)` gives "7 December 2026 at 14:05 (Asia/Dhaka)", using `Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone })`.
- **Reset link email**: subject `Reset your F Commerce password`. Body: "Someone asked to reset the password for your F Commerce account.", a "Choose a new password" button and the raw link below it, "This link works once and expires on `<expiry>`.", "Requested from `<device>`, IP `<ip>`, on `<requested time>`.", "If you did not ask for this, ignore this email; your password will not change.", signed "F Commerce Order desk".
- **Password changed email**: subject `Your F Commerce password was changed`. Body: "The password for your F Commerce account was changed on `<changed time>` from `<device>`, IP `<ip>`.", "Every other signed in device has been signed out.", "If this was not you, reset your password now at `<APP_ORIGIN>/forgot-password` and tell the business owner.", signed "F Commerce Order desk".
- **`describeDevice(ua)`**: first matching browser in order Edge (`Edg/`), Opera (`OPR/`), Samsung Internet (`SamsungBrowser/`), Firefox (`Firefox/` or `FxiOS/`), Chrome (`Chrome/` or `CriOS/`), Safari (`Safari/`); first matching OS in order iOS (`iPhone` or `iPad`), Android, ChromeOS (`CrOS`), Windows, macOS (`Mac OS X`), Linux. Gives "`<browser>` on `<os>`", the single name when only one matches, and "an unknown device" when neither matches or the value is null.

**Screens and copy**:

- `/login` (sign in mode only): a "Forgot password?" text link under the password field. With `?reset=success`, a success `FormMessage` reads "Password updated. Sign in with your new password."; switching to Register hides it.
- `/forgot-password`: heading "Reset your password", an `Email` field (`autoComplete="email"`), a "Send reset link" button, and a "Back to sign in" link. After `202`, heading "Check your email", text "If an account exists for `<email>`, we sent a link to reset the password. The link works for 1 hour.", a "Send again" button disabled with a countdown ("Send again in 42s") for 60 seconds after each send, and "Back to sign in".
- `/reset-password`: while checking, "Checking your link...". When live, heading "Choose a new password", text "for `<email>`", a `New password` field (`autoComplete="new-password"`, hint "8 to 128 characters"), a show or hide toggle, and a "Save new password" button ("Saving..." while busy). When invalid, heading "This link is no longer valid", text "Reset links work once and expire after 1 hour.", and a "Request a new link" button. A confirm that returns `RESET_LINK_INVALID` switches to the invalid view.
- Errors on both screens show in the top `FormMessage` alert (`role="alert"`): the `429` and `503` messages from the table above, and "Something went wrong. Check your connection and try again." for a network failure, a timeout, or a `500`. Field errors show inline on their field.

**Frontend placement**: `src/app/forgot-password/page.tsx`, `src/app/reset-password/page.tsx`, the link and the `?reset=success` message in `src/app/login/page.tsx`, and a small `src/lib/password-reset-client.ts`, built from `src/components/ui/primitives.tsx` with `Eye` and `EyeOff` from `lucide-react`.

- Both pages call `useRequireAuth` with `redirectAuthenticated: false`, as `/invite/[token]` does, so a signed in person can still reset.
- Calls use `fetchWithTimeout`, never `apiFetch`, so no stale bearer token or `x-business-id` is sent and no refresh is attempted.
- `/reset-password` reads `location.hash` once into a `useRef` guarded by an "already read" flag (React Strict Mode runs effects twice in development), then calls `history.replaceState` to drop the fragment.
- On a successful confirm the client clears its stored session, then `router.replace('/login?reset=success')`.
- `next.config.ts` `headers()` gains `/forgot-password` and `/reset-password` rules after the global rule (a later rule wins for the same key, as the `/invite/:path*` rule relies on): `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`.

**Logging**: a `logPasswordResetEvent(event, fields)` helper writes `console.info(JSON.stringify({ event, at, ...fields }))` (`console.warn` for `send_failed`). Allowed fields only: `userId`, `tokenId`, `reason`, `endpoint` (`verify` or `confirm`), `attempt`, `errorCode`. `send_failed` is logged on every failed attempt with `attempt` and the sanitised `errorCode`. `worker.ts`'s `failed` listener for this queue logs the job id and error message only, never `job.data`.

**Value sourcing**:

| Action                   | Value produced / displayed        | Source                                                                                                                                                                                                                               |
| ------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| request                  | Normalised email                  | Body `email` through `normaliseEmail`                                                                                                                                                                                                |
| request                  | Request IP                        | `req.ip` with `trust proxy = 1`, `::ffff:` stripped; the same proxy contract every existing IP limiter relies on (the Next.js rewrite and host proxy set `X-Forwarded-For`)                                                          |
| request                  | Request user agent                | `User-Agent` header, cut to 512 characters, null when absent                                                                                                                                                                         |
| request                  | Requested at                      | Server clock when the job is queued                                                                                                                                                                                                  |
| request limiter          | Email rate limit key              | SHA 256 of the normalised email, so Redis never holds a plain address; skipped when `body.email` is not a string                                                                                                                     |
| issue (worker)           | Eligibility                       | `users.is_active` and `users.password_hash` of the row matched on `lower(email)`                                                                                                                                                     |
| issue (worker)           | Raw token, `token_hash`           | `randomBytes(32)` base64url; SHA 256 hex                                                                                                                                                                                             |
| issue (worker)           | `expires_at`                      | Database `now()` at insert plus `PASSWORD_RESET_TTL_MINUTES`                                                                                                                                                                         |
| reset email              | Link                              | `APP_ORIGIN` (trailing slashes removed) + `/reset-password#` + raw token from job data                                                                                                                                               |
| reset email              | Recipient                         | `users.email` of the matched row                                                                                                                                                                                                     |
| reset and changed emails | Display timezone                  | `findPrimaryTimeZone`: the `businesses.timezone` of the user's `ACTIVE` `business_members` row with the earliest `created_at`, then `id`; invalid or none falls back to `DEFAULT_TIME_ZONE` (`Asia/Dhaka`) through `isValidTimeZone` |
| reset email              | Requested time                    | Job `requestedAt`, formatted in the display timezone with the zone name                                                                                                                                                              |
| reset email              | Expiry time                       | `password_reset_tokens.expires_at`, same format                                                                                                                                                                                      |
| reset email              | Device, IP                        | `describeDevice(request_user_agent)` (browser family on OS family, else "an unknown device"); `request_ip`, else "an unknown IP address"                                                                                             |
| verify                   | `email`, `expiresAt`              | `users.email` and `password_reset_tokens.expires_at` of the live row                                                                                                                                                                 |
| confirm                  | New `password_hash`               | bcrypt cost 10 of body `password` (matches registration)                                                                                                                                                                             |
| confirm                  | `used_at`, refresh revocation     | Database `now()`; every `refresh_tokens` row of `user_id` where `revoked = false`                                                                                                                                                    |
| changed email            | Changed at, device, IP, recipient | Server clock at commit; confirm request `User-Agent` and `req.ip`; `users.email`                                                                                                                                                     |
| check email state        | Address shown, "1 hour", cooldown | Client state of the typed email; `PASSWORD_RESET_TTL_MINUTES` from contracts; a 60 second frontend constant                                                                                                                          |
| login message            | "Password updated" banner         | The `reset=success` query parameter                                                                                                                                                                                                  |

**Key invariants**:

- At most one live link per account (partial unique index), and every issue revokes the earlier live rows in the same transaction.
- A link ends once: `used_at` and `revoked_at` are never both set; confirm only sets `used_at` through the conditional update.
- The raw token exists only in the email, in the worker job while it is pending (deleted when the job settles), and in browser memory on the reset page. It never reaches a log, an error message, a URL path or query, or the database.
- The request handler's work never depends on whether the account exists.
- A password change and the revocation of every refresh token commit together or not at all.
- A refresh token mints a new session only if this exact call revoked it, and refresh holds a `FOR SHARE` lock on the user until its new token is committed.
- Password login checks `password_hash` again under a `FOR SHARE` user lock inside `createLoginRefreshToken` before minting a refresh session.
- Issue, confirm, refresh, and login lock `users` before any token table.
- A `RESET_LINK` job sends an email or issues a token only when Redis atomically approved `password-reset:approved:<jobId>` before the request deadline (`APPROVE_RESET_JOB_LUA`).

**Security model**:

- All three endpoints are public and work at the account level. They set no tenant context and touch no tenant data, so no `businessId` filter applies. Memberships are never changed. A removed member who resets still has no business access.
- Enumeration: the same `202`, `429`, and `503` for every address, constant work in the request handler, and no other email for ineligible addresses (AC-2, AC-3).
- Link secrecy: 256 bit token, stored only as a hash, delivered in the URL fragment so it never reaches a server or access log, removed from the address bar on load, and guarded by `Referrer-Policy: no-referrer`.
- Brute force: a 256 bit token cannot be guessed. The per IP bucket and the one hour expiry still cap the attempts.
- Session takeover: confirm revokes every refresh token, and the serialised refresh transaction closes the refresh race. An access token issued before the reset stays valid until its 15 minute expiry (accepted tradeoff; see Consequences).
- Personal data: `request_ip` and `request_user_agent` are stored on the row, and the IP is shown only to the inbox owner. No compliance regime beyond normal PII care applies.

**Configuration required**: none new. Reuses `APP_ORIGIN`, `REDIS_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, and `EMAIL_REPLY_TO`, with the existing production startup checks. Local development without `RESEND_API_KEY` sends nothing (`EMAIL_NOT_CONFIGURED`, permanent); use a Resend test key to receive real emails. End to end tests seed a known token's hash directly and never read the link from a log.

**Critical test scenarios**:

- Happy path: request, worker sends the link, verify shows the email, confirm saves, old password `401`, new password signs in, earlier refresh cookie `401`, changed email queued. Verifies AC-1, AC-4, AC-7, AC-8, AC-9, AC-10.
- Enumeration: eligible, unknown, inactive, and passwordless addresses get byte identical `202` responses, and only the eligible one gets a job outcome of `sent`. Verifies AC-2, AC-3, AC-16.
- Replacement and expiry: a second request revokes the first link; the first link and a link 61 minutes old both answer `RESET_LINK_INVALID` with the generic page. Verifies AC-5, AC-6, AC-7.
- Concurrency: two confirms with one token, exactly one `200`. A refresh or password login (`createLoginRefreshToken` `FOR SHARE`) racing a confirm never yields a surviving session or valid password change leak. Two parallel issues for one account leave exactly one live row. Verifies AC-6, AC-8.
- Worker: a transient failure retries with the same token and idempotency key; a stale token or older `requested_at` job (`STALE_REQUEST`) sends nothing and does not revoke a newer link; `EMAIL_NOT_CONFIGURED` ends at once. Verifies AC-14.
- Limits and outage: the 6th request from one IP, the 4th for one email, and the 11th verify or confirm answer `429`; a queue timeout answers `503`; a late approval or job executed after `503` while cleanup fails or lags is rejected atomically and ignored by the worker (`UNAPPROVED`). Verifies AC-11, AC-12, AC-13.
- Headers and secrecy: each endpoint carries the three headers; no log line contains the token, its hash, or the email. Verifies AC-15, AC-16.
- Accessibility: keyboard only run through all three screens in both themes, with the toggle and error announcements checked by a screen reader. Verifies AC-17.
- Schema: 7 and 129 character passwords are rejected by reset, invite accept, and registration. Verifies AC-18.

## Build plan

Tracer Bullet: one thin working reset path through every layer first, then harden and polish it.

1. **Data and contracts**: the `password_reset_tokens` schema and its generated migration; `NewPasswordSchema` (wired into `RegisterSchema` and `InviteAcceptSchema`), the three reset schemas, the verify response type, and `PASSWORD_RESET_TTL_MINUTES`; the domain token helpers. Satisfies **AC-4**, **AC-5**, **AC-6**, **AC-18**.
2. **Thin reset thread end to end**: the request endpoint and queue producer; the worker `RESET_LINK` handler (eligibility, issue, plain reset email through Resend); verify and confirm with the transactional password swap and refresh revocation; the minimal `/forgot-password` and `/reset-password` pages; the "Forgot password?" link and the `?reset=success` message on `/login`. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-7**, **AC-8**, **AC-9**.
3. **Harden the thread**: user row locking, eligibility re checks under lock, and revocation of earlier links on issue; the serialised refresh transaction; `tokenId` branching with the injected `saveIssuedToken`, idempotency key, stale job checks, and the permanent error stop; the three rate limiters and their `429` headers; the `503` path with late job removal; the reset response headers; the error envelope and generic invalid link handling; the JSON log helper. Satisfies **AC-6**, **AC-8**, **AC-11**, **AC-12**, **AC-14**, **AC-15**, **AC-16**.
4. **Email detail and confirmation**: `describeDevice`, `findPrimaryTimeZone`, `formatInTimeZone`, and the full reset email copy; the `PASSWORD_CHANGED` job (bounded wait, retries, idempotency key) and email, queued after commit, with failures logged only. Satisfies **AC-4**, **AC-10**.
5. **Screens and accessibility**: the full screen copy; the "Check your email" state with the 60 second "Send again" countdown and its error messages; the show or hide toggle; the `useRef` fragment read; focus and announcement handling; the `next.config.ts` header rules for both pages; both themes at both widths. Satisfies **AC-13**, **AC-15**, **AC-17**.

## Consequences

**Positive**:

- Sellers recover their own accounts with no admin or support step.
- Reuses the invite pipeline (worker process, Resend adapter, token hashing, rate limit store) and adds no new service or dependency.
- The serialised refresh also makes refresh token reuse strictly single use: two parallel refreshes with one cookie can no longer both mint a session.

**Negative / tradeoffs**:

- An access token issued before the reset keeps working for up to 15 minutes. Closing that gap later needs a `password_changed_at` check on every authenticated request.
- Reset depends on Redis and the worker being up; when either is down, sellers see a `503` (Redis) or wait for an email that only arrives when the worker comes back.
- Under the Two Generals boundary between the API and Redis, if Redis executes `APPROVE_RESET_JOB_LUA` before the deadline, the reply stalls past the 2 second timeout (so the API answers `503`), and the API also stays unable to deliver its `DEL` and `job.remove()` cleanup commands for the full 10 second `RESET_LINK_STAGING_DELAY_MS` window while the worker can still reach Redis, one reset email can still send. Retries remain safe because `requested_at` fencing and the single live link unique index prevent that job from revoking a newer link or leaving two live links.
- The raw token sits in Redis while its job is pending, the same exposure the invite flow accepts.
- Token rows with IP and user agent are kept until a cleanup sweep exists.
- Registration now rejects passwords over 128 characters, a small behaviour change.
- The IP in the emails and the per IP limits are only as accurate as the existing `trust proxy = 1` contract. A host with more than one proxy hop in front of the API would show a proxy IP and share one IP bucket, as the login limiters already would.
- Every refresh now runs a short transaction with a `FOR SHARE` lock on the user row, a small cost on a frequent path.
- One generic invalid link message means a person who opens an older email is not told that a newer link exists.

**Neutral**:

- The worker process now runs two queues; hosts that run `start:worker` separately need no change.
- A reload of `/reset-password` after the fragment is removed shows the invalid message; the person opens the email link again.

## Follow-up

- [ ] Enroll a "Change password from settings" feature (signed in, asks for the current password) in the scope, deferred by decision in this design.
- [ ] Add a cleanup sweep for `password_reset_tokens` rows past expiry (for example, delete after 30 days) to bound stored IP and user agent data.
- [ ] bcrypt reads only the first 72 bytes of a password, but `NewPasswordSchema` allows 128 characters (a multibyte password reaches 72 bytes sooner). Decide project wide whether to cap by bytes, pre hash, or move to a hash without the limit.
- [ ] `refresh_tokens.token` is stored raw, unlike invite and reset tokens. Consider hashing it in a separate change.
- [ ] `findUserBusinesses` has no `ORDER BY`, so which business sign in lands in is not deterministic. Align it with the `created_at`, `id` order this spec uses for the email timezone.
- [ ] If a 15 minute access token tail becomes unacceptable, add `users.password_changed_at` and reject older tokens in `requireAuth`.
