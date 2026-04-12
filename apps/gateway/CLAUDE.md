# Gateway (apps/gateway)

Hono-based API gateway + WebSocket server running on Bun.

## Module Structure

```
src/
├── modules/{name}/       # Feature modules
│   ├── routes.ts         # Hono route handlers (auth + validation → service call)
│   └── service.ts        # Business logic (DB queries, Redis pub/sub)
├── platform/             # Shared infrastructure
│   ├── auth-middleware.ts # JWT auth, API token auth
│   ├── permissions.ts    # RBAC with BigInt flags
│   ├── csrf.ts           # Dual-token CSRF protection
│   ├── route-helpers.ts  # serviceError(), data-helpers
│   ├── result.ts         # Result<T> type, ok(), err()
│   └── pubsub.ts         # Redis pub/sub helpers
├── ws/
│   └── websocket-handler.ts  # WS dispatcher (lead-owned)
└── index.ts              # Route mounting (lead-owned)
```

## Route Pattern

```typescript
// 1. Auth middleware on route group
const routes = new Hono()
  .use("/*", authMiddleware)

  // 2. Validate input with Zod
  .post("/", zValidator("json", createSchema), async (c) => {
    // 3. Call service function (returns Result<T>)
    const result = await createThing(validated);

    // 4. Map errors via serviceError()
    if (!result.ok) return serviceError(c, result.error);
    return c.json(result.value, 201);
  });
```

## Ownership Rules

- **Lead owns**: `src/index.ts` (route mounting), `src/ws/websocket-handler.ts` (WS dispatch), `src/platform/*`
- **Backend agent owns**: `src/modules/*/` (routes, services, tests)
- **Never modify** lead-owned files from within a module

## Error Handling

Use Result types from `src/platform/result.ts`. Per-module error code unions:

```typescript
type MyErrorCode = "NOT_FOUND" | "PERMISSION_DENIED";
type MyResult<T> = Result<T, MyErrorCode>;
```

Routes use `serviceError(c, result.error)` — maps error codes to HTTP status via `ERROR_STATUS_MAP`.

## Logging

**Never use `console.log/error/warn`** — use structured LogTape loggers. ESLint `no-console` enforces this.

```typescript
// In modules: import pre-built logger or create one
import { getLogger } from "@commune/utils/logger";
const log = getLogger(["commune", "gateway", "my-module"]);

// API: message first, properties second
log.error("Failed to create message", { error, channelId });
log.info("Operation completed", { count: 5 });
```

Pre-built loggers in `src/platform/logger.ts`: `log`, `wsLog`, `authLog`, `pubsubLog`, `jobLog`, `s3Log`, `backgroundLog`.

Full guide: [docs/concepts/logging.md](../../docs/concepts/logging.md)

## Route Security Enforcement

Two layers ensure every route has explicit auth:

1. **Runtime `authGate`** (from `@commune/gateway-shared`) — runs after every request handler. Routes must set `authResolved = true` via `authMiddleware` or `markPublic()`. Unresolved routes get 403 in production, a warning in development.

2. **Build-time policy manifest** (`src/platform/route-security.ts`) — every mounted route must have a `RouteSecurityPolicy` entry declaring: method, path, visibility, auth mechanism, authorization type, required permissions/scopes, and rationale. Validated by `scripts/validate-route-security.ts` (runs as part of `pnpm lint`).

**When adding a new route**: add a matching policy entry to `route-security.ts`. If you forget, `pnpm lint` will fail.

## Real-time

- Redis pub/sub for message distribution: `server:{serverId}:messages`
- ONE Redis subscription per server (not per user) — see LEARNINGS L024
- Broadcast helpers: `broadcastToChannel()`, `broadcastToServer()`, `broadcastToUser()`
- Events publish on successful DB write, not on route handler
