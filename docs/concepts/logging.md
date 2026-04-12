# Concept: Structured Logging

## Overview

Commune uses **LogTape** (`@logtape/logtape`) for structured logging across all backend services. Logs are JSON Lines in production (ingested by Grafana Loki) and pretty-formatted in development. Request correlation (requestId, userId) is automatically propagated via `AsyncLocalStorage`.

## When to Use

**Always** use the structured logger instead of `console.log/error/warn` in production backend code. The ESLint `no-console` rule enforces this. Use it for:

- Error handling in catch blocks
- Operational events (startup, shutdown, connections)
- Warning conditions (rate limits, fallbacks, degraded paths)
- Debug-level diagnostics (subscription events, query details)

## How It Works

### Logger Hierarchy

LogTape uses hierarchical categories. All Commune loggers are under `["commune", ...]`:

```
commune                        # Root
commune.gateway                # Gateway root
commune.gateway.ws             # WebSocket subsystem
commune.gateway.auth           # Authentication
commune.gateway.messages       # Message module
commune.admin-gateway          # Admin gateway
commune.redis                  # Redis client
commune.jwt                    # JWT operations
```

### Creating a Logger

**In gateway modules** (preferred — import pre-built loggers):

```typescript
import { log, wsLog, authLog } from "../../platform/logger";
// or for module-specific code:
import { getLogger } from "@commune/utils/logger";
const log = getLogger(["commune", "gateway", "my-module"]);
```

**In packages** (use `getLogger` or `createLogger`):

```typescript
import { getLogger } from "@commune/utils/logger";
const log = getLogger(["commune", "my-package"]);

// or backward-compatible shorthand:
import { createLogger } from "@commune/utils/logger";
const log = createLogger("my-package"); // same as getLogger(["commune", "my-package"])
```

### API: Message First, Properties Second

```typescript
// Simple message
log.info("Server started");

// Message with structured properties
log.info("Gateway starting", { port, environment: process.env.NODE_ENV });

// Error logging — pass the error object as `error` property
log.error("Failed to create message", { error, channelId, userId });

// In catch blocks
try { ... } catch (error) {
  log.error("Operation failed", { error });
}

// Fire-and-forget .catch() pattern
publishEvent(data).catch((error) => log.error("Failed to publish event", { error }));
```

### Log Levels

| Level     | Method        | Use For                                              |
| --------- | ------------- | ---------------------------------------------------- |
| `fatal`   | `log.fatal()` | Application cannot continue                          |
| `error`   | `log.error()` | Operation failed, needs attention                    |
| `warning` | `log.warn()`  | Unexpected but handled (rate limits, fallbacks)      |
| `info`    | `log.info()`  | Meaningful operational events (startup, completions) |
| `debug`   | `log.debug()` | High-frequency diagnostics (subscriptions, queries)  |
| `trace`   | `log.trace()` | Execution flow tracing                               |

**Level selection guide:**

- Job completion, server startup, user connections: `info`
- Redis subscribe/unsubscribe, channel joins: `debug`
- Catch blocks in services: `error`
- Missing optional config, dev-mode fallbacks: `warn`

### Request Correlation (Implicit Context)

Every HTTP request is wrapped with `requestId` and `userId` (after auth) via `AsyncLocalStorage`. All loggers within the request scope automatically include these fields — no manual passing needed.

```typescript
// In middleware (already configured):
await withContext({ requestId }, () => next()); // request-context.ts
await withContext({ userId }, () => next()); // auth-middleware.ts

// Your log call automatically includes requestId + userId:
log.info("Processing request");
// Output: { requestId: "abc123", userId: "user-456", message: "Processing request", ... }
```

### Configuration

Logging is initialized once at app entry via `setupLogging()`:

```typescript
import { setupLogging } from "@commune/utils/logger";
await setupLogging();
```

**Environment variables:**

- `LOG_LEVEL` — minimum level (`trace`, `debug`, `info`, `warning`, `error`, `fatal`). Defaults to `debug` in dev, `info` in production.
- `NODE_ENV` — controls output format: pretty in development, JSON Lines in production.

### Output Formats

**Development** (via `@logtape/pretty`):

```
2026-04-11 12:00:00.000 INF commune.gateway: Gateway starting port=3000
```

**Production** (JSON Lines for Loki):

```json
{
  "@timestamp": "2026-04-11T12:00:00.000Z",
  "level": "INFO",
  "logger": "commune.gateway",
  "message": "Gateway starting",
  "port": 3000,
  "requestId": "abc123"
}
```

## Pre-built Gateway Loggers

The gateway exports pre-built loggers in `apps/gateway/src/platform/logger.ts`:

| Logger          | Category                     | Use In                |
| --------------- | ---------------------------- | --------------------- |
| `log`           | `commune.gateway`            | Gateway core          |
| `wsLog`         | `commune.gateway.ws`         | WebSocket handlers    |
| `authLog`       | `commune.gateway.auth`       | Auth middleware       |
| `pubsubLog`     | `commune.gateway.pubsub`     | Redis pub/sub         |
| `jobLog`        | `commune.gateway.jobs`       | Background jobs       |
| `s3Log`         | `commune.gateway.s3`         | File storage          |
| `backgroundLog` | `commune.gateway.background` | Fire-and-forget tasks |

## Related

- [ADR-007: Audit Logging System](../adr/007-audit-logging.md) — separate from structured application logging
- [Gateway architecture: Structured Logging](../architecture/components/gateway.md) — gateway-specific logging patterns
- [LEARNINGS L036](../../LEARNINGS.md) — fire-and-forget `.catch()` pattern
- [CONVENTIONS.md](../../CONVENTIONS.md) — pre-commit checklist includes no-console rule
- [Observability Decision Guide](observability.md) — when to use logs vs metrics vs audit logs
