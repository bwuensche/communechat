# Gateway Dockerfile
# Build from repo root: docker build -f apps/gateway/Dockerfile .

# Stage 1: Install dependencies with pnpm
FROM node:22-slim AS deps
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/permissions/package.json packages/permissions/
COPY apps/gateway/package.json apps/gateway/

RUN pnpm install --frozen-lockfile

# Stage 2: Build with bun
FROM oven/bun:1 AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/gateway/node_modules ./apps/gateway/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/permissions packages/permissions
COPY apps/gateway apps/gateway
COPY tsconfig.base.json ./

RUN bun build ./apps/gateway/src/index.ts --outdir=./apps/gateway/dist --target=bun \
    --external sharp --external argon2 --external music-metadata

# Stage 3: Runtime
FROM oven/bun:1-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    libvips42 wget python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=build /app/apps/gateway/dist ./dist

# Use runtime-specific package.json without workspace dependencies
COPY apps/gateway/runtime-package.json ./package.json

# Install native modules with correct bindings for this platform
RUN bun install --production

USER bun
EXPOSE 3000

CMD ["bun", "run", "dist/index.js"]
