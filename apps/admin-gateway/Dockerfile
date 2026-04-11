# Admin Gateway Dockerfile
# Build from repo root: docker build -f apps/admin-gateway/Dockerfile .

FROM node:22.22.0-slim AS deps
RUN npm install -g pnpm@10.33.0
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/gateway-shared/package.json packages/gateway-shared/
COPY apps/admin-gateway/package.json apps/admin-gateway/

RUN pnpm install --frozen-lockfile

FROM oven/bun:1.3.11 AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/admin-gateway/node_modules ./apps/admin-gateway/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/gateway-shared packages/gateway-shared
COPY apps/admin-gateway apps/admin-gateway
COPY tsconfig.base.json ./

RUN bun build ./apps/admin-gateway/src/index.ts --outdir=./apps/admin-gateway/dist --target=bun \
    --external argon2

FROM oven/bun:1.3.11-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=build /app/apps/admin-gateway/dist ./dist
COPY apps/admin-gateway/runtime-package.json ./package.json

RUN bun install --production

USER bun
EXPOSE 3005

CMD ["bun", "run", "dist/index.js"]
