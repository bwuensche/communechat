# ADR-005: Chat Service Extraction

## Status

Superseded — Chat Service was re-merged into the Gateway as part of the modular monolith simplification (March 2026). All chat functionality now lives in `apps/gateway/src/modules/`.

## Context

The Gateway monolith initially handled all functionality including authentication, server management, channels, messages, search, files, voice, and presence. As the codebase grew, the Gateway became harder to maintain and scale.

Chat functionality (messages, channels, categories, search) represents a significant portion of the codebase with distinct scaling requirements. Message operations are read-heavy and benefit from independent scaling. Additionally, separating chat logic enables:

- Independent deployment and scaling
- Better fault isolation
- Clearer code organization
- Easier testing

## Decision

Extract chat functionality from Gateway into a dedicated Chat Service (`services/chat`) that runs on port 3001. The Gateway becomes a stateless proxy that:

1. Authenticates incoming requests (REST and WebSocket)
2. Forwards chat operations to Chat Service via HTTP
3. Subscribes to Redis pub/sub for real-time events
4. Broadcasts events to connected WebSocket clients

### Architecture

```
Client → Gateway (auth) → Chat Service (business logic) → PostgreSQL
                ↑                    ↓
                └──── Redis pub/sub ─┘
```

### HTTP Client Pattern

Gateway uses a typed HTTP client (`apps/gateway/src/lib/chat-client.ts`) to communicate with Chat Service. The client:

- Returns discriminated unions (`{ ok: true; data } | { ok: false; error }`)
- Handles all error cases explicitly
- Passes user ID as a parameter (already authenticated by Gateway)

### Internal API Contract

Chat Service exposes these internal endpoints (no authentication - Gateway already authenticated):

- `POST /messages` - Create message
- `GET /messages/:id` - Get message
- `GET /messages/channel/:channelId` - List messages
- `PATCH /messages/:id` - Edit message
- `DELETE /messages/:id` - Delete message
- `GET /channels/server/:serverId` - List channels
- `POST /channels` - Create channel
- `GET /search` - Search messages

## Consequences

### Positive

- **Independent scaling**: Chat Service can scale based on message volume
- **Fault isolation**: Chat Service issues don't affect auth or voice
- **Cleaner code**: Clear separation of concerns
- **Easier testing**: Chat logic tested in isolation
- **Future flexibility**: Can replace or enhance Chat Service independently

### Negative

- **Network overhead**: Extra HTTP hop for chat operations
- **Operational complexity**: Two services to deploy and monitor
- **Distributed debugging**: Logs spread across services

### Neutral

- **Same database**: Both services use the same PostgreSQL instance (acceptable for current scale)
- **Redis dependency**: Both services depend on Redis for pub/sub

## Alternatives Considered

### Alternative 1: Keep Monolith

- **Pros**: Simpler deployment, no network overhead, easier debugging
- **Cons**: Harder to scale, tangled code, all-or-nothing deploys
- **Why rejected**: The codebase complexity was already causing friction

### Alternative 2: Full Microservices (separate DB per service)

- **Pros**: True isolation, independent data stores
- **Cons**: Complex data consistency, higher operational burden
- **Why rejected**: Overkill for current scale, can migrate later if needed

### Alternative 3: Event-Driven (Gateway publishes, Chat subscribes)

- **Pros**: Loose coupling, async processing
- **Cons**: Eventual consistency issues, harder to implement CRUD
- **Why rejected**: Chat operations require synchronous responses

## References

- [Architecture Overview](../architecture/OVERVIEW.md)
- [Chat Service API](../architecture/components/chat-service.md)
