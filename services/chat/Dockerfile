# Chat Service Dockerfile
# Build from repo root: docker build -f services/chat/Dockerfile .

FROM oven/bun:1-alpine

WORKDIR /app

# Copy package files for dependency installation
COPY package.json pnpm-lock.yaml ./
COPY pnpm-workspace.yaml ./

# Copy workspace packages that chat service depends on
COPY packages/types/package.json packages/types/
COPY packages/utils/package.json packages/utils/
COPY packages/db/package.json packages/db/
COPY services/chat/package.json services/chat/

# Install dependencies
RUN bun install --frozen-lockfile

# Copy source code
COPY packages/types/ packages/types/
COPY packages/utils/ packages/utils/
COPY packages/db/ packages/db/
COPY services/chat/ services/chat/

# Build packages (if needed)
WORKDIR /app/packages/types
RUN bun run build || true

WORKDIR /app/packages/utils
RUN bun run build || true

WORKDIR /app/packages/db
RUN bun run build || true

# Run chat service
WORKDIR /app/services/chat
EXPOSE 3001

CMD ["bun", "run", "src/index.ts"]
