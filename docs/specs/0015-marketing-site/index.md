# 0015. Public marketing site in a static route group with a protected contact form

**Date**: 2026-12-11
**Status**: Accepted

## Summary

F Commerce Order Desk gets nine public pages (Home, Features, Pricing, About, Contact, FAQ, Customer Stories, Privacy, Terms) that explain the product to social sellers worldwide and send them to sign up. The pages live inside the existing Next.js frontend in their own route group, are built ahead of time as static HTML, and read all their copy from typed content files so Bangla can be added later. The only moving part is the contact form, which goes through a Cloudflare Turnstile check (a free, mostly invisible "are you human" test), rate limits, and the existing queue and Resend email path to your support inbox. Nothing is stored and there is no analytics in version one.

## Requirements

**User stories**:

- As a social seller who has never heard of the product, I want to understand what it does, what it costs, and whether people like me use it, so that I can decide to sign up.
- As a visitor ready to try it, I want one obvious button that takes me to registration, so that I start without hunting.
- As a signed in seller who lands on the site, I want a quick way back to my dashboard, so that the site never gets in my way.
- As a visitor with a question, I want to message the team or reach them on WhatsApp or Facebook, so that I get an answer before I commit.
- As the business, I want the site indexed well and shared with good previews, and the contact form shielded from bots, so that marketing works without a spam problem.

**Acceptance criteria**:

