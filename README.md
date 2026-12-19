# F-Commerce Order Manager

A mobile-first SaaS order management platform for small businesses selling through Facebook, WhatsApp, Instagram, and direct channels.

## Features

### Implemented

- **Authentication & Tenant Isolation**: JWT access tokens with `HttpOnly` `SameSite=Strict` refresh cookies, `AsyncLocalStorage` tenant context, explicit `businessId` scoping, and live database membership checks.
- **Business Profile & Onboarding**: Business setup with currency selection, Cloudflare R2 logo upload, address details, and IANA business timezone support.
- **Team & Staff Invitations**: `OWNER` and `STAFF` roles, hashed single-use invite tokens, role updates, member removal, and background invitation emails via BullMQ and Resend.
- **Customers**: Customer management with phone normalization/search, archive/restore, and order spend and due summaries.
- **Products & Categories**: Product and category management with a variant matrix, SKUs, stock status, low-stock thresholds, Cloudflare R2 image uploads, and archive/restore.
- **Orders**: Fast order creation flow, line item price/name snapshots, status workflow and timeline, in-place editing with optimistic `version` locking, promised delivery deadlines with overdue indicators, a 24-hour duplicate guard, and idempotency keys.
- **Payments**: Append-only payment ledger per order supporting an optional initial payment at creation, subsequent payments, owner-only refunds and reasoned voids, derived payment status and refund-owed tracking, currency-aware methods (including `BKASH` and `NAGAD` for `BDT`), payment-status filtering on `/orders`, and a business-wide `/payments` ledger with date-range totals.

### Planned Roadmap

See [`docs/scope/scope.md`](docs/scope/scope.md) for the full product scope and upcoming features, including:

- Product variant archiving
- OAuth provider login
- Inventory management
- Delivery and shipping tracking
- Expenses and profit calculation
- Dashboard and reports
- Global search and filters
- Notifications, invoice generation, and marketing site

## Tech Stack

- **Runtime & Package Manager**: Node.js 24 LTS (`>=24 <25`), npm 11 (`>=11 <12`) with npm workspaces
- **Frontend (`@f-commerce/frontend`)**: Next.js 16 (App Router), React 19, Tailwind CSS v4 (semantic design tokens, light/dark themes), Lucide icons, Vitest + Testing Library, Playwright E2E
- **Backend (`@f-commerce/backend`)**: Express 5 + TypeScript (ESM, strict mode), PostgreSQL 18 + Drizzle ORM, JWT authentication, BullMQ + Redis 7.4, Resend (invite emails), Cloudflare R2 (images/logos via S3 API), Vitest
- **Shared Contracts (`@f-commerce/contracts`)**: Zod schemas, DTOs, enums, and error types shared across frontend and backend

## Repository Structure & Architecture

```text
f-commerce/
├── frontend/             # Next.js App Router web application (@f-commerce/frontend)
├── backend/              # Express API + BullMQ worker (@f-commerce/backend)
├── packages/
│   └── contracts/        # Shared Zod schemas, DTOs, and error types (@f-commerce/contracts)
├── docs/
│   ├── scope/            # Product roadmap and feature scope
│   └── specs/            # Technical specifications
└── docker-compose.yml    # Local PostgreSQL 18 and Redis 7.4 services
```

- **Clean Architecture (Backend)**: Organized into `domain`, `application`, `infrastructure`, and `presentation` layers with inner layers independent of frameworks, databases, and HTTP transport.
- **Same-Origin API Proxy**: The browser calls the Next.js origin only. The Next.js server proxies `/api/*` requests to `API_ORIGIN`, keeping the refresh cookie host-only and `SameSite=Strict` without needing CORS or `NEXT_PUBLIC_` API URLs in production.

## Prerequisites

- **Node.js** `24.x` (`>=24 <25`)
- **npm** `11.x` (`>=11 <12`)
- **Docker** (with Docker Compose) for local PostgreSQL 18 and Redis 7.4

## Quick Start (Local Development)

1. **Start PostgreSQL and Redis**:

   ```bash
   docker compose up -d
   ```

   This starts PostgreSQL 18 on port `5432` and Redis 7.4 on port `6379`.

2. **Configure environment variables**:

   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env
   ```

   Update `JWT_SECRET`, `JWT_REFRESH_SECRET`, and Cloudflare R2 credentials (`R2_*`) in `backend/.env` (plus `MEDIA_ORIGIN` in `frontend/.env`) when testing image uploads. Leaving `RESEND_API_KEY` and `EMAIL_FROM` blank in development skips email delivery while keeping staff invitation links visible and usable in the UI.

3. **Install dependencies**:

   ```bash
   npm ci
   ```

4. **Run database migrations**:

   ```bash
   npm run db:migrate --workspace @f-commerce/backend
   ```

5. **Start the development stack**:

   ```bash
   npm run dev
   ```

   This launches all three processes concurrently:
   - **Frontend**: `http://localhost:3000`
   - **Backend API**: `http://localhost:4000` (health check at `GET /health`)
   - **Background worker**: BullMQ worker for staff invitation emails

