<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Overview

The Next.js UI runs on port 3000 and uses server components by default. It imports only from `@f-commerce/contracts`.

## Commands

```bash
npm run dev        # start dev server (frontend on 3000, backend on 4000)
npm run build      # next build
npm run lint       # ESLint over the whole workspace
npm run test       # Vitest unit tests
npm run e2e        # Playwright end to end tests
```

## Conventions

- Keep components pure; avoid imperative DOM calls.
- Use named exports only; no `any` types.
- Prefer server components for data fetching; stream data to the client.
- Design system: build all UI to `design.md` (art direction and the maximalist product bar); token values live in CSS.
- Styling: Tailwind CSS v4 is configured in `src/app/globals.css` with `@import 'tailwindcss'`, not a JavaScript config. Use the semantic tokens exposed there (`bg-canvas`, `bg-surface`, `bg-surface-muted`, `text-ink`, `text-body`, `text-muted`, `border-border`, `text-sky`, `bg-sky-soft`, and the success, warning, and danger tokens) instead of raw colors or arbitrary values. Dark mode is the `data-theme='dark'` variable set; do not add `dark:` variants. There is no `cn` helper, so build class strings with template literals and keep static classes literal. Compose screens from `src/components/ui/primitives.tsx` before adding a new primitive.
- Icons: import named icons from `lucide-react`. Decorative icons get `aria-hidden="true"` and an explicit size, 18 in navigation and 16 inline. An icon only control uses `IconButton` with a `label`; the icon never carries the accessible name. The `lucide-icons` skill covers advanced usage.
- Browser code calls the API through relative `/api/...` paths only. Never hardcode a backend host in client code; the Next.js server proxies `/api/*` to `API_ORIGIN`, and `API_ORIGIN` comes from the environment.
- Read business settings (currency, timezone) from `BusinessSettingsProvider` in `src/components/business/business-settings-provider.tsx`, the one client provider mounted in the root layout. Do not fetch `GET /api/business/me` from a screen just to format money or dates. When the provider gains settings, extend its per-business cache and its auth subscription rather than adding a second request.

## Authentication lifecycle

- `useRequireAuth` returns `ready`. Render nothing until it is true; the server render and hydration both report not ready, so this also prevents a signed out flash.
- `apiFetch` attaches the stored access token and business id. On a `401` it calls `/api/auth/refresh` once, stores the new access token, and replays the original request once. Auth routes (`/api/auth/...`) are never refreshed, except the protected profile routes under `/api/auth/me`, which use normal access tokens and do refresh on `401`.
- A `400` or `401` from the refresh clears the session, and the guard sends the user to `/login`. An unreachable refresh keeps the session, so a later request can try again.
- A `403` with `BUSINESS_ACCESS_DENIED` clears the session. `logout` clears the local session even when the API is unreachable.

## Gotchas

