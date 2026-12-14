# Verify: marketing site · spec 0015 · updated 2026-12-11

_Steps derived from spec 0015 acceptance criteria and Value sourcing table. `/check verify` runs these; `/test` locks the durable ones._

## UI / manual

- [x] Signed out, open each of the nine routes from the header and footer only → every page loads with `200`, one `h1`, and the current link carries `aria-current="page"`; `/` shows Home instead of redirecting → AC-1, AC-2
- [x] At 375px, open the menu button, press Escape, reopen, choose a link → `aria-expanded` flips, focus returns to the button, the panel closes on navigation; Tab from the top reaches the skip link first → AC-2
- [x] Sign in, then open `/` → the server HTML (view source) shows `Sign in` and `Start free`; after hydration one `Go to dashboard` link to `/dashboard` replaces them with no visible layout shift; the network panel shows no `/api/*` request on any marketing page, signed in or out → AC-3, AC-21
- [x] From marketing pages click `Sign in`, `Start free`, `Go to dashboard`, and any `Contact` link → each is a full document load (network panel shows a document request) and Turnstile renders on `/contact`; other links between marketing pages are client navigations → AC-4, AC-19
- [x] With `/` open in one tab, sign in and then sign out in another tab → the header swaps to `Go to dashboard` and back without a reload; the console shows no render loop warning → AC-3
- [x] Open `/login?mode=register`, `/login`, and `/login?mode=other` → register mode, sign in mode, sign in mode; the toggle still switches; a signed in visitor is redirected as before → AC-5
- [x] Walk Home top to bottom → sections appear in the AC-6 order and each feature highlight lands on its `/features#<anchor>` → AC-6, AC-7
- [x] On `/pricing`, switch USD and BDT → every price changes without a reload, matches `pricing.ts` exactly, Growth and Pro show `Coming soon`, every button reads `Start free` and links to `/login?mode=register`; reload returns to USD → AC-8
- [x] Open `/customer-stories`, `/about`, `/faq` → three stories with `Sample story` labels, About sections with a link to `/contact`, about ten FAQ `details` grouped by topic; flip one story to `isSample: false` locally and the label disappears → AC-9, AC-10, AC-11
- [x] Open `/privacy` and `/terms` in `next dev` and in `next build` plus `next start` → `Last updated` shows in both; the draft notice shows only in dev and never in production/preview builds → AC-12
- [x] On `/contact` with test keys, submit empty, then invalid, then valid → field errors under each field with focus on the first invalid one; submit disabled until the widget token arrives; valid submit shows the thanks message with focus on it → AC-13, AC-14
- [x] Force `403`, `429`, `503`, and an offline network on submit → the matching `role="alert"` message, values kept, focus on the alert; `403` resets the widget; `503` and offline show email and WhatsApp links → AC-17
- [x] Disable JavaScript and open `/contact` → the `noscript` block shows the direct contact links → AC-13
- [x] Block `challenges.cloudflare.com` in devtools and open `/contact` → an alert says the form cannot load and shows the email and WhatsApp links → AC-13
- [x] Open `/does-not-exist` → branded page with Home, Pricing, and Sign in links, status `404`, `noindex` → AC-22
- [x] Keyboard only, light and dark, at 320, 375, 768, and 1280 pixels on every page, with reduced motion on → AA contrast, visible focus, 44px targets, no horizontal overflow, no motion; screenshots have descriptive alt and swap with the theme (placeholder frames until captured) → AC-23
- [x] Read `frontend/design.md` → a "Marketing surfaces" section exists and uses only existing tokens and fonts → AC-27

## Commands

