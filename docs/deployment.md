# Production deployment: Vercel, Heroku, Aiven for Valkey, and Cloudflare R2

This guide deploys the three production processes without changing the browser's same-origin API flow:

| Process          | Provider | Command                                                |
| ---------------- | -------- | ------------------------------------------------------ |
| Next.js frontend | Vercel   | Vercel's Next.js build and runtime                     |
| Express API      | Heroku   | `npm run start --workspace @f-commerce/backend`        |
| BullMQ worker    | Heroku   | `npm run start:worker --workspace @f-commerce/backend` |

Heroku PostgreSQL stores application data. Aiven for Valkey (Redis-compatible) backs BullMQ and the shared rate limiter. Cloudflare R2 stores uploaded business logos and product images, Resend sends email, and Cloudflare Turnstile protects the public contact form.

The root `Procfile` is the only provider-specific repository file. It declares Heroku's `web`, `worker`, and `release` processes. Vercel needs no `vercel.json`.

> [!IMPORTANT]
> This guide uses Heroku's classic Cedar Node buildpack, `heroku/nodejs`. Do not use Fir or the Cloud Native Buildpack path for this npm workspace deployment. The `NODE_BUILD_FLAGS` setting below belongs to the classic buildpack.

## 1. Prepare public URLs and external services

Decide the final frontend, API, and media origins before configuring either application. Examples below use:

- Frontend: `https://app.example.com`
- API: the HTTPS URL assigned to the Heroku app, or its custom API domain
- Media: a Cloudflare R2 custom domain such as `https://media.example.com`

Use origins only, with no `/api` suffix. Prepare these external services:

