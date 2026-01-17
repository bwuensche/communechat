# Bomberman Service Dockerfile
FROM oven/bun:1 as base
WORKDIR /app

# Install dependencies
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/db/package.json packages/db/
COPY packages/types/package.json packages/types/
COPY services/bomberman/package.json services/bomberman/

RUN npm install -g pnpm && pnpm install --frozen-lockfile

# Build
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/types/node_modules ./packages/types/node_modules
COPY --from=deps /app/services/bomberman/node_modules ./services/bomberman/node_modules
COPY packages/db packages/db
COPY packages/types packages/types
COPY services/bomberman services/bomberman
COPY tsconfig.json ./

WORKDIR /app/services/bomberman
RUN bun build ./src/index.ts --outdir=./dist --target=bun

# Run
FROM base AS run
WORKDIR /app/services/bomberman
COPY --from=build /app/services/bomberman/dist ./dist
COPY --from=build /app/services/bomberman/package.json ./

USER bun
EXPOSE 3005

CMD ["bun", "run", "dist/index.js"]
