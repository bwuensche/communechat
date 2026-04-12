# Admin Gateway (apps/admin-gateway)

Hono-based API gateway for admin functionality, running on Bun. Deployed behind VPN — never exposed to public internet.

## Module Structure

```
src/
├── modules/{name}/              # Feature modules
│   ├── routes.ts                # Hono route handlers
│   └── service.ts               # Business logic
├── platform/                    # Admin-specific middleware
│   ├── auth-middleware.ts       # JWT-only auth (no API tokens)
│   └── global-admin-middleware.ts  # Admin verification gate
└── index.ts                     # Route mounting, exports AdminAppType
```

## Shared Platform Code

This gateway imports shared utilities from `@commune/gateway-shared`:

| Import                                            | Purpose                                            |
| ------------------------------------------------- | -------------------------------------------------- |
| `verifyToken`, `generateTokenPair`                | JWT operations                                     |
| `setAuthCookies`, `clearAuthCookies`, `getCookie` | Cookie management                                  |
| `createCsrfMiddleware`                            | CSRF protection (with admin-specific exempt paths) |
| `serviceError`, `getErrorStatus`                  | Error response mapping                             |
| `rateLimit`, `checkRateLimitGeneric`              | Rate limiting                                      |
| `securityHeaders`                                 | OWASP security headers                             |
| `bodyLimit`                                       | Request size limits                                |
| `authGate`, `markPublic`                          | Auth enforcement gate                              |

## Route Pattern

Same as main gateway — Hono + Zod validation + Result types:

```typescript
const routes = new Hono()
  .use("/*", globalAdminMiddleware)
  .post("/", zValidator("json", schema), async (c) => {
    const result = await doThing(validated);
    if (!result.ok) return serviceError(c, result.error);
    return c.json(result.value, 201);
  });
```

## Key Differences from Main Gateway

- **No WebSocket support** — admin is REST-only
- **No API token (`cmc_`) auth** — bots/agents should never hit admin APIs
- **Admin-only login** — non-admin users get 403 at login (not just on admin routes)
- **Own cookies** — runs on different port (3005), so cookies are origin-scoped
- **Separate CSRF exempt paths** — only login and refresh are exempt

## Route Security Enforcement

Two layers ensure every route has explicit auth (same pattern as the public gateway):

1. **Runtime `authGate`** (from `@commune/gateway-shared`) — runs after every request handler. Routes must set `authResolved = true` via `authMiddleware`, `globalAdminMiddleware`, or `markPublic()`. Unresolved routes get 403 in production.

2. **Build-time policy manifest** (`src/platform/route-security.ts`) — every mounted route must have a `RouteSecurityPolicy` entry declaring method, path, visibility, auth mechanism, and authorization type. Validated by `scripts/validate-admin-route-security.ts` (runs as part of `pnpm lint`).

**When adding a new route**: add a matching policy entry to `route-security.ts`. If you forget, `pnpm lint` will fail.

## Logging

Same as main gateway — **never use `console.log`**. Use `getLogger` from `@commune/utils/logger`:

```typescript
import { getLogger } from "@commune/utils/logger";
const log = getLogger(["commune", "admin-gateway", "my-module"]);
log.error("Operation failed", { error });
```

Full guide: [docs/concepts/logging.md](../../docs/concepts/logging.md)

## Ownership Rules

- **Lead owns**: `src/index.ts`, `src/platform/*`
- **Backend agent owns**: `src/modules/*/` (routes, services, tests)

## Environment Variables

| Variable                   | Default                 | Purpose                                                  |
| -------------------------- | ----------------------- | -------------------------------------------------------- |
| `ADMIN_PORT`               | `3005`                  | Server port                                              |
| `ADMIN_ALLOWED_ORIGINS`    | `http://localhost:5174` | CORS allowed origins                                     |
| `JWT_SECRET`               | dev fallback            | JWT signing secret (shared with main gateway)            |
| `DATABASE_URL`             | —                       | PostgreSQL connection (shared DB)                        |
| `REDIS_URL`                | —                       | Redis connection (shared instance)                       |
| `ADMIN_API_KEY`            | (disabled)              | Static secret for IaC programmatic access (min 32 chars) |
| `ADMIN_BOOTSTRAP_EMAIL`    | (disabled)              | Email for auto-created first admin (all 3 must be set)   |
| `ADMIN_BOOTSTRAP_USERNAME` | (disabled)              | Username for auto-created first admin                    |
| `ADMIN_BOOTSTRAP_PASSWORD` | (disabled)              | Password for auto-created first admin                    |
