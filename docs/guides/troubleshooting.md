# Guide: Troubleshooting Common Issues

Quick diagnosis and fix for the errors developers hit most often. Each entry follows **Symptom → Cause → Fix**.

---

## Database Issues

### "relation X does not exist"

**Symptom**: A query throws `error: relation "channels" does not exist` (or any table name).

**Cause**: Database migrations have not been applied to the target database.

**Fix**:

```bash
pnpm db:migrate
```

For the test database specifically:

```bash
pnpm db:test:setup
```

---

### FK violation on insert

**Symptom**: `insert or update on table "X" violates foreign key constraint`.

**Cause**: A referenced row does not exist yet. Common in tests where data is created out of order, or when a migration adds a FK to a table that was seeded before the constraint existed.

**Fix**: Check the migration order in `packages/db/migrations/meta/_journal.json`. Ensure rows are created in dependency order (parent before child). In tests, use the factory helpers in `@commune/test-utils` which handle ordering automatically.

---

### Timestamp comparison returns wrong results

**Symptom**: A `>` or `<` comparison on a timestamp column silently returns the wrong set of rows. Typically seen in "fetch messages after cursor" queries.

**Cause**: LEARNINGS entry L025. JavaScript `Date` objects have millisecond precision. PostgreSQL `NOW()` and `TIMESTAMPTZ` columns have microsecond precision. When a row is inserted and its timestamp is read back into JS and then used as a cursor, the microseconds are stripped. A cursor of `2024-01-01T12:00:00.123Z` (ms) misses rows created at `2024-01-01T12:00:00.123456` (µs).

**Fix**: Keep timestamps inside Postgres. Use `INSERT...SELECT` to reference the inserted row's timestamp directly rather than round-tripping through JS:

```sql
-- Instead of: insert, read timestamp back to JS, use in next query
-- Do: insert and select in one statement so Postgres keeps full µs precision
INSERT INTO messages (...)
VALUES (...)
RETURNING created_at;
-- Pass created_at back to the next query without JS round-trip
```

In Drizzle, return the `createdAt` column from the insert and use it directly in subsequent DB calls without converting to a JS Date and back.

---

## Auth Issues

### 401 on all requests

**Symptom**: Every authenticated request returns `401 UNAUTHORIZED`, including requests that worked before.

**Cause**: `JWT_SECRET` mismatch between the gateway and any service that issues or validates tokens. This typically happens after rotating the secret in one place but not another, or when running multiple gateway instances with different env files.

**Fix**: Ensure `JWT_SECRET` is identical in every service's environment. Check `.env`, Docker Compose environment blocks, and any CI/CD secret configuration.

---

### CSRF 403 on POST/PUT/DELETE

**Symptom**: Mutation requests fail with `403 CSRF_TOKEN_INVALID` or `CSRF_COOKIE_MISSING`.

**Cause**: The frontend is not sending the CSRF token header, or the cookie has been cleared (e.g., after logout).

**Fix**:

- The web client uses `getCsrfToken()` from `apps/web/src/lib/api.ts` automatically via `customFetch` in `apps/web/src/lib/rpc.ts`. If a custom `fetch` call is made directly (e.g., for FormData uploads), add the header manually:

  ```typescript
  headers: {
    "X-CSRF-Token": getCsrfToken() ?? "",
  }
  ```

- Internal service-to-service calls to `/api/v1/internal/*` are CSRF-exempt. Do not add a CSRF header to those requests.

---

### Cookie not sent / auth state lost on page reload

**Symptom**: The browser makes requests without the session cookie, or auth state disappears after reload.

**Cause**: CORS credentials not configured, or the frontend origin is not in the `ALLOWED_ORIGINS` list.

**Fix**: Add the frontend origin (e.g., `http://localhost:5173`) to the `ALLOWED_ORIGINS` environment variable in the gateway. This variable controls both CORS and WebSocket origin checks.

---

## WebSocket Issues

### WebSocket connects but no real-time events arrive

**Symptom**: The WS connection establishes successfully, but message sends or other actions never produce events on other clients.

**Cause**: Most likely Redis is not running, or the pub/sub subscriber did not subscribe to the correct channel.

**Fix**:

