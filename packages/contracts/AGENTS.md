# Contracts

## Overview

The contracts package contains shared TypeScript DTOs, Zod schemas, enums, and API error types. It is the boundary shared by the frontend and backend and must not import application, domain, infrastructure, or presentation code.

## Key files

| File                  | Owns                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------- |
| `src/index.ts`        | Shared response schemas and inferred types                                              |
| `src/auth.ts`         | Auth credentials, `NewPasswordSchema` (8 to 128 characters), and password reset schemas |
| `src/business.ts`     | Business profile schemas, audit constants, `TimezoneSchema`, and `resolveTimeZone`      |
| `src/email.ts`        | Shared `EmailSchema`: trim, lowercase, and 254 character bound                          |
| `src/name.ts`         | Shared person and business name validators and the 120 character bound                  |
| `src/team.ts`         | Team member, invitation, accept, and role schemas shared by the API and UI              |
| `src/datetime.ts`     | Shared calendar date schemas (`IsoDateSchema`, `CreateOptionalDateSchema`)              |
| `src/payment.ts`      | Payment methods, currency filter helper, ledger schemas, audit actions, and errors      |
| `src/dashboard.ts`    | Dashboard range, query, snapshot, section, and error schemas                            |
| `src/index.test.ts`   | Contract validation tests                                                               |
| `tsconfig.build.json` | Production build program; excludes `src/**/*.test.ts` so `dist/` ships no test code     |
| `package.json`        | Package exports and scripts                                                             |

## Commands

Run from the repository root with npm workspaces:

```bash
npm run build --workspace @f-commerce/contracts
npm run lint --workspace @f-commerce/contracts
npm run typecheck --workspace @f-commerce/contracts
npm run test --workspace @f-commerce/contracts
```

## Conventions

- Keep runtime validation in Zod schemas and derive TypeScript types from those schemas where practical.
- Export only DTOs, schemas, enums, and API error types.
- Keep this package independent from backend internals and frontend components.
- Use native ESM, strict TypeScript, and named exports.
- Validate timezones through `TimezoneSchema`, never a bare string. It trims, bounds to 64 characters, rejects fixed offsets and abbreviations, and stores the runtime's canonical ID from `resolveTimeZone`. A response schema that must read a legacy or corrupt value checks presence only, so a bad stored value cannot fail a read.
- Normalize every email field through `EmailSchema` from `src/email.ts` (aliased as `TeamEmailSchema`). It trims, lowercases, and bounds the address to 254 characters, so casing or surrounding spaces never split an account or an invitation.
- Validate person and business names through `PersonNameSchema` and `BusinessNameSchema` from `src/name.ts`. They trim, require 1 to 120 characters, and reject control characters and Unicode line breaks. Write schemas use them; response schemas that must read legacy stored values stay permissive.
- Consumers resolve types from `src/index.ts` but runtime values from `dist/index.js` (the `package.json` exports map), so this workspace must be built before an application build or start. The applications' `prebuild` and `pretest` scripts do that automatically, and the frontend also keeps a `predev`. The backend dev server instead runs with `--conditions=tsx-dev`, and the exports map serves `src/index.ts` under that condition, so backend dev runs without a contracts build.
- Validate calendar day fields (such as `deliveryDeadline` and `paymentDate`) through `IsoDateSchema` or `CreateOptionalDateSchema` from `src/datetime.ts` so every route shares one real calendar date check.
- Validate new passwords through `NewPasswordSchema` from `src/auth.ts` (8 to 128 characters) on registration, invite acceptance, password reset, and any future password write route.

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite._
