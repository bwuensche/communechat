# Plugins Service Dockerfile
# Build from repo root: docker build -f services/plugins/Dockerfile .

# Stage 1: Install dependencies with pnpm
FROM node:22-slim AS deps
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/permissions/package.json packages/permissions/
COPY services/plugins/package.json services/plugins/

RUN pnpm install --frozen-lockfile

# Stage 2: Build with bun
FROM oven/bun:1 AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/services/plugins/node_modules ./services/plugins/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/permissions packages/permissions
COPY services/plugins services/plugins
COPY tsconfig.base.json ./

# Externalize QuickJS WASM packages - they contain .wasm files that can't be bundled
RUN bun build ./services/plugins/src/index.ts \
    --outdir=./services/plugins/dist \
    --target=bun \
    --external @jitl/quickjs-ng-wasmfile-release-sync \
    --external @sebastianwessel/quickjs

# Resolve pnpm symlinks for externalized packages into a flat node_modules.
# The pnpm virtual store for @sebastianwessel/quickjs contains the full
# transitive dep tree (quickjs-emscripten-core, memfs, rate-limiter-flexible, etc.)
# Copy it wholesale so we don't miss any transitive deps.
RUN mkdir -p /runtime_modules/@jitl /runtime_modules/@sebastianwessel && \
    cp -rL /app/services/plugins/node_modules/@jitl/quickjs-ng-wasmfile-release-sync \
           /runtime_modules/@jitl/quickjs-ng-wasmfile-release-sync && \
    cp -rL /app/node_modules/.pnpm/@sebastianwessel+quickjs@*/node_modules/@sebastianwessel/quickjs \
           /runtime_modules/@sebastianwessel/quickjs && \
    cd /app/node_modules/.pnpm/@sebastianwessel+quickjs@*/node_modules && \
    for pkg in */; do \
      case "$pkg" in @*) continue;; esac; \
      cp -rL "$pkg" /runtime_modules/; \
    done

# Stage 3: Runtime
FROM oven/bun:1-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends wget && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=build /app/services/plugins/dist ./dist
COPY --from=build /app/services/plugins/package.json ./
# Copy dereferenced QuickJS WASM runtime dependencies
COPY --from=build /runtime_modules ./node_modules

USER bun
EXPOSE 3003

CMD ["bun", "run", "dist/index.js"]