1. Verify Redis is running: `docker ps` should show `commune-redis` as `healthy`. If not: `docker-compose up -d redis`.
2. Check that the gateway subscribed to `server:{serverId}:messages`. Search the gateway logs for `"Subscribed to Redis channel"`. If absent, the WebSocket handler may not have called `subscribeToServer`.
3. Verify the `REDIS_URL` environment variable is set correctly on the gateway.

---

### WebSocket closes after ~60 seconds of inactivity

**Symptom**: The WS connection closes with no error after roughly 60 seconds when the tab is idle.

**Cause**: This is expected. The gateway has an `idleTimeout` configured. Clients that are truly idle (no messages, no ping/pong) are disconnected to free server resources.

**Fix**: The web client should reconnect automatically. If it does not, check the reconnection logic in the WS client. This is not a server bug.

---

## Permission Issues

### 403 when the user should have access

**Symptom**: A user with the right role gets `403 PERMISSION_DENIED` when the operation should succeed.

**Cause (a)**: The permission projection is stale. The `memberPermissions` cache in Redis may not reflect recent role changes.

**Fix**: Trigger a permission recompute, or wait for the TTL to expire. In development you can flush Redis (`redis-cli FLUSHDB`) to force a fresh computation on the next request.

**Cause (b)**: The role assignment is missing. The user may not actually have the role that grants the permission.

**Fix**: Verify role assignment in the database or via the admin panel.

---

### ADMINISTRATOR bypass not working

**Symptom**: A user with the ADMINISTRATOR permission still gets 403 on a permissioned endpoint.

**Cause**: The permission check is calling `hasPermission` without the ADMINISTRATOR shortcut, or the BigInt permission flags are being compared as strings.

**Fix**: Use the `hasPermission` utility from `packages/permissions`, which automatically short-circuits to `true` when the ADMINISTRATOR bit is set. Never do raw BigInt comparisons in route handlers — always go through the permissions package.

---

## Testing Issues

### "connection refused" when running gateway integration tests

**Symptom**: Tests in `apps/gateway/src/__integration__/` fail immediately with a connection error.

**Cause**: The gateway must be running on port 3333 before integration tests start. The global setup in `global-setup.ts` checks for this and aborts if the gateway is not available.

**Fix**: Start the gateway on the test port in a separate terminal:

```bash
DATABASE_URL="postgresql://commune:commune@127.0.0.1:5433/commune_test" \
JWT_SECRET="test-jwt-secret" \
PORT=3333 \
pnpm --filter @commune/gateway dev
```

Then re-run `pnpm test:integration`.

---

### Test suite shows "no tests found" but passes

**Symptom**: `pnpm test` passes for a package with no test files.

**Cause**: `passWithNoTests: true` is set in the Vitest config for stub packages (e.g., early-stage services). This is intentional — it avoids CI failures before tests are written.

**Fix**: This is expected behavior. Write tests when the service has meaningful logic to cover.

---

### Store tests fail with "api.api.v1... is not a function"

**Symptom**: Frontend store unit tests throw because the RPC client mock is structured incorrectly.

**Cause**: Zustand store tests mock `../lib/rpc` rather than `global.fetch`. The mock must mirror the exact nested structure of the Hono client.

**Fix**: Model your mock after `agents.test.ts` (the canonical example). The mock functions must return `{ ok: true, json: () => Promise.resolve(data) }` to match the Hono client response shape:

```typescript
vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        "my-resource": {
          $get: vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ items: [] }),
          }),
        },
      },
    },
  },
}));
```

---

## Build / TypeScript Issues

### TypeScript errors after a route change

**Symptom**: After renaming, moving, or changing the signature of a gateway route, the frontend shows TypeScript errors in `apps/web/src/`.

**Cause**: The Hono RPC typed client (`apps/web/src/lib/rpc.ts`) imports `AppType` from `apps/gateway/src/index.ts`. Any route change propagates as a compile-time error in every frontend file that calls the changed endpoint.

**Fix**: This is intentional — it is the primary safety net that prevents API mismatches from reaching production. Update the frontend call site to match the new route shape, then verify with `pnpm typecheck`.

---

## Related Documentation

- [Local Development Setup](./local-development.md) — prerequisites and first-time setup
- [Integration Testing](./integration-testing.md) — how to run integration tests
- [LEARNINGS.md](../../LEARNINGS.md) — project-wide lessons learned (including L024 Redis subscription, L025 timestamp precision)
