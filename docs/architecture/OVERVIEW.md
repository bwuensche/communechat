# Architecture Overview

## TL;DR

- **Monorepo** with TypeScript (web/API) + Rust (media)
- **Gateway** handles all client connections (REST + WebSocket)
- **Services** are coarse-grained (chat, media, plugins)
- **PostgreSQL** for persistence, **Redis** for real-time
- **LiveKit** for WebRTC (voice/video/screen share)

## System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CLIENTS                                         │
│   ┌──────────┐  ┌──────────┐  ┌──────────┐                                  │
│   │   Web    │  │ Desktop  │  │  Mobile  │                                  │
│   │ (React)  │  │(Electron)│  │ (Future) │                                  │
│   └────┬─────┘  └────┬─────┘  └────┬─────┘                                  │
└────────┼─────────────┼─────────────┼────────────────────────────────────────┘
         │             │             │
         └─────────────┼─────────────┘
                       │ HTTPS / WSS
                       │
┌──────────────────────┼──────────────────────────────────────────────────────┐
│                      ▼        API GATEWAY (apps/gateway)                     │
│   ┌─────────────────────────────────────────┐                               │
│   │           Bun + Hono                    │                               │
│   │  ┌─────────┐ ┌─────────┐ ┌───────────┐ │                               │
│   │  │  REST   │ │WebSocket│ │   Auth    │ │                               │
│   │  │  API    │ │ Handler │ │Middleware │ │                               │
│   │  └─────────┘ └─────────┘ └───────────┘ │                               │
│   └───────┬─────────────┬───────────────────┘                               │
└───────────┼─────────────┼───────────────────────────────────────────────────┘
            │             │
            │ Internal API (HTTP/gRPC)
            │             │
┌───────────┼─────────────┼───────────────────────────────────────────────────┐
│           ▼             ▼       SERVICES                                     │
│   ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                         │
│   │    Chat     │  │   Media     │  │   Plugin    │                         │
│   │  Service    │  │  Service    │  │   Runtime   │                         │
│   │ (TypeScript)│  │   (Rust)    │  │ (TypeScript)│                         │
│   │             │  │             │  │             │                         │
│   │ - Messages  │  │ - LiveKit   │  │ - Sandbox   │                         │
│   │ - Channels  │  │ - Voice     │  │ - Registry  │                         │
│   │ - Search    │  │ - Screen    │  │ - Perms     │                         │
│   └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                         │
└──────────┼────────────────┼────────────────┼─────────────────────────────────┘
           │                │                │
           ▼                ▼                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           DATA LAYER                                         │
│   ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐       │
│   │ PostgreSQL  │  │    Redis    │  │   LiveKit   │  │  S3/MinIO   │       │
│   │             │  │             │  │   Server    │  │             │       │
│   │ - Users     │  │ - Pub/Sub   │  │             │  │ - Files     │       │
│   │ - Servers   │  │ - Sessions  │  │ - Voice     │  │ - Avatars   │       │
│   │ - Messages  │  │ - Presence  │  │ - Video     │  │ - Uploads   │       │
│   │ - Roles     │  │ - Cache     │  │ - Screen    │  │             │       │
│   └─────────────┘  └─────────────┘  └─────────────┘  └─────────────┘       │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Design Principles

### 1. Coarse-Grained Services

We avoid microservices sprawl. Three main services:

- **Chat**: All text communication (messages, channels, search)
- **Media**: All real-time media (voice, video, screen share)
- **Plugins**: Extension sandbox and lifecycle

### 2. Gateway as Single Entry Point

All client traffic goes through the Gateway:

- Simplifies client code (one connection)
- Centralized auth and rate limiting
- WebSocket multiplexing for real-time events
- Proxies chat operations to Chat Service via HTTP

### 3. Event-Driven Real-Time

- Redis pub/sub for cross-service events
- WebSocket for client delivery
- Eventually consistent for scale

### 4. Type Safety Across Boundaries

- Shared types package (`packages/types`)
- API contracts defined in TypeScript
- Runtime validation with Zod

## Request Flow Examples

### Sending a Message

```
1. Client → Gateway (WebSocket): { type: 'message:send', content: '...' }
2. Gateway → validates auth, rate limit
3. Gateway → Chat Service (HTTP): POST /messages
4. Chat Service → PostgreSQL: INSERT message
5. Chat Service → Redis: PUBLISH server:{id}:messages
6. Gateway (subscriber) → receives pub/sub event
7. Gateway → broadcasts to all connected clients in channel
```

### Joining Voice

```
1. Client → Gateway (REST): POST /voice/{channelId}/join
2. Gateway → Media Service (HTTP): POST /rooms/{channelId}/join
3. Media Service → LiveKit: Create/join room, generate token
4. Media Service → Redis: UPDATE presence
5. Media Service → returns LiveKit token
6. Gateway → Client: { token: '...' }
7. Client → LiveKit (WebRTC): Connect with token
```

## Scaling Strategy

### Horizontal Scaling

- **Gateway**: Stateless, scale with load balancer
- **Chat Service**: Stateless, scale by server/channel sharding
- **Media Service**: Scale via LiveKit (handles SFU distribution)

### Data Partitioning

- Messages partitioned by server_id
- Presence data in Redis with TTL
- File storage in S3-compatible object store

### Multi-Region (Future)

- PostgreSQL read replicas per region
- Redis cluster with geo-replication
- LiveKit edge servers for latency

## Security Model

### Authentication

- **Double-hash passwords**: Client SHA-256 + Server Argon2id (see ADR-006). Argon2 params: 64 MB, t=3, p=4 (RFC 9106 SECOND RECOMMENDED). Concurrency-limited to 4 parallel hashes.
- **JWT access tokens**: HS256, claims include `iss: "commune"`, `aud: "commune-api"`, `sub: userId`, `type: "access"`. 15-minute expiry. Secret pre-imported as CryptoKey at startup.
- **Refresh token rotation**: Old token deleted before new issued. Refresh tokens SHA-256 hashed in Redis (not stored in plaintext). Absolute 30-day session timeout.
- **Cookies**: HttpOnly, SameSite=Lax. Production uses `__Host-`/`__Secure-` prefixes. CSRF token is NOT HttpOnly (JS-readable for header submission).
- **API tokens**: `cmc_` prefixed, SHA-256 hashed in DB, bypass CSRF (see ADR-011).
- **Rate limiting**: Atomic Lua script in Redis. Login: 5/15min per IP. Refresh: 10/min per IP. No reset on successful login.

### Authorization

- Role-based access control (RBAC) per server
- Permission bits computed from member roles (BigInt bitmask)
- Channel-level permission overrides

### Plugin Sandbox

- V8 isolates for JavaScript plugins
- Declarative permissions (must request access)
- Resource limits (CPU, memory, network)

## Key Decisions

| Decision          | Rationale                           | Alternative Considered                       |
| ----------------- | ----------------------------------- | -------------------------------------------- |
| Monorepo          | Shared types, atomic deploys        | Multi-repo (rejected: coordination overhead) |
| TypeScript + Rust | Velocity + performance where needed | All TypeScript (rejected: media perf)        |
| LiveKit           | Battle-tested WebRTC SFU            | Custom SFU (rejected: complexity)            |
| PostgreSQL        | ACID, JSON support, mature          | MongoDB (rejected: need relations)           |
| Redis             | Proven pub/sub, caching             | Kafka (rejected: overkill for MVP)           |

See [/docs/adr/](../adr/) for detailed Architecture Decision Records.
