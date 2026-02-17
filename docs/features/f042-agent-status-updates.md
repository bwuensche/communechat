# F042: Agent Status Updates

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004, F024a, F037, F038

## Summary

Agents (bots) can broadcast real-time status updates (e.g. "thinking...", "searching knowledge base...") with configurable colors. Statuses appear in the typing indicator area with a pulsing colored dot, and override the streaming badge text during active message streaming. Statuses are stored in Redis with a 120s TTL and auto-clear when the agent starts streaming or sends a message.

## Why

- Agents performing multi-step tasks (searching, analyzing, generating) leave users with no visibility between trigger and response
- Status updates provide meaningful feedback during long-running operations
- Colored statuses allow agents to communicate urgency/phase at a glance (info=searching, warning=long wait, success=finishing)

## Acceptance Criteria

- [x] `PUT /api/v1/channels/:channelId/status` sets agent status text + color
- [x] `DELETE /api/v1/channels/:channelId/status` clears agent status
- [x] Status stored in Redis with 120s TTL (auto-cleanup on agent disconnection)
- [x] Status published via existing Redis pub/sub → WebSocket broadcast flow
- [x] Frontend displays status in TypingIndicator area with colored pulsing dot
- [x] Agents with active status filtered from "X is typing..." display
- [x] Streaming badge shows status text + colored dot instead of "Streaming..." when status is active
- [x] Auto-clear: status cleared server-side on stream start and message send (bot only)
- [x] Client-side staleness cleanup removes statuses older than 120s
- [x] Rate limited: 30 status updates per minute
- [x] Status text max 200 characters
- [x] 5 predefined color values: primary, success, warning, info, error

## Architecture

### Flow

```
Agent → PUT /api/v1/channels/:id/status (Gateway, auth)
     → PUT /agent/channels/:id/status (Chat Service)
     → Redis SET agent:status:{channelId}:{userId} (TTL 120s)
     → Redis PUBLISH server:{serverId}:messages (agent:status:update event)
     → Gateway broadcastToServer (existing handleRedisEvent flow)
     → WebSocket → Frontend handleAgentStatusUpdate
     → TypingIndicator / MessageItem streaming badge
```

### Components

| Component      | Change   | Details                                                                |
| -------------- | -------- | ---------------------------------------------------------------------- |
| packages/types | Modified | `AgentStatusColor`, `AgentStatusUpdate`, `AgentStatusUpdateEvent`      |
| services/chat  | New      | agent-status-service.ts (Redis storage + pub/sub)                      |
| services/chat  | Modified | pubsub.ts (event type + publish), agent-routes.ts (2 endpoints)        |
| services/chat  | Modified | stream-service.ts (auto-clear), message-service.ts (auto-clear)        |
| apps/gateway   | Modified | pubsub.ts (event union), chat-client.ts (proxy), redis.ts (rate limit) |
| apps/gateway   | Modified | agent-routes.ts (2 gateway routes)                                     |
| apps/web       | Modified | messages store (state + handler + staleness)                           |
| apps/web       | Modified | TypingIndicator (agent status rendering)                               |
| apps/web       | Modified | MessageItem (dynamic streaming badge)                                  |

## API Endpoints

| Method | Path                                 | Description        |
| ------ | ------------------------------------ | ------------------ |
| PUT    | `/api/v1/channels/:channelId/status` | Set agent status   |
| DELETE | `/api/v1/channels/:channelId/status` | Clear agent status |

### PUT Request Body

```json
{
  "text": "Searching knowledge base...",
  "color": "info"
}
```

### Color Palette

| Value     | CSS Token             | Use Case                    |
| --------- | --------------------- | --------------------------- |
| `primary` | `--color-primary-400` | Default, general processing |
| `success` | `--color-success-400` | Completion stages           |
| `warning` | `--color-warning-400` | Waiting, long operations    |
| `info`    | `--color-info-400`    | Research, searching         |
| `error`   | `--color-error-400`   | Problems, retrying          |

## WebSocket Event

```typescript
"agent:status:update": {
  channelId: string;
  userId: string;
  username: string;
  text: string;    // "" = clear
  color: string;   // "primary" | "success" | "warning" | "info" | "error"
}
```

## Data Changes

No database schema changes. Status is ephemeral in Redis:

```
Key: agent:status:{channelId}:{userId}  (STRING, TTL 120s)
Value: { text, color, updatedAt }
```

## Design Decisions

- **Redis-only storage**: Status is ephemeral — no DB table needed. 120s TTL handles agent disconnections automatically.
- **Reuse existing pub/sub channel**: Events published to `server:{serverId}:messages` like all other events. Gateway's generic `handleRedisEvent` → `broadcastToServer` forwards it without code changes.
- **Auto-clear on stream/send**: Prevents stale "searching..." status persisting after the agent starts responding. Fire-and-forget calls (`.catch(() => {})`) so failures don't block the main operation.
- **Username lookup in chat service**: Rather than passing username from gateway through every hop, the agent-status-service looks it up from the users table. Single cheap query, keeps the API surface clean.
- **Client-side staleness**: Even though Redis TTL handles server-side expiry, the frontend runs its own 120s cleanup in the existing staleness interval to handle the case where the clear event is missed.

## Implementation Notes

- Rate limit: 30/min per user, configured in `apps/gateway/src/lib/redis.ts`
- Chat service validates color against allowlist and text length (200 char max)
- TypingIndicator container changed from flex-row to flex-column to stack agent statuses above typing text
- MessageItem reads `agentStatuses` from the messages store to conditionally override the streaming badge
- Bot detection in message-service uses `author.isBot` from the existing users query (no extra DB call)

## Files Created/Modified

**New Files:**

- `services/chat/src/services/agent-status-service.ts` — Status service

**Modified Files:**

- `packages/types/src/agent.ts` — `AgentStatusColor`, `AgentStatusUpdate` types
- `packages/types/src/events/index.ts` — `AgentStatusUpdateEvent`, ServerToClientEvents
- `services/chat/src/lib/pubsub.ts` — Event type + publish function
- `services/chat/src/routes/agent-routes.ts` — PUT/DELETE status endpoints
- `services/chat/src/services/stream-service.ts` — Auto-clear on stream start
- `services/chat/src/services/message-service.ts` — Auto-clear on bot message send
- `apps/gateway/src/lib/pubsub.ts` — Event in RedisMessageEvent union
- `apps/gateway/src/lib/chat-client.ts` — Proxy functions
- `apps/gateway/src/routes/agent-routes.ts` — Gateway routes with rate limiting
- `apps/gateway/src/lib/redis.ts` — Rate limit config
- `apps/web/src/stores/messages.ts` — agentStatuses state, handler, staleness cleanup
- `apps/web/src/components/TypingIndicator/TypingIndicator.tsx` — Agent status rendering
- `apps/web/src/components/TypingIndicator/TypingIndicator.module.css` — Agent status styles
- `apps/web/src/components/MessageItem/MessageItem.tsx` — Dynamic streaming badge

## Dependencies

- **Requires**: F004 (Real-time Messaging), F024a (Bot Framework), F037 (Message Streaming), F038 (Agent APIs)
- **Enhances**: F037 (streaming badge now shows contextual status)

## Related

- [BACKLOG.md](../../BACKLOG.md) — F042
- [Agent APIs](../architecture/components/agent-apis.md) — API reference
- [f037-message-streaming.md](f037-message-streaming.md) — Streaming (enhanced by this feature)
- [f038-agent-apis.md](f038-agent-apis.md) — Agent APIs (sibling feature)
