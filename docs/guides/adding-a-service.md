# Guide: Adding a New Service

Step-by-step instructions for creating a new backend service in the Commune monorepo.

## When to Create a Service

Create a new service when:

- The functionality is a distinct bounded context (e.g., notifications, analytics)
- It will have its own data models and business logic
- It needs independent scaling characteristics
- It will interact with external APIs or services

Don't create a service for:

- A single feature that fits within an existing service
- Simple CRUD operations (add to Gateway instead)
- Frontend-only features

## Prerequisites

- Understand the [monorepo structure](../adr/001-monorepo-structure.md)
- Review [service layer patterns](../concepts/service-layer.md)
- Familiarize with existing patterns: `apps/gateway/src/modules/` (chat, messages, channels)

## Step-by-Step Guide

### 1. Create Service Directory

```bash
cd services/
mkdir my-service
cd my-service
```

### 2. Initialize Package

```bash
pnpm init
```

Edit `package.json`:

```json
{
  "name": "@commune/my-service",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "test": "vitest"
  },
  "dependencies": {
    "@commune/db": "workspace:*",
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "hono": "^4.3.0"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "tsx": "^4.7.0",
    "typescript": "^5.3.0",
    "vitest": "^1.6.1"
  }
}
```

### 3. Create TypeScript Config

Create `tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "**/*.test.ts"]
}
```

### 4. Create Basic Service Structure

```bash
mkdir -p src/{handlers,lib}
```

Create `src/index.ts`:

```typescript
import { setupLogging } from "@commune/utils/logger";
import { getLogger } from "@commune/utils/logger";

await setupLogging();

import { Hono } from "hono";
import { honoLogger } from "@logtape/hono";

const log = getLogger(["commune", "my-service"]);
const app = new Hono();

// Middleware
app.use("*", honoLogger({ category: ["commune", "my-service", "http"] }));

// Health check
app.get("/health", (c) => c.json({ status: "ok" }));

// API routes
// app.route('/api', apiRoutes);

const PORT = process.env.PORT || 3002;

log.info("Service starting", { port: PORT });

export default {
  port: PORT,
  fetch: app.fetch,
};
```

### 5. Create MODULE.md Documentation

Create `MODULE.md` for your service:

```markdown
# My Service

[Brief description of service purpose]

## Quick Start

\`\`\`bash
cd services/my-service
pnpm install
pnpm dev # Starts on :3002
\`\`\`

## Architecture

[Diagram showing how service fits in]

## API Endpoints

| Method | Path    | Description  |
| ------ | ------- | ------------ |
| GET    | /health | Health check |

## Environment Variables

\`\`\`bash
PORT=3002
DATABASE_URL=...
\`\`\`

## Related Docs

- [Feature Spec](../../docs/features/fXXX-feature-name.md)
```

### 6. Add to Turborepo

Edit root `turbo.json` to include your service:

```json
{
  "pipeline": {
    "dev": {
      "cache": false,
      "persistent": true
    },
    "@commune/my-service#dev": {
      "dependsOn": ["^build"],
      "cache": false
    }
  }
}
```

### 7. Update Root package.json Scripts

Edit root `package.json`:

```json
{
  "scripts": {
    "dev": "turbo run dev --parallel",
    "dev:my-service": "turbo run dev --filter=@commune/my-service"
  }
}
```

### 8. Add Gateway Integration

If Gateway needs to call your service, create a client in `apps/gateway/src/lib/`:

```typescript
// apps/gateway/src/lib/my-service-client.ts
const MY_SERVICE_URL = process.env.MY_SERVICE_URL || "http://localhost:3002";

export async function callMyService(endpoint: string, data: unknown) {
  const response = await fetch(`${MY_SERVICE_URL}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw new Error(`My service error: ${response.statusText}`);
  }

  return response.json();
}
```

### 9. Add Service Routes to Gateway

In `apps/gateway/src/index.ts`:

```typescript
import { myServiceRoutes } from "./routes/my-service-routes";

app.route("/api/v1/my-service", myServiceRoutes);
```

### 10. Add Database Tables (if needed)

If your service needs new tables:

1. Create migration in `packages/db/migrations/NNNN_my_service_tables.ts`
2. Update `packages/db/schema.ts`
3. Run `pnpm db:migrate`
4. Document tables in `docs/architecture/data-model/` (add to existing domain file or create new one)

### 11. Add Tests

Create `src/handlers/my-handler.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { myHandler } from "./my-handler";

describe("myHandler", () => {
  it("handles requests correctly", async () => {
    // Test implementation
  });
});
```

### 12. Add Environment Variables

Update `.env.example`:

```bash
# My Service
MY_SERVICE_URL=http://localhost:3002
```

### 13. Update Documentation

- Add entry to `docs/architecture/components/` with API contract (create a new file or add to existing)
- If using Redis pub/sub, document channels in `docs/concepts/event-types.md`
- Create feature spec in `docs/features/` if implementing a user-facing feature
- Create ADR if architectural decisions were made

## Rust Services (Advanced)

For Rust services (like `services/media`):

```bash
cargo init --name my-rust-service
```

Edit `Cargo.toml`:

```toml
[package]
name = "my-rust-service"
version = "0.1.0"
edition = "2021"

[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.7"
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
```

## Checklist

Before considering your service complete:

- [ ] `MODULE.md` documentation created
- [ ] Health check endpoint (`/health`) implemented
- [ ] API contract documented in `docs/architecture/components/` (per-service file)
- [ ] Environment variables documented in `.env.example`
- [ ] Integration tests written
- [ ] Gateway integration added (if needed)
- [ ] Redis pub/sub channels documented (if used)
- [ ] Database migrations created and documented (if needed)
- [ ] Added to root `pnpm dev` script
- [ ] Service runs successfully with `pnpm dev:my-service`

## Common Patterns

### Shared Result Types

Import the shared `Result` type and constructors from the platform layer instead of defining per-module error types:

```typescript
import { type Result, ok, err } from "../platform/result";

type MyErrorCode = "THING_NOT_FOUND" | "PERMISSION_DENIED";
type MyResult<T> = Result<T, MyErrorCode>;
```

In route handlers, use `serviceError()` from `../platform/route-helpers` for centralized HTTP status mapping. See [Result Types](../concepts/result-types.md) for details.

### Internal API Authentication

Services called by Gateway don't need to re-authenticate users. Gateway passes `userId` in request body:

```typescript
// Gateway calls service
await myServiceClient.post('/internal/action', {
  userId: c.get('userId'),
  data: { ... }
});

// Service trusts Gateway (no internal auth needed)
app.post('/internal/action', async (c) => {
  const { userId, data } = await c.req.json();
  // Use userId directly
});
```

### Publishing Events to Redis

```typescript
import { getRedis } from "@commune/utils/redis";

const redis = getRedis();
await redis.publish(
  `server:${serverId}:my-events`,
  JSON.stringify({ type: "event:happened", data }),
);
```

## Related Documentation

- [ADR-001: Monorepo Structure](../adr/001-monorepo-structure.md)
- [Service Layer Pattern](../concepts/service-layer.md)
- [Gateway Modules](../../apps/gateway/src/modules/) (existing service patterns)
- [Architecture Overview](../architecture/OVERVIEW.md)
