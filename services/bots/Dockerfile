# Bots Service Dockerfile
# Build from repo root: docker build -f services/bots/Dockerfile .

# Stage 1: Install dependencies with pnpm
FROM node:22-slim AS deps
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/permissions/package.json packages/permissions/
COPY services/bots/package.json services/bots/

RUN pnpm install --frozen-lockfile

# Stage 2: Build with bun
FROM oven/bun:1 AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/services/bots/node_modules ./services/bots/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/permissions packages/permissions
COPY services/bots services/bots
COPY tsconfig.base.json ./

RUN bun build ./services/bots/src/index.ts --outdir=./services/bots/dist --target=bun

# Stage 3: Runtime
FROM oven/bun:1-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends wget && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=build /app/services/bots/dist ./dist
COPY --from=build /app/services/bots/package.json ./

USER bun
EXPOSE 3004

CMD ["bun", "run", "dist/index.js"]
