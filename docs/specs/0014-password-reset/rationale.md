# 0014. Rationale: self serve password reset

## Context

Sellers sign in with email and password (spec 0003). Today a seller who forgets the password has no way back in: there is no reset flow, and no platform admin console exists to do it by hand. Slice 3 (Launch) needs this before sellers depend on the product daily.

Forces that shaped the design:

- **Enumeration.** A reset form is a classic way to test which addresses have accounts. The answer, status, headers, and timing must not differ by account existence.
- **Existing machinery.** The invite feature (spec 0009) already runs a separate BullMQ worker process, a Resend adapter with idempotency keys, SHA 256 hashed single use tokens, and a Redis backed rate limit store with an in process fallback. The project prefers reuse over new parts and is host agnostic (no host specific services).
- **Sessions.** Access tokens are stateless 15 minute JWTs checked without a database read; refresh tokens are database rows. The scope requires that old refresh sessions die on reset. `AuthService.refresh` reads, revokes, then issues without a conditional check, so a refresh running during a reset could mint a session after the revocation.
- **Audience and channel.** Most sellers use phones on carrier networks, read times in Bangladesh local time, and may belong to more than one business.
- **Schedule.** The launch slice is a tight sprint at GA rigor, so the design should add no new service, dependency, or environment variable.

## Options considered

### Option 1: Queue first, worker issues hashed single use links (chosen)

The API validates and queues `{ email }`; the worker decides eligibility, writes a hashed token row, and sends the email with retries. Confirm swaps the password and revokes refresh tokens in one transaction.

**Pros**: the request handler does the same work for every address (no timing signal); retries and idempotency come from the invite pipeline; a slow provider never slows the request.
**Cons**: needs Redis and the worker up; the raw token sits in Redis while the job is pending; more moving parts than a direct send.

### Option 2: API issues the token and sends the email directly

The request handler looks up the user, writes the token, and calls Resend inline.

**Pros**: fewest parts; works when Redis is down; easy to follow.
**Cons**: response time differs measurably between real and unknown accounts (database write plus provider call); provider latency and failures land on the user's request with no retry; diverges from the invite pattern.

### Option 3: Stateless signed reset token

A signed token carrying user id, expiry, and a fingerprint of the current password hash, with no table; changing the password invalidates it.

**Pros**: no new table or cleanup; single use falls out of the fingerprint.
**Cons**: cannot revoke earlier links when a new one is issued, so the "newest link wins" rule fails; nothing to record request IP and device; the signing secret becomes a reset secret too; harder to reason about and test.

### Option 4: Adopt a hosted auth provider for reset

Move password storage and reset to an external identity service.

**Pros**: reset, email templates, and hardening are maintained by someone else.
**Cons**: a migration of every account and the whole session model for one feature; a new paid dependency; conflicts with the stack spec 0003 settled.

## Rationale

Option 1 is the only one that meets the enumeration force fully while reusing what the project already runs. The invite feature proved the worker, the Resend idempotency key, and hashed tokens in production verification, so the new risk is small and the team already knows how it fails. Option 2 is simpler, but its timing signal and inline provider calls are the failure modes the enumeration requirement exists to prevent. Option 3 cannot express the engineer's "only the newest link works" rule or the device line in the email. Option 4 is far out of proportion to the feature.

Decisions made while writing, with their runner up:

- **Token issued in the worker, kept for retries with `job.updateData`.** It keeps the request handler constant and lets a retry resend the same link under the same idempotency key, so a lost provider response never kills the delivered link. Runner up: a new token on every attempt, which avoids keeping the raw token in Redis but can make a delivered email's link dead.
- **Lock `users` first in both issue and confirm.** It serialises parallel issues for one account (the partial unique index would otherwise fail one of them) and gives one lock order, so the two paths cannot deadlock. Runner up: catch the unique violation and retry, which works but hides contention.
- **Serialised refresh with a `FOR SHARE` user lock.** A conditional revoke alone leaves a window: the refresh revokes its old token before the reset and inserts its new one after the reset's revoke all. Holding a shared lock on the user row for the whole refresh makes confirm and refresh strictly ordered, while refreshes on different devices still run in parallel. Runner up: record a session cutoff time on `users` and reject refresh tokens created before it, which needs a new column and a check on every refresh anyway. (Changed after the cross check; the first draft relied on the conditional revoke alone.)
- **Late queue acceptance is removed, as in the invite producer.** A late job could run after a user's retry and revoke the newer link. (Changed after the cross check; the first draft left the late job alone.) Runner up: keep it and rely on the newest link winning, which can confuse the user with two emails where the first link is dead.
- **Token in the URL fragment, posted in the body.** Engineer's pick; it keeps the token out of every server and proxy log at the cost of differing from the invite link shape.
- **Built in user agent parser.** Engineer's pick; family level names ("Chrome on Android") are enough for a security notice and avoid a new dependency.
- **Email timezone from the earliest active membership.** Engineer's pick for local time; the explicit `created_at`, `id` order makes it deterministic, since sign in's own membership order is not.
- **No dev token logging.** The project rule is never to log a token. Local work uses a Resend test key, and tests seed a known token hash.