## Environment Variables

All supported environment variables are documented in [`backend/.env.example`](backend/.env.example) and [`frontend/.env.example`](frontend/.env.example).

| Workspace  | Key Variable(s)                                                                                   | Notes                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `frontend` | `API_ORIGIN`, `SITE_ORIGIN`, `TURNSTILE_SITE_KEY`, `MEDIA_ORIGIN`                                 | API proxy origin, public site origin, Turnstile site key, and public R2 media origin for CSP `img-src`.           |
| `backend`  | `PORT`, `NODE_ENV`, `DATABASE_URL`, `REDIS_URL`                                                   | Core runtime, managed Postgres and Redis. On Heroku, keep `DATABASE_URL` unchanged and set `PGSSLMODE=no-verify`. |
| `backend`  | `JWT_SECRET`, `JWT_REFRESH_SECRET`                                                                | Signing secrets for 15-minute access tokens and 7-day refresh tokens.                                             |
| `backend`  | `APP_ORIGIN`, `CORS_ORIGINS`                                                                      | Public app origin used to build invite links; CORS origins when needed.                                           |
| `backend`  | `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`                                                  | Required in `NODE_ENV=production` on both API and worker (`EMAIL_FROM` verified).                                 |
| `backend`  | `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` | Cloudflare R2 (S3-compatible) bucket credentials and public base URL for product images and business logos.       |
| `backend`  | `TEST_DATABASE_URL`, `RATE_LIMIT_DISABLED`                                                        | Optional test DB override and non-production E2E rate-limit escape hatch.                                         |

## Common Scripts & Testing

### Root Workspace Commands

- `npm run dev` — Run frontend, backend API, and BullMQ worker concurrently
- `npm run build` — Build all workspaces (`prebuild` compiles `@f-commerce/contracts` automatically)
- `npm run test` — Run unit and integration test suites across all workspaces
- `npm run lint` — Run ESLint across all workspaces
- `npm run typecheck` — Run TypeScript type checking across all workspaces
- `npm run format` / `npm run format:check` — Format or check formatting with Prettier

### Workspace-Specific Commands

- **Database migrations**:
  - `npm run db:generate --workspace @f-commerce/backend`
  - `npm run db:migrate --workspace @f-commerce/backend`
- **Background invite worker**:
  - `npm run dev:worker --workspace @f-commerce/backend`
  - `npm run start:worker --workspace @f-commerce/backend`
- **Frontend E2E tests (Playwright)**:
  - `npm run e2e --workspace @f-commerce/frontend` (requires PostgreSQL, Redis, and the app stack; set `RATE_LIMIT_DISABLED=true` in non-production environments when running E2E suites)

> [!NOTE]
> Backend integration tests connect to PostgreSQL using `TEST_DATABASE_URL` or default to `DATABASE_URL` with a `-test` suffix (created automatically on first test run).

## Branching & Releases

`main` is production. `staging` is the integration branch where changes are tested live before release.

1. Branch new work from `staging` using the `feat/` prefix.
2. Open every feature pull request against `staging`. `.github/workflows/staging-guard.yml` automatically retargets any pull request opened against another branch, so a pull request aimed at `main` still lands on `staging`.
3. Test the merged result on the live staging deployment.
4. Open a release pull request from `staging` to `main` once staging passes. This is the only pull request `main` accepts.

`main` is protected by the **Main release guard** repository ruleset: changes must go through a pull request, the required `checks` CI status must pass, and force pushes and branch deletion are blocked.

## Deployment

The application code is host-agnostic and deploys as **three independent Node.js 24 processes** to a PaaS, container host, or VM:

1. **Frontend** (`@f-commerce/frontend`): `npm run build` then `npm run start`
2. **Backend API** (`@f-commerce/backend`): `npm run build` then `npm run start` (exposes an unauthenticated, dependency-free `GET /health` probe)
3. **Invite Worker** (`@f-commerce/backend`): `npm run build` then `npm run start:worker`

Each application's `prebuild` script builds `@f-commerce/contracts` automatically. The root `Procfile` is the approved minimal provider-specific exception for Heroku's web, worker, and release processes.

For the complete Vercel, Heroku, Aiven for Valkey, and Cloudflare R2 setup, environment, release, and smoke-test procedure, see [`docs/deployment.md`](docs/deployment.md). Workspace notes are in [`frontend/README.md`](frontend/README.md) and [`backend/README.md`](backend/README.md); invite-specific operating notes are in [`docs/specs/0009-team-staff-invites/deployment.md`](docs/specs/0009-team-staff-invites/deployment.md).

## Documentation

- [`docs/scope/scope.md`](docs/scope/scope.md) — Product scope and feature roadmap
- [`docs/specs/0001-stack-and-architecture.md`](docs/specs/0001-stack-and-architecture.md) — Stack and Clean Architecture specification
- [`frontend/README.md`](frontend/README.md) — Frontend workspace guide
- [`backend/README.md`](backend/README.md) — Backend workspace guide
- [`AGENTS.md`](AGENTS.md) — Engineering conventions, layers, and repository rules
