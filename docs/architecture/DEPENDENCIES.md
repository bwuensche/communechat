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

| Module | Depends On |
|--------|------------|
| `packages/types` | (none) |
| `packages/utils` | `packages/types` |
| `packages/db` | `packages/types`, `packages/utils` |
| `apps/web` | `packages/types` |
| `apps/gateway` | `packages/types`, `packages/utils`, `packages/db` |
| `services/chat` | `packages/types`, `packages/utils`, `packages/db` |
| `services/plugins` | `packages/types`, `packages/utils`, `packages/db` |
| `services/bots` | `packages/types`, `packages/utils`, `packages/db` |
| `services/media` | (Rust - standalone, communicates via HTTP/Redis) |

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

### apps/web
**Purpose**: React web client
**Depends On**: `@commune/types`
**External Deps**: react, zustand, livekit-client

```json
{
  "name": "@commune/web",
  "dependencies": {
    "@commune/types": "workspace:*",
    "react": "^18.0.0",
    "zustand": "^4.0.0",
    "livekit-client": "^2.0.0"
  }
}
```

### apps/gateway
**Purpose**: API Gateway (REST + WebSocket)
**Depends On**: `@commune/types`, `@commune/utils`, `@commune/db`
**External Deps**: hono, @hono/node-ws

```json
{
  "name": "@commune/gateway",
  "dependencies": {
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "@commune/db": "workspace:*",
    "hono": "^4.0.0"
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

1. `packages/types` (no deps)
2. `packages/utils` (depends on types)
3. `packages/db` (depends on types, utils)
4. `apps/web`, `apps/gateway`, `services/*` (parallel)

Turborepo handles this automatically via `turbo.json`.
