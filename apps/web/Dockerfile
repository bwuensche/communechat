# Web App Dockerfile
# Build from repo root: docker build -f apps/web/Dockerfile .

# Stage 1: Install dependencies with pnpm
FROM node:22-slim AS deps
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/design-system/package.json packages/design-system/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

# Stage 2: Build the app
FROM node:22-slim AS build
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules

COPY packages/types packages/types
COPY packages/utils packages/utils
COPY packages/design-system packages/design-system
COPY apps/web apps/web
COPY tsconfig.base.json ./

WORKDIR /app/apps/web
RUN pnpm build

# Stage 3: Serve with nginx
FROM nginx:alpine AS runtime

COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infrastructure/docker/nginx/default.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
