# Gateway Dockerfile
# Build from repo root: docker build -f apps/gateway/Dockerfile .

FROM oven/bun:1-alpine

WORKDIR /app

# Copy package files for dependency installation
COPY package.json pnpm-lock.yaml ./
COPY pnpm-workspace.yaml ./

# Copy workspace packages that gateway depends on
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY apps/gateway/package.json apps/gateway/

# Install dependencies
RUN bun install --frozen-lockfile

# Copy source code
COPY packages/types/ packages/types/
COPY packages/utils/ packages/utils/
COPY packages/db/ packages/db/
COPY apps/gateway/ apps/gateway/

# Build packages (if needed)
WORKDIR /app/packages/types
RUN bun run build || true

WORKDIR /app/packages/utils
RUN bun run build || true

WORKDIR /app/packages/db
RUN bun run build || true

# Run gateway
WORKDIR /app/apps/gateway
EXPOSE 3000

CMD ["bun", "run", "src/index.ts"]
