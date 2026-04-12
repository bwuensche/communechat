# Guide: Service-to-Service Integration

How services communicate in the Commune architecture. There are two mechanisms: HTTP calls for synchronous request-response work, and Redis pub/sub for real-time fan-out to connected clients.

## Communication Patterns Overview

```
┌────────────────────────────────────────────────────────────────┐
│  Gateway (apps/gateway)                                        │
│                                                                │
│  User Request → Route Handler → Service Function              │
│                                      │                        │
│                          ┌───────────┴───────────┐            │
│                          ▼                       ▼            │
│               HTTP call to service      Redis publish         │
│               (synchronous)             (async fan-out)       │
└──────────────────────────┬────────────────────────────────────┘
                           │
                    ┌──────▼──────┐
                    │ Chat Service │
                    │ (services/  │
                    │  chat)      │
                    └─────────────┘
```

---

## 1. HTTP Calls from Gateway to Services

For synchronous operations where the gateway needs a result before responding to the client, the gateway makes an HTTP call to the relevant service.

### The File-Linking Pattern

When a user sends a message with attachments, the message is created in the gateway, then the gateway calls the `linkFilesToMessage` function (which is internal to the gateway's files module) to associate the uploaded files with the new message. For cases where a separate service needs to trigger file operations, the service calls back to the gateway's internal API.

The internal API key is set via the `INTERNAL_API_KEY` environment variable and must be passed in the `X-Internal-Api-Key` header on every internal HTTP call.

Example: a service calling the gateway's internal file-link endpoint:

```typescript
// In a service that needs to link files to a message created by the gateway
const GATEWAY_URL = process.env.GATEWAY_URL ?? "http://localhost:3000";
const INTERNAL_API_KEY = process.env.INTERNAL_API_KEY ?? "";

export async function linkFilesToMessage(
  fileIds: string[],
  messageId: string,
): Promise<void> {
  const response = await fetch(`${GATEWAY_URL}/api/v1/internal/files/link`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Api-Key": INTERNAL_API_KEY,
    },
    body: JSON.stringify({ fileIds, messageId }),
  });

  if (!response.ok) {
    throw new Error(`Failed to link files: ${response.statusText}`);
  }
}
```

---

## 2. Internal API Pattern

Internal endpoints live under `/api/v1/internal` on the public gateway. They are exempt from CSRF checking (see `apps/gateway/src/platform/csrf.ts`) and require the `X-Internal-Api-Key` header instead of a user JWT.

### Current internal endpoints

```
POST  /api/v1/internal/files/link
      Body: { fileIds: string[]; messageId: string }
      Links uploaded files to a message after message creation.

GET   /api/v1/internal/files/batch
      Query: ids=messageId1,messageId2,...
      Batch-fetches attachments for multiple messages (prevents N+1 queries).
```

### Security model

- `INTERNAL_API_KEY` is set via environment variable on both caller and gateway.
- Only services running in the same trusted network (or VPN) should have access to this key.
- Never expose internal endpoints publicly — keep them behind network-level controls in production.
- Internal routes carry `auth: "internal-api-key"` and `requiredScopes: ["internal"]` in the route-security manifest (`apps/gateway/src/platform/route-security.ts`). The `pnpm lint` step validates every route has a matching policy entry.

---

## 3. Redis Pub/Sub for Real-Time Events

For events that need to reach all WebSocket clients connected to a server, the gateway publishes to a Redis channel. The WebSocket handler subscribes and fans out to individual connections.

### Channel naming

```
server:{serverId}:messages   — all events for a specific server
dm:user:{userId}             — direct message events for a user
```

### Publishing an event (in a gateway service module)

```typescript
import { publishMessageEvent } from "../../platform/pubsub";

// After a successful DB write
await publishMessageEvent(serverId, {
  type: "message:new",
  channelId,
  message: {
    id: newMessage.id,
    channelId,
    content: newMessage.content,
    editedAt: null,
    createdAt: newMessage.createdAt,
    author: { id, username, displayName, avatarUrl },
  },
  nonce,
});
```

Always publish after a confirmed DB write, not before.

### Subscribing (WebSocket handler)

```typescript
import { subscribeToServer } from "../platform/pubsub";

// One subscription per server, not per client — see LEARNINGS L024
const unsubscribe = await subscribeToServer(serverId, (event) => {
  // Fan out to all WebSocket clients watching this server
  broadcastToServer(serverId, event);
});
```

The subscriber uses a single deduplicated Redis connection (`getRedis().duplicate()`) with a `Map<channel, Set<handler>>` to multiplex many WebSocket sessions over one TCP connection per channel.

### All event types

The full union type `RedisMessageEvent` is defined in `apps/gateway/src/platform/pubsub.ts`. All events follow the `type: "noun:verb"` convention (e.g., `"message:new"`, `"role:updated"`, `"voice:join"`). See [docs/concepts/event-types.md](../concepts/event-types.md) for the complete list.

---

## 4. Choosing the Right Pattern

| Criterion            | HTTP Internal Call              | Redis Pub/Sub                                           |
| -------------------- | ------------------------------- | ------------------------------------------------------- |
| **Direction**        | Caller needs a result           | Fire-and-forget broadcast                               |
| **Timing**           | Synchronous (blocks until done) | Asynchronous (non-blocking)                             |
| **Audience**         | One service                     | All connected WebSocket clients                         |
| **Example use case** | Link files to a message         | Notify clients of a new message                         |
| **Failure mode**     | HTTP error — caller can retry   | No delivery guarantee to clients (reconnect handles it) |
| **When to use**      | Service needs data from Gateway | Real-time event must reach browser                      |

**Rule of thumb**: use HTTP for request-response work where you need a result or want to enforce ordering. Use Redis pub/sub when you need to broadcast state changes to all clients in a server without blocking the HTTP handler.

---

## 5. Adding a New Internal Endpoint

Follow this checklist when you need to expose a new internal endpoint:

- [ ] Add the route under `/api/v1/internal/...` in the appropriate module's routes file (or a dedicated `internal-routes.ts`).
- [ ] Do not apply `authMiddleware` to internal routes — instead, verify the `X-Internal-Api-Key` header directly.
- [ ] Add the path to `EXEMPT_PATHS` in `apps/gateway/src/platform/csrf.ts` if it isn't already covered by the `/api/v1/internal` prefix.
- [ ] Add a policy entry to `apps/gateway/src/platform/route-security.ts` with `auth: "internal-api-key"`, `visibility: "service"`, and `requiredScopes: ["internal"]`.
- [ ] Verify `pnpm lint` passes (it runs `scripts/validate-route-security.ts`).
- [ ] Document the endpoint in `docs/architecture/components/gateway.md` under the Internal API section.

Example policy entry:

```typescript
{
  method: "POST",
  path: "/api/v1/internal/my-resource/action",
  visibility: "service",
  auth: "internal-api-key",
  authorization: "service-token",
  requiredScopes: ["internal"],
  rationale: "Called by MyService to perform X after Y.",
},
```

---

## Related Documentation

- [Adding a Service](./adding-a-service.md) — how to create a new backend service
- [Architecture Overview](../architecture/OVERVIEW.md)
- [Gateway Components](../architecture/components/gateway.md) — full API reference including internal endpoints
- [Event Types](../concepts/event-types.md) — all Redis pub/sub event definitions
