FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY . .
RUN npm ci
RUN npm run build --workspace @f-commerce/backend

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json

RUN npm ci --omit=dev --include-workspace-root --workspace @f-commerce/backend --workspace @f-commerce/contracts

COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/backend/dist backend/dist
COPY --from=build /app/backend/src backend/src
COPY --from=build /app/backend/drizzle backend/drizzle
COPY --from=build /app/backend/drizzle.config.ts backend/drizzle.config.ts
COPY --from=build /app/backend/tsconfig.json backend/tsconfig.json

CMD ["npm", "run", "start", "--workspace", "@f-commerce/backend"]
