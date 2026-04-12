# Guide: Local Development Setup

How to get the full Commune stack running on your machine.

## Prerequisites

- **Node.js** 20 or later
- **Bun** (latest stable — used by Gateway and Admin Gateway)
- **pnpm** 9 or later (`npm install -g pnpm`)
- **Docker** (for Postgres, Redis, LiveKit, SeaweedFS, Ollama)

---

## First-Time Setup

### 1. Install dependencies

```bash
pnpm install
```

### 2. Start infrastructure services

```bash
docker-compose up -d
```

This starts:

| Container           | Port       | Purpose                         |
| ------------------- | ---------- | ------------------------------- |
| `commune-postgres`  | 5433       | PostgreSQL with pgvector        |
| `commune-redis`     | 6379       | Redis (pub/sub + rate limiting) |
| `commune-livekit`   | 7880, 7881 | Voice/video (HTTP API + WebRTC) |
| `commune-seaweedfs` | 8333       | S3-compatible file storage      |
| `commune-ollama`    | 11434      | Local LLM embeddings (optional) |

### 3. Set up SeaweedFS buckets

```bash
bash tools/scripts/setup-seaweedfs.sh
```

This creates the `commune-files` and `commune-avatars` buckets used for file uploads.

### 4. Copy environment variables

```bash
cp .env.example .env
```

The defaults in `.env.example` match the Docker Compose configuration so no edits are needed for a standard local setup.

### 5. Run database migrations

```bash
pnpm db:migrate
```

---

## Starting Services

```bash
pnpm dev
```

This starts all services in parallel via Turborepo:

| Service       | Port | Package              |
| ------------- | ---- | -------------------- |
| Gateway       | 3000 | `apps/gateway`       |
| Web client    | 5173 | `apps/web`           |
| Admin Gateway | 3005 | `apps/admin-gateway` |
| Admin client  | 5174 | `apps/admin`         |

The Chat service (port 3001) and Media service (port 3002) may also run depending on your workspace configuration. Check individual `package.json` files in `services/` for their ports.

### Starting a single service

```bash
# Filter by package name
pnpm --filter @commune/gateway dev
pnpm --filter @commune/web dev
pnpm --filter @commune/admin-gateway dev
pnpm --filter @commune/admin dev
```

---

## Environment Variables

The `.env.example` file contains all supported variables with comments. Key variables:

```bash
# Database
DATABASE_URL=postgresql://commune:commune@127.0.0.1:5433/commune

# Redis
REDIS_URL=redis://127.0.0.1:6379

# Auth
JWT_SECRET=your-super-secret-key-change-in-production

# S3 / SeaweedFS
S3_ENDPOINT=http://localhost:8333
S3_ACCESS_KEY=commune
S3_SECRET_KEY=commune123
S3_BUCKET_FILES=commune-files
S3_BUCKET_AVATARS=commune-avatars

# Internal service-to-service API key
INTERNAL_API_KEY=your-internal-api-key-change-in-production

# LiveKit (voice/video)
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
```

LLM provider keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) are optional and only needed for agent integrations.

---

## Running Tests

### All tests

```bash
pnpm test
```

### Watch mode (recommended during development)

```bash
pnpm test:watch
```

### Integration tests

Integration tests for `apps/gateway` require the gateway to be running on port 3333 against the test database. Start the test stack first:

```bash
# Set up the test database (first time only)
pnpm db:test:setup

# Start the gateway on the test port (in a separate terminal)
DATABASE_URL="postgresql://commune:commune@127.0.0.1:5433/commune_test" \
JWT_SECRET="test-jwt-secret" \
PORT=3333 \
pnpm --filter @commune/gateway dev

# Then run integration tests
pnpm test:integration
```

See [integration-testing.md](./integration-testing.md) for the full guide.

---

## Common Issues

### "relation X does not exist"

Migrations have not been applied.

```bash
pnpm db:migrate
```

If the error appears in tests, run `pnpm db:test:setup` to sync the test database schema.

### "connection refused" (Redis)

Redis is not running.

```bash
docker-compose up -d redis
```

Check status with `docker ps` — the container should show `healthy`.

### "connection refused" (Postgres)

Postgres is not running.

```bash
docker-compose up -d postgres
```

Note: Postgres is mapped to port **5433** locally (not the default 5432) to avoid conflicts with any locally-installed Postgres.

### Port already in use

Another process is using the port. Find and stop it:

```bash
lsof -i :3000   # or whichever port
kill -9 <PID>
```

Or change the `PORT` env var for the conflicting service.

### Gateway TypeScript errors after a route change

The Hono RPC typed client in `apps/web/src/lib/rpc.ts` imports the `AppType` from the gateway. Any route rename or signature change will surface as a TypeScript compile error in the frontend. Fix the frontend call to match the new route.

---

## Useful Commands

```bash
pnpm db:studio          # Open Drizzle Studio (DB browser)
pnpm db:migrate         # Apply pending migrations
pnpm lint               # ESLint + Stylelint + route security validation
pnpm typecheck          # TypeScript type check across all packages
```

---

## Related Documentation

- [QUICKSTART.md](../../QUICKSTART.md) — two-minute quick start
- [Integration Testing](./integration-testing.md) — writing and running integration tests
- [Adding a Service](./adding-a-service.md) — creating new backend services
- [Troubleshooting](./troubleshooting.md) — solutions to common errors