- **AC-1**: The nine pages exist at `/`, `/features`, `/pricing`, `/about`, `/contact`, `/faq`, `/customer-stories`, `/privacy`, and `/terms`, inside `frontend/src/app/(marketing)/` with one shared layout. `/` no longer redirects to `/dashboard`. Every page is statically prerendered (the `next build` output marks it static), answers `200` to a signed out visitor, and has exactly one `h1`.
- **AC-2**: The shared header shows the logo (light and dark variants, linking to `/`), Features, Pricing, Customer Stories, About, the existing theme toggle, **Sign in** (`/login`), and **Start free** (`/login?mode=register`). The footer shows Product (Features, Pricing, Customer Stories, FAQ), Company (About, Contact), Legal (Privacy, Terms), Facebook and WhatsApp links, and a copyright line `© <build year> F Commerce Order Desk`. The current page link carries `aria-current="page"`. Below the `md` breakpoint the header shows only the logo, the theme toggle, and a menu button with `aria-expanded` and `aria-controls`; the page links and the auth actions (AC-3) move into the menu panel, so nothing overflows at 320 pixels. Escape or choosing a link closes the panel and returns focus to the button. A skip link jumps to `main`.
- **AC-3**: The server render and hydration show **Sign in** and **Start free**. After mount, when the stored session exists (`getAuth()` is not null), both are replaced by one **Go to dashboard** link to `/dashboard`. The state is read with `useSyncExternalStore(subscribeToSession, () => getAuth() !== null, () => null)` (a boolean snapshot, never the object `getAuth()` returns, which is new on every call), so signing in or out in another tab updates the header too. The swap causes no layout shift (the action slot keeps a fixed minimum width). Body call to action buttons always point to `/login?mode=register`; the login page's existing redirect handles a visitor who is already signed in.
- **AC-4**: Every link from a marketing page into the app (`/login`, `/login?mode=register`, `/dashboard`) is a plain anchor that performs a full document load, never a client side navigation. Every link to `/contact`, from any page, is also a plain anchor, because a client side navigation keeps the previous document's Content Security Policy and would block Turnstile. All other links between marketing pages use `next/link`.
- **AC-5**: `/login?mode=register` opens the login page in register mode. `/login` with no parameter or any other value opens sign in mode. The Register and Sign in toggle still works, and an authenticated visitor is still redirected exactly as today.
- **AC-6**: Home renders these sections in order: hero (headline, subline, **Start free**, **See pricing** linking to `/pricing`, product screenshot) · channel strip (Facebook, WhatsApp, Instagram, each with a text label) · pain to solution (three problems with the matching fix) · feature highlights (orders, customers, payments, dashboard, each linking to its `/features#<anchor>`) · how it works (three steps: register, add products, take orders) · stories teaser (the three stories, linking to `/customer-stories`) · pricing teaser (three plan names with the Free price, linking to `/pricing`) · FAQ teaser (three questions, linking to `/faq`) · final call to action band (**Start free**) · footer.
- **AC-7**: Features renders one section per shipped capability, each with an `id` anchor, a heading, short copy, and a screenshot or icon: orders and the status workflow, customers, products with variants and images, the payments ledger, the dashboard, team invites, and multiple currencies with the business timezone. An "On the roadmap" list names inventory, delivery and shipping, invoices, and reports with no dates. The page ends with a **Start free** band.
- **AC-8**: Pricing shows three plans, Free, Growth, and Pro, read from the pricing content file. A two option currency control (USD, BDT; USD selected on load) changes every displayed price on the page without a reload and is not persisted. USD and BDT amounts are both stored in the content file (no runtime conversion) and formatted with `Intl.NumberFormat('en-US', { style: 'currency', currency })` with its default fraction digits, followed by the billing period text from the content file (`/month`). Growth and Pro carry a "Coming soon" badge. Every plan's button reads **Start free** and links to `/login?mode=register`; there is no checkout. A note says paid plans are coming soon and everyone starts on Free.
- **AC-9**: Customer Stories shows three stories (a fashion seller, a cosmetics seller, a home goods seller), each with a business type, a quote, and outcome highlights. A story whose content entry has `isSample: true` shows a visible "Sample story" label; a story with `isSample: false` renders without it.
- **AC-10**: About shows a mission story, three values, a team placeholder section with no photos, and a link to `/contact`.
- **AC-11**: FAQ shows about ten questions grouped by topic (pricing and the free plan, data safety, team access, currencies, mobile use, channels, exporting and leaving, support). Each question is a native `details` element with a `summary`. The page's `FAQPage` JSON-LD is generated from the same content array, so its text matches the visible text exactly.
- **AC-12**: Privacy and Terms render starter text from the legal content files with a visible "Last updated" date. Privacy covers the data collected (account, business, the customer and order records sellers enter, product images on Cloudinary), the processors (Cloudinary, Resend, and Cloudflare Turnstile on the contact page), browser storage (the session token and theme in localStorage, the strictly necessary refresh cookie), no analytics or advertising trackers, retention, user rights, and how to reach you. Terms covers the service, accounts, acceptable use, the seller's responsibility for their own customers' data, the free plan and future paid plans, liability, termination, and governing law. A development build (`NODE_ENV=development`) shows a "Draft, review with a lawyer before launch" notice on each legal page; production and preview builds (`NODE_ENV=production`) do not.
- **AC-13**: Contact shows a form with Name, Email, Phone or WhatsApp (optional), Topic (a required `select` that starts on an empty "Select a topic" option, then Sales, Support, Partnership, Other), and Message, a hidden honeypot field named `website` (off screen, `tabIndex={-1}`, `autoComplete="off"`, `aria-hidden`), and a Turnstile widget in managed mode. Beside the form it shows a `mailto:` support email link, a WhatsApp chat link (`https://wa.me/<digits>`), and the Facebook page link. Fields validate on submit with the shared `ContactRequestSchema`; each error shows under its field and focus moves to the first invalid field. Submit stays disabled until Turnstile returns a token and while a request is in flight. If the Turnstile script fails to load (`next/script` `onError`) or the widget fires its `error-callback`, a `role="alert"` box says the form cannot load and shows the email and WhatsApp links; the widget is removed with `turnstile.remove()` on unmount. A `noscript` block shows the direct contact links.
- **AC-14**: A `202` replaces the form with "Thanks, we got your message. We usually reply within 1 to 2 business days." and moves focus to that message. The visitor receives no email.
- **AC-15**: `POST /api/contact` (public, no bearer) answers with `Cache-Control: no-store` on every status, including malformed JSON and oversized bodies (the header middleware is mounted before `express.json()`, as the password reset one is). Every error body is `{ "error": ContactErrorCode, "message": string, "fields"?: Record<string, string> }`; malformed JSON answers `400 VALIDATION_ERROR`. The global rate limiter skips `/api/contact`, which has its own limits. Order: per IP limit (5 per hour) · per normalised email limit (3 per day; skipped when the body email is missing, not a string, or blank, so those requests fall through to validation), both `429 CONTACT_RATE_LIMITED` · body validation, `400 VALIDATION_ERROR` with `fields` · a non empty `website` returns the normal `202` body with no Turnstile call and no job · Turnstile `siteverify` with `remoteip`: `success: false` answers `403 CONTACT_CHALLENGE_FAILED`; when a real secret is configured (not the test secret), an `action` other than `contact` also answers `403`, and in production so does a `hostname` that differs from `new URL(APP_ORIGIN).hostname`; a network error, a non `2xx` reply, a reply that is not valid `siteverify` JSON, or no reply within 3 seconds answers `503 CONTACT_UNAVAILABLE` · enqueue on the `contact-email` queue using the password reset queue's staged protocol (job added delayed, promoted only after a Redis approval key is written before the deadline), so a request that answers `503` after the 2 second wait can never send late · success answers `202 { "status": "accepted" }`. Outside production, `RATE_LIMIT_DISABLED` turns both contact limits off, as it does for the existing limiters.
- **AC-16**: The worker sends one email per job to `CONTACT_INBOX_EMAIL` from `EMAIL_FROM` with `Reply-To` set to the visitor's email. The subject is `[Contact · <Topic label>] <name>`, with CR and LF removed and the name cut to 80 characters. The body has a plain text part and an HTML escaped part listing name, email, phone (or "not given"), topic, message, and the received time in UTC ISO format. Jobs run up to 5 attempts with exponential backoff, are removed on completion, and failed jobs are kept for 7 days. A permanent sender error (`EMAIL_NOT_CONFIGURED`, `PROVIDER_UNAUTHORIZED`, `PROVIDER_REJECTED`, or a missing `CONTACT_INBOX_EMAIL`) fails the job at once without retries. Any final or permanent failure throws a sanitised `Error(errorCode)` so BullMQ moves the job to the failed set (never returns a value, which BullMQ would count as completed and delete).
- **AC-17**: The form shows each failure in a `role="alert"` box, keeps every typed value, and moves focus to the alert: `403` shows "We could not verify you are human. Please try again." and resets the widget; `429` shows "Too many messages. Please try again later or email us directly."; `503`, any other `5xx`, an unexpected body, or a network failure shows "We could not send your message right now." with the email and WhatsApp links. An expired Turnstile token disables submit again until the widget issues a new one.
- **AC-18**: Contact logs are structured JSON events `contact.received` (topic, jobId), `contact.rejected` (reason: `honeypot`, `challenge_failed`, `challenge_unavailable`, `rate_limited`, `enqueue_timeout`), `contact.sent` (jobId), and `contact.send_failed` (jobId, attempt, errorCode, `warn` level). No log line contains the name, email, phone, message, IP, or `job.data`; the worker's `failed` listener logs the job id and error message only.
- **AC-19**: The `/contact` response's Content Security Policy adds `https://challenges.cloudflare.com` to `script-src` and `frame-src`. Every other route keeps today's policy byte for byte, including `frame-src 'none'`.
- **AC-20**: Each marketing page has a unique title (template `%s · F Commerce Order Desk`; Home sets `title: { absolute: 'F Commerce Order Desk' }` so the name is not repeated), a description, a canonical URL built from `SITE_ORIGIN`, Open Graph tags, a `summary_large_image` Twitter card, and its own 1200 by 630 Open Graph image generated at build time with `next/og` (each `opengraph-image.tsx` exports literal `size`, `contentType`, and `alt`). `/sitemap.xml` lists exactly the nine pages with absolute URLs. `/robots.txt` allows them, disallows `/api/` and every app route (`/dashboard`, `/orders`, `/customers`, `/products`, `/payments`, `/settings`, `/onboarding`, `/login`, `/invite`, `/forgot-password`, `/reset-password`), and points to the sitemap. JSON-LD: `Organization` and `WebSite` on Home, `SoftwareApplication` with a single Free `Offer` (price `0`) on Pricing, `FAQPage` on FAQ.
- **AC-21**: Every existing seller route moves into `frontend/src/app/(app)/` with no URL change. The `(app)` layout mounts `BusinessSettingsProvider` and sets `robots: { index: false, follow: false }`. The root layout keeps fonts, the theme script, `ThemeBoundary`, the manifest and icons, and `metadataBase`. Opening any marketing page, signed in or out, makes no `/api/*` request; the only marketing request to the API is the contact form's `POST /api/contact`.
- **AC-22**: Any unknown URL renders a branded not found page in the marketing style with links to Home, Pricing, and Sign in, returns status `404`, and is `noindex`. It is a server component with no client islands (it is bundled with every route): a static logo, plain text links, and a plain anchor to `/login`; it does not use `HeaderAuthActions` or `MobileNav`.
- **AC-23**: Every marketing page meets WCAG AA in light and dark themes, works by keyboard alone, keeps touch targets at least 44 by 44 CSS pixels, has no horizontal overflow at 320, 375, 768, and 1280 pixel widths, honours `prefers-reduced-motion`, gives every screenshot descriptive alt text, and marks decorative icons `aria-hidden`. Screenshots live under `frontend/public/marketing/` in light and dark variants that swap with the theme; every frame uses a 16 by 10 aspect ratio, and until a screenshot is captured, a styled placeholder frame of the same ratio stands in.
- **AC-24**: A production build scores at least 90 in Performance, Accessibility, Best Practices, and SEO in a mobile Lighthouse run on `/` and on `/pricing`.
- **AC-25**: All page copy, plan data, stories, FAQ entries, legal text, and the support contacts live in typed modules under `frontend/src/content/marketing/`. Page components import from there and hold no marketing prose of their own.
- **AC-26**: A production frontend build fails with a clear message when `SITE_ORIGIN` or `TURNSTILE_SITE_KEY` is missing or `SITE_ORIGIN` is not an absolute http or https URL. In production, API startup (`server.ts`) fails when `TURNSTILE_SECRET_KEY` or `CONTACT_INBOX_EMAIL` is missing, and worker startup fails when `CONTACT_INBOX_EMAIL` is missing; the worker never requires the Turnstile secret. `SITE_ORIGIN` has trailing slashes stripped, as `API_ORIGIN` does. In development and test, the frontend falls back to Cloudflare's always pass site key `1x00000000000000000000AA` and the backend to the always pass secret `1x0000000000000000000000000000000AA`; `SITE_ORIGIN` falls back to `http://localhost:3000`.
- **AC-27**: `frontend/design.md` gains a "Marketing surfaces" section (display type scale, wider content width, section rhythm, call to action hierarchy) built only from the existing tokens and fonts, and the marketing pages follow it.

