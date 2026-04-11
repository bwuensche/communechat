# Admin Web Dockerfile
# Build from repo root: docker build -f apps/admin/Dockerfile .

FROM node:22.22.0-slim AS deps
RUN npm install -g pnpm@10.33.0
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY packages/gateway-shared/package.json packages/gateway-shared/
COPY packages/design-system/package.json packages/design-system/
COPY apps/admin/package.json apps/admin/
COPY apps/admin-gateway/package.json apps/admin-gateway/

RUN pnpm install --frozen-lockfile

FROM node:22.22.0-slim AS build
RUN npm install -g pnpm@10.33.0
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/admin/node_modules ./apps/admin/node_modules
COPY --from=deps /app/apps/admin-gateway/node_modules ./apps/admin-gateway/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/db packages/db
COPY packages/gateway-shared packages/gateway-shared
COPY packages/design-system packages/design-system
COPY apps/admin-gateway apps/admin-gateway
COPY apps/admin apps/admin
COPY tsconfig.base.json ./

WORKDIR /app/apps/admin
RUN pnpm build

FROM nginx:1.28.3-alpine AS runtime

COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
COPY infrastructure/docker/nginx/default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
