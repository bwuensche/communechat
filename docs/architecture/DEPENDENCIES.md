# Module Dependencies

Dependency graph showing how modules relate to each other.

## Dependency Graph

```
                              ┌─────────────────┐
                              │  packages/types │
                              │  (shared types) │
                              └────────┬────────┘
                                       │
              ┌────────────────────────┼────────────────────────┐
              │                        │                        │
              ▼                        ▼                        ▼
      ┌───────────────┐       ┌───────────────┐       ┌───────────────┐
      │packages/utils │       │  packages/db  │       │   apps/web    │
      │   (helpers)   │       │  (database)   │       │   (client)    │
      └───────┬───────┘       └───────┬───────┘       └───────────────┘
              │                       │
              └───────────┬───────────┘
                          │
              ┌───────────┼───────────┐
              │           │           │
              ▼           ▼           ▼
      ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
      │apps/gateway │ │services/chat│ │services/bots│
      │             │ │             │ │             │
      └──────┬──────┘ └─────────────┘ └─────────────┘
             │
             ▼
      ┌─────────────┐
      │services/    │
      │plugins      │
      └─────────────┘

      ┌─────────────┐
      │services/    │  (Rust - standalone)
      │media        │
      └─────────────┘
```

## Dependency Matrix

| Module                   | Depends On                                                                | Status                    |
| ------------------------ | ------------------------------------------------------------------------- | ------------------------- |
| `packages/types`         | (none)                                                                    | ✅                        |
| `packages/utils`         | `packages/types`                                                          | ✅                        |
| `packages/db`            | `packages/types`, `packages/utils`                                        | ✅                        |
| `packages/design-system` | (none)                                                                    | ✅                        |
| `apps/web`               | `packages/types`, `packages/design-system`                                | ✅                        |
| `apps/gateway`           | `packages/types`, `packages/utils`, `packages/db`                         | ✅                        |
| `services/chat`          | `packages/types`, `packages/utils`, `packages/db`                         | ✅                        |
| `services/plugins`       | `packages/types`, `packages/utils`, `packages/db`, `@commune/permissions` | ✅ Partial (F021a-d done) |
| `services/bots`          | `packages/types`, `packages/utils`, `packages/db`                         | 🚧 Stub                   |
| `services/media`         | (Rust - standalone, communicates via HTTP/Redis)                          | ✅                        |

## Package Relationships

### packages/types

**Purpose**: Shared TypeScript type definitions
**Dependents**: All TypeScript modules
**External Deps**: None (pure types)

```json
{
  "name": "@commune/types",
  "dependencies": {}
}
```

### packages/utils

**Purpose**: Shared utilities (Redis client, logging, validation)
**Depends On**: `@commune/types`
**External Deps**: ioredis, zod, pino

```json
{
  "name": "@commune/utils",
  "dependencies": {
    "@commune/types": "workspace:*",
    "ioredis": "^5.0.0",
    "zod": "^3.0.0",
    "pino": "^8.0.0"
  }
}
```

### packages/db

**Purpose**: Database client, schema, migrations
**Depends On**: `@commune/types`, `@commune/utils`
**External Deps**: drizzle-orm, postgres

```json
{
  "name": "@commune/db",
  "dependencies": {
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "drizzle-orm": "^0.30.0",
    "postgres": "^3.0.0"
  }
}
```

### packages/design-system

**Purpose**: Design tokens, themes, CSS variables
**Depends On**: (none)
**External Deps**: None (pure CSS/tokens)

```json
{
  "name": "@commune/design-system",
  "dependencies": {}
}
```

### apps/web

**Purpose**: React web client
**Depends On**: `@commune/types`, `@commune/design-system`
**External Deps**: react, zustand, livekit-client, react-router-dom, highlight.js, dompurify

```json
{
  "name": "@commune/web",
  "dependencies": {
    "@commune/types": "workspace:*",
    "@commune/design-system": "workspace:*",
    "react": "^18.0.0",
    "zustand": "^4.0.0",
    "livekit-client": "^2.0.0",
    "react-router-dom": "^6.0.0",
    "highlight.js": "^11.0.0",
    "dompurify": "^3.0.0"
  }
}
```

### apps/gateway

**Purpose**: API Gateway (REST + WebSocket)
**Depends On**: `@commune/types`, `@commune/utils`, `@commune/db`
**External Deps**: hono, @hono/zod-validator, @aws-sdk/client-s3, jose, argon2, nanoid

```json
{
  "name": "@commune/gateway",
  "dependencies": {
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "@commune/db": "workspace:*",
    "hono": "^4.0.0",
    "@hono/zod-validator": "^0.2.0",
    "@aws-sdk/client-s3": "^3.0.0",
    "jose": "^5.0.0",
    "argon2": "^0.31.0",
    "nanoid": "^5.0.0"
  }
}
```

### services/chat

**Purpose**: Message handling, channels, search
**Depends On**: `@commune/types`, `@commune/utils`, `@commune/db`
**External Deps**: hono

```json
{
  "name": "@commune/chat",
  "dependencies": {
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "@commune/db": "workspace:*",
    "hono": "^4.0.0"
  }
}
```

### services/plugins

**Purpose**: Plugin runtime, sandbox execution, storage
**Depends On**: `@commune/types`, `@commune/utils`, `@commune/db`, `@commune/permissions`
**External Deps**: hono, drizzle-orm, @sebastianwessel/quickjs (WebAssembly sandbox)

**Status**: ✅ Partial (F021a-d complete)

```json
{
  "name": "@commune/plugins",
  "dependencies": {
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "@commune/db": "workspace:*",
    "@commune/permissions": "workspace:*",
    "hono": "^4.0.0",
    "drizzle-orm": "^0.38.0",
    "@sebastianwessel/quickjs": "^3.0.0",
    "@jitl/quickjs-ng-wasmfile-release-sync": "^0.31.0"
  }
}
```

**Note on Sandbox**: Originally planned to use `isolated-vm` (V8 isolates), but Bun uses JavaScriptCore, not V8. Switched to QuickJS compiled to WebAssembly - works with any JS runtime (Bun, Node, Deno).

### services/media (Rust)

**Purpose**: LiveKit integration, voice/video
**Depends On**: None (communicates via HTTP/Redis)
**External Deps**: livekit-api, tokio, redis

```toml
[dependencies]
livekit-api = "0.3"
tokio = { version = "1", features = ["full"] }
redis = "0.25"
```

## Communication Between Services

```
┌─────────────┐           ┌─────────────┐
│   Gateway   │◄──HTTP───▶│    Chat     │
│             │           │   Service   │
└──────┬──────┘           └──────┬──────┘
       │                         │
       │ HTTP                    │ Redis Pub/Sub
       ▼                         ▼
┌─────────────┐           ┌─────────────┐
│   Media     │           │    Redis    │
│   Service   │◄─────────▶│             │
└─────────────┘           └─────────────┘
       │
       │ WebRTC
       ▼
┌─────────────┐
│   LiveKit   │
│   Server    │
└─────────────┘
```

## Build Order

Due to dependencies, build in this order:

1. `packages/types`, `packages/design-system` (no deps - parallel)
2. `packages/utils` (depends on types)
3. `packages/db` (depends on types, utils)
4. `apps/web`, `apps/gateway`, `services/*` (parallel)

Turborepo handles this automatically via `turbo.json`.