## Decision

**Chosen option**: Option 1: Static marketing route group inside the existing frontend, typed content files, contact through the existing API, queue, and Resend path, guarded by Turnstile.

Build the nine pages as statically prerendered routes in a `(marketing)` route group of the current Next.js app, move seller routes into an `(app)` group, keep copy in typed content files, and send contact messages by email only through a new `POST /api/contact` and `contact-email` queue.

**Implementation skills**: `nextjs-app-router` (`.agents/skills/nextjs-app-router/`) · `tailwindcss` (`hairyf/skills`, `.agents/skills/tailwindcss/`) · `web-design-guidelines` (`vercel-labs/agent-skills`, `.agents/skills/web-design-guidelines/`) · `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `writing-guidelines` (`vercel-labs/agent-skills`, `.agents/skills/writing-guidelines/`) · `lucide-icons` (`aksuharun/skills`, `.agents/skills/lucide-icons/`) · `bullmq-specialist` (`sickn33/agentic-awesome-skills`, `.agents/skills/bullmq-specialist/`) · `resend` (`resend/resend-skills`, `.agents/skills/resend/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**: no database change and no migration. Nothing about a contact message is persisted outside Redis.

- `ContactEmailJobData` (BullMQ job, removed on completion): `name: string`, `email: string` (normalised), `phone: string | null`, `topic: ContactTopic`, `message: string`, `receivedAt: string` (UTC ISO from the API clock).
- Rate limit keys on the shared `RedisRateLimitStore` under the names `contact-ip` and `contact-email` (the email key is a SHA 256 hash of the normalised address, as the password reset limiter does).
- Pricing currency choice: React state only (`'USD' | 'BDT'`, default `'USD'`).

