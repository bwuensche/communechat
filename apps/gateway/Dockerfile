# Gateway Dockerfile
# Build from repo root: docker build -f apps/gateway/Dockerfile .

# Stage 1: Install dependencies with pnpm
FROM node:22.22.2-slim@sha256:f3a68cf41a855d227d1b0ab832bed9749469ef38cf4f58182fb8c893bc462383 AS deps
RUN npm install -g pnpm@10.33.0
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/permissions/package.json packages/permissions/
COPY packages/gateway-shared/package.json packages/gateway-shared/
COPY apps/gateway/package.json apps/gateway/

RUN pnpm install --frozen-lockfile

# Stage 2: Build with bun
FROM oven/bun:1.3.12@sha256:8956c7667fa17beb6e3c664115e66bdacfe502da5d99603626e74c197bdef160 AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/gateway/node_modules ./apps/gateway/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/permissions packages/permissions
COPY packages/gateway-shared packages/gateway-shared
COPY apps/gateway apps/gateway
COPY tsconfig.base.json ./

RUN bun build ./apps/gateway/src/index.ts --outdir=./apps/gateway/dist --target=bun \
    --external sharp --external argon2 --external music-metadata

# Standalone hash-password utility for infrastructure scripts (create-admin.sh).
# Uses canonical ARGON2_OPTIONS from @commune/gateway-shared — no hardcoded params.
RUN bun build ./apps/gateway/src/hash-password.ts --outfile=./apps/gateway/dist/hash-password.js --target=bun \
    --external argon2

# Stage 3: Runtime
FROM oven/bun:1.3.12-slim@sha256:d3c7094c144dd3975d183a4dbc4ec0a764223995bff73290d983edb47043a75f AS runtime
WORKDIR /app

COPY --from=build /app/apps/gateway/dist ./dist

# Use runtime-specific package.json without workspace dependencies
COPY apps/gateway/runtime-package.json ./package.json

# Install native modules then remove build tools in a single layer
# to prevent toolchain from persisting in image layers
RUN apt-get update && apt-get install -y --no-install-recommends \
    libvips42 python3 make g++ \
    && bun install --production \
    && apt-get purge -y --auto-remove python3 make g++ \
    && rm -rf /var/lib/apt/lists/* /tmp/* /root/.bun

USER bun
EXPOSE 3000

CMD ["bun", "run", "dist/index.js"]
