# Backend

The Express API for F Commerce Order Manager. Workspace conventions and commands live in `AGENTS.md`; architecture and deployment decisions live in `docs/specs/0001-stack-and-architecture.md`.

## Deployment

The API is host agnostic and must build and run on any Node.js 24 platform: a managed PaaS, a container host, or a plain VM.

- Install from the repository root with `npm ci`.
- Build this workspace: `npm run build --workspace @f-commerce/backend`. Its `prebuild` script builds `packages/contracts` first, so no separate contracts step is needed.
- Apply migrations before the first start on a new database: `npm run db:migrate --workspace @f-commerce/backend`.
- Start it with `npm run start --workspace @f-commerce/backend` (`node dist/server.js`).
- Set the backend variables from `backend/.env.example`. `PORT` normally comes from the host, set `NODE_ENV=production` so the refresh cookie is `Secure`, and replace the development JWT secrets. Follow the managed database provider's TLS guidance: on Heroku, leave its managed `DATABASE_URL` unchanged and set `PGSSLMODE=no-verify`.
- Expose `/health` to the platform probe. It answers without PostgreSQL or Redis, so it only shows that the process is up.
- The server verifies the database connection before it binds the port, so a bad `DATABASE_URL` fails the deploy instead of serving errors.
- Keep application code provider agnostic. The root `Procfile` is the approved minimal exception for Heroku's web, worker, and release processes. On Heroku's classic Node buildpack, set `NODE_BUILD_FLAGS="--workspace @f-commerce/backend"` so the root build does not also build the frontend.

For the complete Vercel, Heroku, Aiven for Valkey, and Cloudflare R2 procedure, see [`docs/deployment.md`](../docs/deployment.md).