1. **Resend:** verify the sending domain and create an API key. Use a verified `EMAIL_FROM`, such as `F Commerce <invites@app.example.com>`, and choose the support inbox that receives contact messages.
2. **Cloudflare Turnstile:** create a widget for the final frontend hostname. Add preview hostnames separately if previews need a working contact form. Keep the secret key on Heroku and the site key on Vercel.
3. **Cloudflare R2:** create a bucket for uploaded images, connect a custom domain (for example `https://media.example.com`) for production public read delivery (a `pub-*.r2.dev` development URL is fine for staging/dev, not production), and create a scoped **Object Read & Write** R2 API token limited to that bucket. Record the S3 endpoint (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`), Access Key ID, Secret Access Key, bucket name, and public base URL. Keep credentials only on Heroku, and configure the same public media origin in Vercel's `MEDIA_ORIGIN` so Content-Security-Policy `img-src` allows those images.
4. **JWT secrets:** generate two independent random values of at least 32 bytes, for example with `openssl rand -hex 32`. Never reuse the development defaults.

Do not put secrets in Git, Vercel's public environment variables, logs, or invitation links.

## 2. Create Aiven for Valkey

BullMQ maintains persistent connections and requires `noeviction`. New Aiven for Valkey services default to `noeviction` and use publicly trusted Let's Encrypt TLS certificates, so no custom CA file is needed.

1. Create an Aiven for Valkey service in a cloud region close to your Heroku region (`us` or `eu`) to keep rate-limit checks low-latency. Use a paid plan for production uptime and SLA; Aiven Free is single-node with limited regions, has no SLA, and can be powered off when inactive.
2. In **Service settings → Advanced configuration**, keep `valkey_maxmemory_policy` set to `noeviction`, keep `valkey_ssl` enabled, keep persistence (`valkey_persistence=rdb`) enabled, and set `valkey_timeout` to `0`. Aiven defaults `valkey_timeout` to `300` seconds, which disconnects idle BullMQ connections every five minutes. (Aiven's TLS proxy still resets connections after 12 hours; `ioredis` and BullMQ reconnect automatically.)
3. Copy the **Service URI** (`valkeys://...`) into Heroku's `REDIS_URL` config var. The API and worker use the same value because they share one Heroku app.
4. Keep the hostname in the URL. The backend normalizes `valkeys://` to `rediss://` for `ioredis` and derives the TLS SNI `servername` from the hostname automatically for both BullMQ and rate-limit connections.

Start with one API dyno and one worker dyno. Check Aiven's connection and memory metrics before increasing either count.

## 3. Create Heroku API, worker, and PostgreSQL

### Create the app and database

1. Create one Heroku app for both Node.js processes. Both process types must use the same code and config vars.
2. Attach a Heroku PostgreSQL add-on. Heroku supplies and may rotate its `DATABASE_URL`; never replace that managed value with a hand-built URL.
3. Ensure the app uses the classic `heroku/nodejs` buildpack. Install and build run from the repository root, where the root lockfile and `Procfile` live.
4. Connect the intended GitHub repository and release branch in Heroku, or use your normal Heroku deployment method.

### Configure Heroku

Set all config vars before the first deployment. Uppercase placeholders below must be replaced with real values.

| Config var             | Value                                                                       |
| ---------------------- | --------------------------------------------------------------------------- |
| `NODE_ENV`             | `production`                                                                |
| `NODE_BUILD_FLAGS`     | `--workspace @f-commerce/backend`                                           |
| `TRUST_PROXY_HOPS`     | `2` (Vercel `/api/*` rewrite proxy plus Heroku router; defaults to `1`)     |
| `DATABASE_URL`         | Supplied by Heroku PostgreSQL; leave unchanged                              |
| `PGSSLMODE`            | `no-verify` for Heroku's managed Postgres certificate setup                 |
| `REDIS_URL`            | Aiven for Valkey Service URI (`valkeys://` or `rediss://`)                  |
| `JWT_SECRET`           | Independent random secret, at least 32 bytes                                |
| `JWT_REFRESH_SECRET`   | A second independent random secret, at least 32 bytes                       |
| `APP_ORIGIN`           | Final frontend origin, for example `https://app.example.com`                |
| `CORS_ORIGINS`         | Final frontend origin; keep the allowlist narrow                            |
| `RESEND_API_KEY`       | Resend API key                                                              |
| `EMAIL_FROM`           | Verified Resend sender                                                      |
| `EMAIL_REPLY_TO`       | Optional reply-to address                                                   |
| `CONTACT_INBOX_EMAIL`  | Support inbox for public contact messages                                   |
| `TURNSTILE_SECRET_KEY` | Secret key paired with the Vercel site key                                  |
| `R2_ENDPOINT`          | Cloudflare R2 S3 endpoint (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`) |
| `R2_ACCESS_KEY_ID`     | Bucket-scoped R2 API token Access Key ID                                    |
| `R2_SECRET_ACCESS_KEY` | Bucket-scoped R2 API token Secret Access Key                                |
| `R2_BUCKET_NAME`       | Cloudflare R2 bucket name                                                   |
| `R2_PUBLIC_BASE_URL`   | Public R2 origin (recommended custom domain `https://media.example.com`)    |
| `RATE_LIMIT_DISABLED`  | `false`; the application ignores the escape hatch in production             |
| `TEST_DATABASE_URL`    | Leave unset in production                                                   |
| `PORT`                 | Leave unset; Heroku supplies it                                             |

`NODE_BUILD_FLAGS` is essential in this monorepo. The root `build` script passes it to `npm run build`, so with `--workspace @f-commerce/backend` only the backend workspace and its shared contracts dependency build. Without it, Heroku also tries to build the frontend and needs frontend build variables.

The nonsecret settings can be applied together:

```bash
heroku config:set \
  NODE_ENV=production \
  NODE_BUILD_FLAGS="--workspace @f-commerce/backend" \
  TRUST_PROXY_HOPS=2 \
  PGSSLMODE=no-verify \
  APP_ORIGIN="https://app.example.com" \
  CORS_ORIGINS="https://app.example.com" \
  RATE_LIMIT_DISABLED=false \
  --app YOUR_HEROKU_APP
```

Setting `TRUST_PROXY_HOPS=2` accounts for both hops in the Vercel → Heroku proxy chain so per-IP rate limits and Turnstile `remoteip` see the real visitor IP instead of Vercel's egress IP. Note that when the Heroku API URL is publicly reachable directly, trusting two hops lets a direct caller supply the leftmost `X-Forwarded-For` entry; restrict direct API access at the network or edge layer (for example Heroku Private Spaces or an authenticated proxy header) if you need strict spoofing resistance against direct-to-Heroku traffic.

Use Heroku's encrypted config var interface for URLs and secrets. The root `Procfile` supplies:

```text
web: npm run start --workspace @f-commerce/backend
worker: npm run start:worker --workspace @f-commerce/backend
release: npm run db:migrate --workspace @f-commerce/backend
```

The release phase applies migrations before new web and worker dynos start. A failed migration stops the release. Do not run a second manual migration as part of the normal release.

### Deploy and scale

For the first deployment, create and configure the resources above, then deploy the selected branch. For later releases:

1. Capture a database backup:

   ```bash
   heroku pg:backups:capture --app YOUR_HEROKU_APP
   ```

2. Deploy the backend release. Heroku runs migrations in the release phase.
3. Ensure both process types are running. A worker declared in a Procfile does not scale up automatically:

   ```bash
   heroku ps:scale web=1 worker=1 --app YOUR_HEROKU_APP
   heroku ps --app YOUR_HEROKU_APP
   ```

4. Inspect the release and logs before continuing:

   ```bash
   heroku releases --app YOUR_HEROKU_APP
   heroku logs --tail --app YOUR_HEROKU_APP
   ```

The API verifies PostgreSQL before binding its port. `/health` itself deliberately has no database or Redis dependency, so also check logs and perform the end-to-end checks below.

## 4. Deploy the frontend to Vercel

1. Import the same GitHub repository into Vercel.
2. Set **Root Directory** to `frontend`.
3. Keep Vercel's Next.js framework preset and default install/build commands. The workspace `prebuild` builds `packages/contracts` automatically.
4. Keep **Include source files outside the Root Directory** enabled so Vercel can access the root lockfile and shared contracts workspace.
5. Add these environment variables to **Production**. Configure separate API and site origins for Preview if preview deployments are enabled; do not accidentally point previews at production data.

| Environment variable | Production value                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `API_ORIGIN`         | Public Heroku API origin, with no `/api` suffix                                               |
| `SITE_ORIGIN`        | Final frontend origin, for example `https://app.example.com`                                  |
| `TURNSTILE_SITE_KEY` | Public site key paired with Heroku's Turnstile secret                                         |
| `MEDIA_ORIGIN`       | Public HTTPS R2 media origin matching `R2_PUBLIC_BASE_URL` (e.g. `https://media.example.com`) |

All four are needed for a production build. `API_ORIGIN` makes the Next.js server proxy `/api/*` to Heroku. `SITE_ORIGIN` controls metadata, canonical URLs, sitemap entries, and robots output. `MEDIA_ORIGIN` adds the public R2 origin to Content-Security-Policy `img-src`. Neither API secrets nor a `NEXT_PUBLIC_` API URL are needed.

Deploy the selected release branch. If any of these values changes later, update Vercel's environment and redeploy the frontend so the build picks it up.

## 5. Verify production

Run these checks against the real production origins:

1. `GET https://YOUR_API_ORIGIN/health` returns HTTP 200.
2. The frontend home page, login page, contact page, `/robots.txt`, and `/sitemap.xml` load from the frontend origin.
3. Register or sign in, refresh the page, and confirm the session remains valid. Browser API requests must go only to the frontend origin.
4. Create or update a small test record and confirm it persists after an API restart.
5. Upload a test logo or product image and confirm Cloudflare R2 public delivery works (no CSP `img-src` block in browser DevTools).
6. Submit the contact form and confirm Turnstile verification plus delivery to `CONTACT_INBOX_EMAIL`.
7. Invite a test staff member, accept the invitation, and confirm the email arrives. Watch the worker log for failed or stalled jobs.
8. Confirm Heroku shows both `web` and `worker` at one dyno, and Aiven metrics show healthy connections without repeated 5-minute disconnects or memory pressure.
9. Check canonical URLs and sitemap entries use `SITE_ORIGIN`, not a local or temporary URL.

Remove production test data when it is no longer needed. Invitation URLs contain secrets; do not paste them into logs or tickets.

## Custom domains and configuration changes

When adding or changing a domain:

1. Configure DNS and HTTPS at Vercel, Heroku, or Cloudflare R2.
2. Update Vercel `SITE_ORIGIN` and `MEDIA_ORIGIN`, Heroku `APP_ORIGIN`, `CORS_ORIGINS`, and `R2_PUBLIC_BASE_URL`, and the Turnstile hostname list.
3. Keep Vercel `API_ORIGIN` aligned with the current API origin and `MEDIA_ORIGIN` aligned with `R2_PUBLIC_BASE_URL`.
4. Redeploy the frontend. Heroku restarts on config changes and may run the release phase again.

A Heroku rollback does not roll back database migrations or data. Keep the pre-release backup and assess migration compatibility before rolling back code. Vercel can serve an earlier frontend deployment while the API remains compatible.

## Local production-build check

From the repository root, install with `npm ci`. Build the backend exactly as Heroku does:

```bash
NODE_BUILD_FLAGS="--workspace @f-commerce/backend" npm run build
```

Build the frontend with nonsecret public placeholders for its required origins and site key:

```bash
API_ORIGIN=https://api.example.com \
SITE_ORIGIN=https://app.example.com \
TURNSTILE_SITE_KEY=YOUR_SITE_KEY \
MEDIA_ORIGIN=https://media.example.com \
npm run build --workspace @f-commerce/frontend
```

Use a real Turnstile site key for the deployed build. The local command only checks compilation and rendering; it does not verify provider connectivity.
