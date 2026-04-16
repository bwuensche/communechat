# Web App Dockerfile
# Build from repo root: docker build -f apps/web/Dockerfile .

# Stage 1: Install dependencies with pnpm
FROM node:22.22.2-slim@sha256:f3a68cf41a855d227d1b0ab832bed9749469ef38cf4f58182fb8c893bc462383 AS deps
RUN npm install -g pnpm@10.33.0
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/permissions/package.json packages/permissions/
COPY packages/design-system/package.json packages/design-system/
COPY apps/gateway/package.json apps/gateway/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

# Stage 2: Build the app
FROM node:22.22.2-slim@sha256:f3a68cf41a855d227d1b0ab832bed9749469ef38cf4f58182fb8c893bc462383 AS build
RUN npm install -g pnpm@10.33.0
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=deps /app/apps/gateway/node_modules ./apps/gateway/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/permissions packages/permissions
COPY packages/design-system packages/design-system
# Gateway source needed for Hono RPC type inference (AppType import)
COPY apps/gateway apps/gateway
# Scripts dir needed by gateway/src/index.ts import
COPY scripts scripts
COPY apps/web apps/web
COPY tsconfig.base.json ./

WORKDIR /app/apps/web
RUN pnpm build

# Stage 3: Serve with nginx (non-root)
FROM nginxinc/nginx-unprivileged:1.28-alpine@sha256:7377697a821c131a924a7105fafbe7414db4e9fcc77a6f08f776f33f141ec3f8 AS runtime

COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infrastructure/docker/nginx/default.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