**State transitions**: contact form UI: `idle` → `submitting` → `sent` (terminal) or `error` (`challenge`, `rate_limited`, `unavailable`) → back to `idle` on the next edit or widget token. Turnstile token: `none` → `ready` → `expired` (back to `none`, submit disabled).

**Rendering and placement (frontend)**:

- `src/app/layout.tsx`: fonts, theme script, `ThemeBoundary`, icons, manifest, `metadataBase` from `SITE_ORIGIN`. `BusinessSettingsProvider` moves out.
- `src/app/(app)/layout.tsx`: mounts `BusinessSettingsProvider`, `robots` noindex. Every current route folder (`customers`, `dashboard`, `forgot-password`, `invite`, `login`, `onboarding`, `orders`, `payments`, `products`, `reset-password`, `settings`) moves under it with its tests; existing per route `layout.tsx` files move with them.
- `src/app/(marketing)/layout.tsx`: skip link, `MarketingHeader`, `main#main`, `MarketingFooter`. One `page.tsx` and one `opengraph-image.tsx` per page; each `opengraph-image.tsx` calls a shared `renderMarketingOgImage(title)` in `src/lib/marketing/og-image.tsx` (logo read from `public/`, the `next/og` default font, so no font fetch at build).
- `src/app/sitemap.ts`, `src/app/robots.ts`, `src/app/not-found.tsx` (uses the marketing header and footer directly, since it sits outside the group).
- `src/components/marketing/`: `marketing-header.tsx` (server), `header-auth-actions.tsx` (client; `useSyncExternalStore(subscribeToSession, () => getAuth() !== null, () => null)`, reusing the subscription from `auth-guard.ts`; export `subscribeToSession` there if needed), `mobile-nav.tsx` (client disclosure), `marketing-footer.tsx`, `section.tsx`, `cta-band.tsx`, `screenshot-frame.tsx` (server; light and dark `next/image` pair toggled by the existing `app-logo-light` and `app-logo-dark` style pattern, placeholder frame when the file is missing from the content entry), `pricing-plans.tsx` (client), `contact-form.tsx` (client), `turnstile-widget.tsx` (client; loads `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` with `next/script` and `onReady` / `onError`, renders with `action: 'contact'` and `error-callback`, exposes token, expiry, load failure, and `reset`, calls `turnstile.remove()` on unmount), `json-ld.tsx` (server, `<script type="application/ld+json">`).
- `src/content/marketing/`: `site.ts` (product name, support email, WhatsApp number in international digits, Facebook URL), `home.ts`, `features.ts`, `pricing.ts`, `stories.ts`, `faq.ts`, `about.ts`, `privacy.ts`, `terms.ts` (each legal file exports `updatedAt` as `YYYY-MM-DD`). Placeholder values carry a `// TODO(launch): replace` comment.
- `src/lib/marketing-routes.ts`: the nine routes with their nav labels, used by the header, footer, and sitemap. `src/lib/site-env.ts`: reads and validates `SITE_ORIGIN` (absolute http or https, trailing slashes stripped) and `TURNSTILE_SITE_KEY` with the AC-26 fallbacks. `src/lib/contact-client.ts`: posts with `fetch('/api/contact')` and maps statuses to the AC-17 states, treating any unmapped status or unparsable body as `unavailable` (no `apiFetch`; the route is public and must not send a token).
- `next.config.ts`: production checks for `SITE_ORIGIN` and `TURNSTILE_SITE_KEY` beside the `API_ORIGIN` check; `buildContentSecurityPolicy` gains an `allowTurnstile` option; a `/contact` header rule after the global rule sets the Turnstile policy (a later rule's value replaces the earlier one for the same key, as the `/invite` rule relies on).
- `src/app/(app)/login/page.tsx`: initial `isRegistering` from `searchParams.get('mode') === 'register'` (already inside `Suspense`).
- `frontend/.env.example`: documents `SITE_ORIGIN` and `TURNSTILE_SITE_KEY`.

**Placement (contracts and backend)**:

- `packages/contracts/src/contact.ts` (exported from the index): `ContactTopic` (`SALES`, `SUPPORT`, `PARTNERSHIP`, `OTHER`) with display labels, `CONTACT_LIMITS` (name 1 to 100, email up to 254, phone up to 32 matching `^[0-9 +()-]*$`, message 10 to 2000), `ContactRequestSchema` (trimmed strings; email through the existing normaliser; `phone` optional, empty string becomes absent; `turnstileToken` 1 to 2048; `website` optional string up to 500 so a filled honeypot still parses), `ContactErrorCode` (`VALIDATION_ERROR`, `CONTACT_RATE_LIMITED`, `CONTACT_CHALLENGE_FAILED`, `CONTACT_UNAVAILABLE`), `ContactErrorResponse` (`{ error, message, fields?: Record<string, string> }`), `ContactAcceptedResponse`.
- Application: `application/services/contact-service.ts` (use case: honeypot check, challenge verification through a `HumanChallengeVerifier` port, enqueue through a `ContactEmailQueue` port, returns a result union), `application/services/contact-job.ts` (job data type, `CONTACT_JOB_ATTEMPTS = 5`), `application/services/contact-worker.ts` (`processContactEmailJob`; returns on success, throws a sanitised `Error(errorCode)` on a retryable failure, and on a permanent one throws BullMQ's `UnrecoverableError` so no retries run).
- Infrastructure: `infrastructure/services/turnstile-verifier.ts` (`POST https://challenges.cloudflare.com/turnstile/v0/siteverify`, form body `secret`, `response`, `remoteip`, `AbortSignal.timeout(3000)`; parses the reply with a small zod schema, so an invalid body counts as unavailable; skips the `action` and `hostname` checks when the configured secret is the test secret), `infrastructure/services/contact-email.ts` (subject and body builders, escaping like `invite-email.ts`), `infrastructure/queue/contact-queue.ts` (`contact-email` queue, job `send-contact-message`, random job id, `removeOnComplete: true`, `removeOnFail: { age: 604800 }`, backoff 60 seconds exponential, and the staged enqueue protocol of `password-reset-queue.ts`: add delayed, write the approval key with the Redis `TIME` deadline Lua script, promote; the worker checks the approval key before sending).
- Presentation: `presentation/middlewares/contact-rate-limit.middleware.ts` (IP and email limiters on `RedisRateLimitStore`, honouring `RATE_LIMIT_DISABLED` outside production; the email limiter calls `next()` without counting when the body email is missing, not a string, or blank; the `429` handler sets `Cache-Control: no-store` and the `ContactErrorResponse` body), `presentation/controllers/contact.controller.ts` and its router. In `server.ts`: `app.use('/api/contact', setContactSecurityHeaders)` before `express.json()`; a JSON parse error handler that answers `400 VALIDATION_ERROR` for `/api/contact`; `globalRateLimiter` skips `/api/contact`; then `app.use('/api/contact', contactIpRateLimiter, contactEmailRateLimiter, contactRouter)`.
- `worker.ts`: a third worker for `contact-email` with its own Redis connection; its `failed` listener logs the job id and error message only.
- `config.ts`: `TURNSTILE_SECRET_KEY` and `CONTACT_INBOX_EMAIL` (email) in the schema, the non production test secret fallback, and a production check for `CONTACT_INBOX_EMAIL`. The `TURNSTILE_SECRET_KEY` production check runs in `server.ts` startup only, so a standalone worker does not need it. `backend/.env.example` documents both.

**API surface**:

| Endpoint       | Method | Key inputs                                                                                                                                                                                        | Key outputs                  | Auth              | Key errors                                                                                                       |
| -------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/api/contact` | POST   | `name`: string (req) · `email`: string (req) · `phone`: string (opt) · `topic`: ContactTopic (req) · `message`: string (req) · `turnstileToken`: string (req) · `website`: string (opt, honeypot) | `202 { status: "accepted" }` | public, no bearer | `400 VALIDATION_ERROR` · `403 CONTACT_CHALLENGE_FAILED` · `429 CONTACT_RATE_LIMITED` · `503 CONTACT_UNAVAILABLE` |

**Value sourcing**:

| Action                                | Value produced / displayed                        | Source                                                                                                                 |
| ------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Header (AC-3)                         | Signed in or out                                  | `getAuth()` from `src/lib/auth-client.ts` (localStorage), read after mount; `null` on the server                       |
| Header, footer, sitemap (AC-2, AC-20) | Page list and labels                              | `MARKETING_ROUTES` in `src/lib/marketing-routes.ts`                                                                    |
| Pricing (AC-8)                        | Plan names, features, badges, USD and BDT amounts | `src/content/marketing/pricing.ts`                                                                                     |
| Pricing (AC-8)                        | Selected currency                                 | Component state, default `USD`                                                                                         |
| Pricing (AC-8)                        | Formatted price                                   | `Intl.NumberFormat('en-US', { style: 'currency', currency })` on the content amount                                    |
| Stories (AC-9)                        | Sample label                                      | `isSample` on each entry in `stories.ts`                                                                               |
| FAQ page and JSON-LD (AC-11)          | Questions and answers                             | `faq.ts`, one array feeding both                                                                                       |
| Legal pages (AC-12)                   | Last updated date                                 | `updatedAt` in `privacy.ts` and `terms.ts`                                                                             |
| Legal pages (AC-12)                   | Draft notice shown                                | `process.env.NODE_ENV !== 'production'` at build                                                                       |
| Contact page (AC-13, AC-17)           | Support email, WhatsApp link, Facebook URL        | `site.ts`; WhatsApp link is `https://wa.me/` plus the stored digits                                                    |
| Contact page (AC-13)                  | Turnstile site key                                | `TURNSTILE_SITE_KEY` read by the server page at build via `site-env.ts`, passed as a prop; test key outside production |
| `POST /api/contact` (AC-15)           | Client IP for the limiter and `remoteip`          | `req.ip` with the existing `trust proxy = 1`                                                                           |
| `POST /api/contact` (AC-15)           | Normalised email for the limiter                  | `normaliseEmail` from `domain/email.ts` on the body email                                                              |
| `POST /api/contact` (AC-15)           | Expected Turnstile action                         | Constant `'contact'` shared by widget and verifier                                                                     |
| `POST /api/contact` (AC-15)           | Expected hostname (production)                    | Host of `APP_ORIGIN`                                                                                                   |
| `POST /api/contact` (AC-15)           | Turnstile secret                                  | `TURNSTILE_SECRET_KEY`; test secret outside production                                                                 |
| Worker email (AC-16)                  | Recipient, sender, Reply-To                       | `CONTACT_INBOX_EMAIL`, `EMAIL_FROM`, the job's `email`                                                                 |
| Worker email (AC-16)                  | Topic label                                       | `ContactTopic` label map in contracts                                                                                  |
| Worker email (AC-16)                  | Received time                                     | `receivedAt`, set from the API clock when the job is built                                                             |
| Worker (AC-16)                        | Permanent vs retryable failure                    | The existing Resend sender's error codes                                                                               |
| Contact form (AC-17)                  | Error state                                       | HTTP status plus `ContactErrorResponse.error`; anything else maps to `unavailable`                                     |
| Metadata (AC-20)                      | Canonical and Open Graph URLs                     | `SITE_ORIGIN` as `metadataBase` plus the route path                                                                    |
| Open Graph image (AC-20)              | Title text                                        | The page's title from its content module                                                                               |
| Footer (AC-2)                         | Copyright year                                    | Build time year (static page)                                                                                          |

**Key invariants**:

- Marketing pages never hold or send an access token, never call `apiFetch`, and never mount `BusinessSettingsProvider`.
- The Turnstile origin is allowed by the CSP on `/contact` only; app pages are always entered by a full document load, so they start under the strict policy.
- A filled honeypot is indistinguishable from success to the caller.
- No contact message content is written to the database or to any log line; Redis holds it only until the job completes (or 7 days after final failure).
- Displayed prices come only from the content file; the page never converts currencies.
- Every marketing page stays statically prerendered; no page reads cookies, headers, or search params on the server.

**Security model**:

- All nine pages and `POST /api/contact` are public. No tenant data is involved.
- The contact endpoint is protected by the IP and email rate limits, the honeypot, and Turnstile, and fails closed when Turnstile cannot answer.
- Email header injection is prevented by stripping CR and LF from every header value and by passing the visitor address only as `Reply-To`; HTML parts escape every field.
- Compliance: the form collects personal data (name, email, optional phone) from visitors anywhere, including the EU, so GDPR applies. The lawful basis is answering the visitor's own request; data is kept only in transit and in the support inbox, and the privacy policy (AC-12) names Cloudflare Turnstile and Resend as processors. No audit log is needed: the endpoint changes no money, access, or account state.

**Configuration required**:

- `SITE_ORIGIN` (frontend): the public origin of the site, for `metadataBase`, canonical URLs, the sitemap, and robots. Required in production builds.
- `TURNSTILE_SITE_KEY` (frontend): the public Turnstile site key, read at build. Required in production builds.
- `TURNSTILE_SECRET_KEY` (backend): the Turnstile secret for `siteverify`. Required in production.
- `CONTACT_INBOX_EMAIL` (backend): the support inbox that receives contact messages. Required in production.
- Prerequisite: create a Turnstile widget in the Cloudflare dashboard (managed mode) restricted to the production hostname. Reuses `APP_ORIGIN`, `REDIS_URL`, `RESEND_API_KEY`, `EMAIL_FROM`.

**Critical test scenarios**:

- Happy path: fill the contact form with the test keys, submit, see the success message, and the worker sends one email to the inbox with the visitor as `Reply-To`, verifies **AC-13**, **AC-14**, **AC-15**, **AC-16**
- Failure case: Turnstile `siteverify` times out after 3 seconds, the API answers `503 CONTACT_UNAVAILABLE`, the form keeps the values and shows the email and WhatsApp fallback, verifies **AC-15**, **AC-17**
- Failure case: a filled honeypot answers `202` with no `siteverify` call and no job, verifies **AC-15**
- Failure case: the sixth request from one IP in an hour and the fourth for one email in a day answer `429 CONTACT_RATE_LIMITED`, verifies **AC-15**, **AC-17**
- Security: the `/contact` CSP allows Cloudflare and `/dashboard` keeps `frame-src 'none'`; a marketing link to `/login` or `/contact` causes a full document load, verifies **AC-4**, **AC-19**
- Failure case: the Turnstile script is blocked, the form shows the load failure alert with fallback links, verifies **AC-13**
- Failure case: a permanent sender error fails the job with no retry and leaves it in the failed set, verifies **AC-16**
- Auth state: a signed in visitor on `/` sees **Go to dashboard** after hydration, the HTML from the server shows **Sign in**, and no `/api/*` request fires, verifies **AC-3**, **AC-21**
- Logging: every contact event carries only allowed keys, verifies **AC-18**
- SEO: `/sitemap.xml` lists nine absolute URLs, `/robots.txt` disallows app routes, FAQ JSON-LD equals the visible questions, verifies **AC-11**, **AC-20**

## Build plan

Tracer Bullet: the first slice is the thinnest real visitor path (land on `/`, reach registration, or reach the dashboard when signed in) through the new routing and layout. The second slice is the only path that crosses every layer (form, contracts, API, queue, worker, email). Later slices thicken content, discoverability, and polish.

1. Move every seller route and its tests into `src/app/(app)/` with a layout that mounts `BusinessSettingsProvider` and sets `noindex`; trim the root layout and add `metadataBase` from `site-env.ts`. Update the hardcoded page paths in `frontend/eslint.config.test.ts` to the `(app)` locations. Existing unit and e2e suites stay green, satisfies **AC-21**
2. Add the `(marketing)` layout with `MarketingHeader` (auth action swap, mobile disclosure, theme toggle), `MarketingFooter`, skip link, `MARKETING_ROUTES`, and `site.ts`; replace the `/` redirect with a thin Home (hero plus final call to action band) read from `home.ts`; make app links and `/contact` links plain anchors; open `/login?mode=register` in register mode. Update the root page test and the `/` redirect assertions in `e2e/scaffold.spec.ts` and `e2e/dashboard.spec.ts`, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**, **AC-5**
3. Add `contact.ts` contracts, backend config (`TURNSTILE_SECRET_KEY`, `CONTACT_INBOX_EMAIL`), the Turnstile verifier, contact service, queue, worker, email builder, rate limiters, controller, and logging, with unit and controller tests, satisfies **AC-15**, **AC-16**, **AC-18**, **AC-26**
4. Build the Contact page: form, Turnstile widget, honeypot, direct links, `noscript`, the AC-17 states, `contact-client.ts`, the `/contact` CSP rule, and the frontend `TURNSTILE_SITE_KEY` check, satisfies **AC-13**, **AC-14**, **AC-17**, **AC-19**, **AC-26**
5. Write the content modules and finish the pages: full Home sections, Features, Pricing with the currency control, Customer Stories, About, FAQ, Privacy, Terms, plus `screenshot-frame.tsx` with placeholders, satisfies **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-10**, **AC-11**, **AC-12**, **AC-25**
6. Add discoverability: per page metadata, the `SITE_ORIGIN` production check, `opengraph-image.tsx` files with the shared renderer, `sitemap.ts`, `robots.ts`, and the JSON-LD blocks, satisfies **AC-11**, **AC-20**, **AC-26**
7. Add the branded `not-found.tsx`, the "Marketing surfaces" section in `design.md`, and a responsive, keyboard, contrast, and reduced motion pass over every page, satisfies **AC-22**, **AC-23**, **AC-27**
8. Capture the light and dark screenshots from seeded demo data into `public/marketing/`, add a `marketing.spec.ts` Playwright suite (navigation, auth swap, full page app links, pricing switch, contact happy path with test keys, 404), and run mobile Lighthouse on `/` and `/pricing` against `next build` plus `next start`, satisfies **AC-23**, **AC-24**

## Consequences

**Positive**:

- One frontend service to deploy, one design system, one origin; nothing new to host.
- Static pages load fast, cost almost nothing to serve, and index well.
- Marketing pages carry no token handling and no business code, and the Turnstile origin never sits beside a token.
- The contact path reuses the proven queue, retry, and email pipeline, and stores no visitor data.
- Typed content files make copy edits and a later Bangla version a content change, not a rebuild of pages.

**Negative / tradeoffs**:

- Placeholder plan numbers, sample stories, About copy, support contacts, and legal drafts can ship by mistake; the launch checklist in Follow-up is the only guard.
- Fail closed means the contact form stops working whenever Cloudflare's `siteverify` is down; visitors fall back to email and WhatsApp.
- The email limiter runs before the challenge, so someone could spend another person's 3 daily messages; low impact, accepted to keep the existing middleware pattern.
- `SITE_ORIGIN` and `TURNSTILE_SITE_KEY` are baked in at build; changing either means a rebuild. The copyright year also updates only on rebuild.
- USD and BDT prices are entered separately and can drift apart.
- No analytics means no conversion data at launch.
- Moving every seller route into `(app)` touches many files in one change and rewrites test paths.
- Changing a content entry still needs a code deploy; there is no CMS.

**Neutral**:

- Cloudflare becomes a new external dependency (free tier), on `/contact` only.
- Full document loads into the app cost one extra page load on the way to sign in.
- Contact messages live only in the support inbox; a later admin view would need a new table and a new spec.

## Follow-up

- [ ] Before launch, replace every `TODO(launch)` value: plan names, limits, and USD and BDT prices; the three sample stories (or keep them labelled); the About story; the support email, WhatsApp number, and Facebook URL; and capture the real screenshots.
- [ ] Have a lawyer review the Privacy and Terms drafts and fill in the governing law and company details.
- [ ] Create the production Turnstile widget in Cloudflare (managed mode, production hostname only) and set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- [ ] Set `CONTACT_INBOX_EMAIL`, and verify a Resend sending domain; spec 0014's verify notes show the sandbox sender cannot deliver, which blocks live contact email too.
- [ ] Set `SITE_ORIGIN` on every deployed frontend environment.
- [ ] Analytics was considered and left out of version one; revisit with a cookieless tool as its own decision.
- [ ] Bangla localisation of the content modules, as its own decision (routing, language switch, `hreflang`).
- [ ] When subscription billing is designed, update the pricing buttons, badges, and the `SoftwareApplication` offers.
- [ ] Agent Skill and MCP discovery for Cloudflare Turnstile was declined; record it on the `Declined:` line of root `AGENTS.md`.
- [ ] `nextjs-app-router` and `tailwindcss` shaped this design but are not listed in root `AGENTS.md` `## Agent skills`; they apply to every frontend file and belong in `frontend/AGENTS.md` (or root, if the backend ever adopts them).
- [ ] Record in `frontend/AGENTS.md` the new conventions: the `(app)` and `(marketing)` route groups, full document links from marketing into the app, and copy only in `src/content/marketing/`.
