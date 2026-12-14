This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font/google`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to load DM Sans and IBM Plex Mono, with local system fallbacks.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

## Deployment

The app is host agnostic and must build and run on any Node.js 24 platform: a managed PaaS, a container host, or a plain VM.

- Install from the repository root with `npm ci`.
- Build and start this workspace: `npm run build --workspace @f-commerce/frontend`, then `npm run start --workspace @f-commerce/frontend` (`next start`). The workspace `prebuild` script builds `packages/contracts` first, so no separate contracts step is needed.
- Set `API_ORIGIN` to the deployed API origin. The Next.js server proxies `/api/*` to it, so the browser only ever calls this app's own origin and no CORS or public API URL is involved. A production build fails when it is unset or is not an absolute `http` or `https` URL.
- Set `SITE_ORIGIN` to the public frontend origin for metadata, canonical URLs, sitemap entries, and robots output. Set `TURNSTILE_SITE_KEY` to the public key paired with the API's Turnstile secret. Set `MEDIA_ORIGIN` to the public HTTPS media origin (for example your Cloudflare R2 custom domain `https://media.example.com`) so Content-Security-Policy `img-src` allows uploaded logos and product photos. All three are required for production builds.
- There is no dedicated health route; point the platform probe at `/`.
- No Vercel config file is needed. Import the repository, set Vercel's Root Directory to `frontend`, keep the default Next.js commands, and include source files outside that directory for the shared contracts workspace.

For the complete Vercel, Heroku, Aiven for Valkey, and Cloudflare R2 procedure, see [`docs/deployment.md`](../docs/deployment.md). See the [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for general framework details.