- The dev server defaults to port 3000 for Next and port 4000 for the Express backend.
- Do not edit `package-lock.json` directly; run `npm ci` to sync the monorepo lockfile.
- Run the e2e suite from the frontend workspace after installing Playwright browsers.
- Dates and times have one owner: the business timezone. Render every timestamp with `formatDateTime(value, timeZone)` from `src/lib/catalog-format.ts`, and compare a stored `YYYY-MM-DD` date with `todayInTimeZone(timeZone)` from `src/lib/timezone.ts`. Greet with `formatBusinessGreeting(timeZone, now)` from the same file so the shell follows the business hour, never the browser hour. Never use the browser's local day, `toLocaleDateString()`, or `new Date()` day math for the Overdue badge or the delivery date warning. Render nothing for those until the provider's mounted flag is true, so the server and hydration render match.
- The stored `deliveryDeadline` is a plain calendar day. Format it with `formatDateOnly` and never pass it through a timestamp, or the day shifts across zones.
- The invite page at `src/app/(app)/invite/[token]/page.tsx` is public and carries a secret in the URL. It sits outside the auth guard, and `next.config.ts` gives those routes `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex`; never log or persist the token. When the API answers `BUSINESS_ACCESS_DENIED`, the client clears the active business and returns the browser to sign in (`src/lib/auth-client.ts` and `src/lib/auth-guard.ts`).
- `src/components/theme/theme-script.ts` runs synchronously in `src/app/layout.tsx` before first paint to set `data-theme`, mirroring `getStoredTheme` in `src/components/theme/theme.tsx`. Keep both in sync if the storage key or fallback changes. In `ThemeBoundary` the server snapshot of `useSyncExternalStore` must stay `null` (the context still resolves `null` to `'light'`), so hydration never writes `data-theme` over the value the script already set before paint. Swap theme specific assets (such as `.app-logo-light` and `.app-logo-dark` in `src/app/globals.css`) through `:root[data-theme='dark']` CSS rules rather than React `hidden` state.
- The repository root `eslint.config.mjs` delegates `frontend/**` via `basePath: 'frontend'` with `settings.next.rootDir`, and `eslint-config-next/core-web-vitals` already registers `react-hooks`, so do not add a duplicate `eslint-plugin-react-hooks` plugin entry in `frontend/eslint.config.mjs`.
- `BusinessSettingsProvider` also exposes the live database verified `role` (`OWNER` or `STAFF`), the signed in user's `name` and `email`, and `needsNameConfirmation` from `GET /api/business/me`. Gate owner only UI controls (such as refunds and voids) from that provider role instead of decoding the JWT, filter payment write selects with `availablePaymentMethods(currency)`, and keep all eight methods on ledger filter selects.
- Product responses split variants into `variants` (matrix rows, both active and archived) and `setAsideVariants` (outside the matrix, always archived). Any picker or active variant UI must filter `variants` on `archivedAt === null`, keep archived order lines showing their stored label with a text `Archived` badge, and reuse `formatVariantCount` from `src/lib/catalog-format.ts` (which returns `null` for non variant products even when `setAsideVariants` is not empty).
- Public password reset screens (`/forgot-password`, `/reset-password`) call `useRequireAuth({ redirectAuthenticated: false })`, call `/api/auth/password-reset/*` through `fetchWithTimeout` in `src/lib/password-reset-client.ts` (never `apiFetch`, so no stale bearer token or refresh attempt runs), and carry `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex, nofollow` in `next.config.ts`. On `/reset-password`, read `location.hash` once inside a `useRef` guard before calling `history.replaceState` so React Strict Mode double effects do not lose the token.
- Routes split by group, and the group decides the metadata. The nine public pages live in `src/app/(marketing)/` with one layout; every seller and auth route lives in `src/app/(app)/`, whose layout mounts `BusinessSettingsProvider` and sets `robots: { index: false, follow: false }`. Put a new page in the right group, because a page outside both would render without the provider and without `noindex`. Marketing copy lives in typed modules under `src/content/marketing/`, not inline in the page, and the page list is `MARKETING_ROUTES` in `src/lib/marketing-routes.ts` (`sitemap.ts` and `robots.ts` read it).
- Two kinds of link must be plain anchors, never `next/link`: a link into the app from a marketing page (`/login`, `/login?mode=register`, `/dashboard`) and a link to `/contact` from any page. A client side navigation keeps the loaded document, so the app would start under the Turnstile policy and a navigation into `/contact` would keep the previous page's policy and block the widget (spec 0015 AC-4). `HardNavLink` in `src/components/marketing/hard-nav-link.tsx` is the shared anchor. The home links in `AuthPageFrame` (clickable brand and Back to home, shared by `/login`, `/forgot-password`, and `/reset-password`) also use `HardNavLink` so they leave the `(app)` layout with a full document load.
- `SITE_ORIGIN`, `TURNSTILE_SITE_KEY`, and `MEDIA_ORIGIN` come from the environment through `src/lib/site-env.ts` and `next.config.ts`. Production builds fail without them, and CI passes placeholder origins and the Cloudflare always pass test key. Marketing metadata and Open Graph images read `SITE_ORIGIN` for `metadataBase`, canonical URLs, `sitemap.ts`, and `robots.ts`, so never hardcode a site host. `MEDIA_ORIGIN` adds the public object-storage origin (for example a Cloudflare R2 custom domain) to CSP `img-src`. `/contact` is the only path whose CSP adds Cloudflare Turnstile to `script-src` and `frame-src`.
- The public marketing site presents email as the only contact channel: `/contact`, the contact fallbacks, the FAQ copy, and the privacy copy name email only. The signed in `/support` page in `(app)` lists every support channel (email, WhatsApp, Facebook, and the Facebook group) from `SITE_CONTENT` and is linked from the secondary shell navigation in `src/components/shell/shell.tsx`.