- [x] `npm run build --workspace @f-commerce/frontend` → the route table marks all nine marketing pages static → AC-1, AC-21
- [x] Production build with `SITE_ORIGIN` unset, then set to `not-a-url`, then `TURNSTILE_SITE_KEY` unset → each fails with a clear message; backend start with `NODE_ENV=production` and `TURNSTILE_SECRET_KEY` or `CONTACT_INBOX_EMAIL` unset fails → AC-26
- [x] `curl -I` on `/contact` and `/dashboard` → `/contact` CSP adds `https://challenges.cloudflare.com` to `script-src` and `frame-src`; `/dashboard` CSP equals today's value with `frame-src 'none'` → AC-19
- [x] `POST /api/contact` with a valid body and the test token → `202 {"status":"accepted"}`, `Cache-Control: no-store`, one `contact-email` job; the worker sends to `CONTACT_INBOX_EMAIL` with `Reply-To` the visitor and subject `[Contact · <Topic>] <name>` (a name containing CR and LF arrives stripped, cut to 80 characters); the job is gone from Redis after completion → AC-15, AC-16
- [x] `POST /api/contact` with `website` filled → `202` with the same body, no `siteverify` call, no job → AC-15
- [x] `POST /api/contact` with the Cloudflare always fail test secret, with a wrong `action`, and (production config) a wrong hostname → `403 CONTACT_CHALLENGE_FAILED`; point the verifier at an unreachable host or a 5 second delay → `503 CONTACT_UNAVAILABLE` after about 3 seconds → AC-15
- [x] Six requests from one IP within an hour, and four for one email within a day → the sixth and fourth answer `429 CONTACT_RATE_LIMITED` with `Cache-Control: no-store`; requests with a blank or missing email answer `400 VALIDATION_ERROR` and never count toward an email bucket → AC-15
- [x] `POST /api/contact` with malformed JSON → `400 VALIDATION_ERROR` in the `{ error, message }` shape with `Cache-Control: no-store`; the global limiter never answers for `/api/contact` → AC-15
- [x] Stop Redis and submit → `503 CONTACT_UNAVAILABLE` within about 2 seconds; a job accepted late is removed → AC-15
- [x] Make the email sender fail with a retryable error → five attempts with exponential backoff, then the job sits in the failed set with a 7 day age; with a permanent error (`EMAIL_NOT_CONFIGURED`) → one attempt, then the failed set → AC-16
- [x] Inspect logs across received, every rejected reason, sent, and send_failed → only the allowed keys; no name, email, phone, message, IP, or `job.data` → AC-18
- [x] `curl` `/sitemap.xml` and `/robots.txt`; view source on `/`, `/pricing`, `/faq` → nine absolute URLs from `SITE_ORIGIN`; robots disallows `/api/` and every app route; unique titles, canonical, Open Graph and Twitter tags, a 1200 by 630 image per page; `Organization` and `WebSite`, `SoftwareApplication` with one Free offer, and `FAQPage` matching visible text → AC-11, AC-20
- [x] View source on any app route → `noindex, nofollow` robots meta → AC-20, AC-21
- [x] `grep` marketing page components for prose strings → copy comes from `src/content/marketing/` only → AC-25
- [x] Mobile Lighthouse on `/` and `/pricing` against `next build` plus `next start` → Performance, Accessibility, Best Practices, and SEO each at least 90 → AC-24
- [x] `npm run test`, `npm run e2e --workspace @f-commerce/frontend`, `npm run lint`, `npm run typecheck` → green, including moved `(app)` tests and the new `marketing.spec.ts` → AC-21, AC-23

## Acceptance-criteria coverage

- AC-1 (UI 1, Commands 1) · AC-2 (UI 1, 2) · AC-3 (UI 3, 5) · AC-4 (UI 4) · AC-5 (UI 6) · AC-6 (UI 7) · AC-7 (UI 7) · AC-8 (UI 8) · AC-9 (UI 9) · AC-10 (UI 9) · AC-11 (UI 9, Commands 12) · AC-12 (UI 10) · AC-13 (UI 11, 13, 14) · AC-14 (UI 11) · AC-15 (Commands 4, 5, 6, 7, 8, 9) · AC-16 (Commands 4, 10) · AC-17 (UI 12) · AC-18 (Commands 11) · AC-19 (UI 4, Commands 3) · AC-20 (Commands 12, 13) · AC-21 (UI 3, Commands 1, 13, 16) · AC-22 (UI 15) · AC-23 (UI 16, Commands 16) · AC-24 (Commands 15) · AC-25 (Commands 14) · AC-26 (Commands 2) · AC-27 (UI 17)

## Value sourcing build checks (added after /develop)

- [x] Build with two different `SITE_ORIGIN` values (including one with a trailing slash) → `/sitemap.xml`, canonical links, and Open Graph URLs match `SITE_ORIGIN` with no double slash → AC-20, AC-26
- [x] Switch between `USD` and `BDT` on `/pricing`, then reload → prices format via `Intl.NumberFormat('en-US', { style: 'currency', currency })` from `pricing.ts` and reload returns to `USD` → AC-8
- [x] Toggle `isSample` on one entry in `stories.ts` → the Sample story badge tracks only that flag → AC-9
- [x] Open `/privacy` and `/terms` in `next dev` and in `next build` plus `next start` → `Last updated` matches `updatedAt` and the draft banner appears only when `NODE_ENV === 'development'` → AC-12
- [x] Send `POST /api/contact` with `X-Forwarded-For` and mixed case or padded emails → `req.ip` drives both the IP bucket and Turnstile `remoteip`, `normaliseEmail` drives the SHA 256 email bucket, and blank emails fall through to `400 VALIDATION_ERROR` → AC-15
- [x] With a real `TURNSTILE_SECRET_KEY`, test a wrong `action` or (in production) a hostname different from `new URL(APP_ORIGIN).hostname` → `403 CONTACT_CHALLENGE_FAILED` → AC-15
- [x] Start `backend/dist/worker.js` in production with `CONTACT_INBOX_EMAIL` set and `TURNSTILE_SECRET_KEY` unset → worker boots without requiring the Turnstile secret while `server.js` exits until `TURNSTILE_SECRET_KEY` is set → AC-26
- [x] Inspect network requests on `/` and `/pricing` in a production build → zero `/api/*` calls fire (signed in or signed out), marketing routes do not bundle Zod or seller API clients, and mobile Lighthouse scores at least 90 across Performance, Accessibility, Best Practices, and SEO → AC-3, AC-21, AC-24
