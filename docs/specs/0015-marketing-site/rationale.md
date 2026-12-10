# 0015. Rationale: public marketing site

## Context

The product has shipped its seller console (orders, customers, products, payments, dashboard, team invites, password reset), but it has no public face. `/` redirects straight to `/dashboard`, so a visitor who has never heard of the product sees a sign in screen and nothing that explains it, prices it, or builds trust. Scope row 20 asks for nine public pages before launch, with every page reachable from shared navigation and every visitor routed to register or sign in.

Forces that shaped the design:

- **Audience and money.** Sellers are global, mostly on Facebook, WhatsApp, and Instagram, with a strong Bangladesh base. Prices must read in USD and BDT. Subscription billing is deferred, so pricing has to sell a free start without a checkout.
- **Host agnostic deployment.** `AGENTS.md` forbids host specific APIs and requires every host value to come from a validated environment variable. The browser calls only the frontend origin; the Next.js server proxies `/api/*`.
- **Token exposure.** The access token lives in localStorage, and the app's main defence is a strict, self only Content Security Policy. Any third party script that shares a document with the token weakens that defence.
- **Root layout coupling.** `BusinessSettingsProvider` is mounted in the root layout and calls `GET /api/business/me` for any signed in visitor, on any page.
- **Static rendering.** Marketing pages must be fast on mid range phones and index well. The session cannot be read on the server (no session cookie is readable there), so anything that depends on sign in state can only change after hydration.
- **A public write endpoint.** A contact form is the first unauthenticated endpoint that sends email to the team on demand, which invites spam and abuse.
- **Time and team.** Launch is days away, the team is small, content is English only for now, and most copy and numbers do not exist yet.

## Options considered

### Option 1: Static route group inside the existing frontend (chosen)

Add a `(marketing)` route group to the current Next.js app, prerender every page, keep copy in typed content modules, move seller routes into an `(app)` group so the business provider stays out of marketing, and send contact messages through the existing API, queue, and Resend pipeline.

**Pros**: no new service, origin, or design system; reuses the proxy, rate limiter, queue, and email code; static output is fast and cheap.
**Cons**: the route group move touches every seller route; marketing and app releases ship together; content edits need a deploy.

### Option 2: A separate marketing workspace on its own origin

A second app (another Next.js workspace or a static site generator such as Astro) deployed as its own service, usually on the apex domain with the app on a subdomain.

**Pros**: full isolation from the app bundle and CSP; independent release cadence; marketing could pick a lighter framework.
**Cons**: a third service to deploy and monitor; the design system and logo assets are duplicated or extracted into a package first; sign in moves across origins, which complicates the host only, `SameSite=Strict` refresh cookie setup; more operations for a small team days before launch.

### Option 3: Option 1 driven by a headless CMS

The same pages, but copy, plans, stories, and FAQ come from a hosted CMS (Sanity, Contentful, or similar) at build time.

**Pros**: non developers edit copy without a deploy; localisation workflows come built in.
**Cons**: a new vendor, keys, and CSP origins; rebuilds on content change need a webhook into the host's build system, which conflicts with the host agnostic rule; heavy for nine English pages whose content does not exist yet.

### Option 4: A hosted site builder

Webflow, Framer, or similar on its own domain or subdomain, linking into the app.

**Pros**: fastest to design visually; marketing can iterate without engineers.
**Cons**: a monthly cost and a second brand implementation that drifts from `design.md`; cross origin sign in as in Option 2; no shared types or tests; SEO and performance depend on the vendor.

### Sub decisions (short rationale)

- **Contact delivery: email only, no table.** Storing messages would need a migration, a retention policy, and an admin screen nobody has designed. Email with `Reply-To` lets the team answer from their inbox today. Runner up: a `contact_messages` table plus email, worth it once an in app inbox is designed.
- **Spam defence: Turnstile managed mode plus honeypot plus rate limits.** Turnstile shows no image puzzles to most visitors, is free, and its server check is one POST. hCaptcha was the runner up (more puzzles on mobile); reCAPTCHA v3 was rejected for its tracking cookies and consent burden. The honeypot catches crude bots for free and costs no Turnstile call.
- **Fail closed on Turnstile outages.** Accepting unverified messages during an outage reopens the spam path exactly when monitoring is weakest. The page always offers email and WhatsApp, so a visitor is never stuck.
- **CSP scoped to `/contact`, full document loads into the app.** A client side navigation keeps the loaded Turnstile script alive in the same document; a full load into `/login` or `/dashboard` guarantees the app starts under the strict policy. The same rule runs the other way: links into `/contact` are full loads too, because a client side navigation keeps the previous page's policy and would block the widget. Runner up: allowing Turnstile everywhere, rejected because it trusts a third party origin next to the token on every page.
- **Signed in header swap after hydration.** Keeps every page static and lets signed in sellers still read pricing and legal pages. Redirecting `/` for signed in sellers was the runner up; it would flash the marketing page before the redirect and block sellers from Home.
- **Sign up link: `/login?mode=register`.** One small change to the existing page, one auth screen to maintain. Runner up: a new `/register` route reusing the form.
- **Route groups `(app)` and `(marketing)`.** Moving the provider into an `(app)` layout removes an API call and client code from every marketing page without a fragile path check. Runner up: leaving it in the root layout, cheap but wasteful and a Lighthouse cost.
- **Currency: a client toggle over stored USD and BDT amounts.** Geo detection would need request time rendering or a host specific header. Runtime conversion would show odd numbers; set prices per currency instead.
- **Open Graph images from `next/og` at build.** No design asset to maintain, one renderer for nine pages, no font fetch at build. Runner up: one shared static image the team supplies.
- **No analytics in version one.** Considered and explicitly dropped by the engineer to keep the strict CSP, avoid a consent banner, and keep the privacy policy simple.

## Rationale

Option 1 wins on the forces that matter this week. The host agnostic rule and the host only, `SameSite=Strict` refresh cookie both favour a single origin: Options 2 and 4 push sign in across origins and add a service to deploy, and Option 3 needs host build hooks. Reusing the existing proxy, `RedisRateLimitStore`, BullMQ worker, and Resend sender means the only genuinely new backend code is a Turnstile check and an email template, which a small team can ship and operate before launch.

The token exposure force drives the security shape rather than the option choice. Keeping marketing pages free of tokens, scoping the only third party origin to `/contact`, and entering the app by full document loads keeps the app's main defence intact without splitting the site across origins.

The missing content force drives the content modules: copy, prices, and stories do not exist yet, so the build has to ship with clearly marked placeholders and make replacing them a typed, reviewable edit. A CMS can be added later behind the same module shapes if non developers start editing often.
