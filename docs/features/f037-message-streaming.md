# Feature: Message Streaming API

**ID**: F037 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Bots and agents can stream message content progressively using a multi-request REST API (start → append → end). Text appears word-by-word as the LLM generates it, rather than waiting for the full response. The frontend renders a blinking cursor and "Streaming..." badge during active streams.

## Why

- LLM responses take 10-30+ seconds — users stare at a typing indicator with no feedback
- Progressive streaming is the standard UX for AI chat (ChatGPT, Claude, etc.)
- Agents are first-class citizens in Commune; their experience should match expectations
- Multi-request REST avoids HMAC auth issues and long-lived HTTP connections

## Acceptance Criteria

- [x] `POST /channels/:channelId/messages/stream` starts a stream (creates DB message, returns streamId)
- [x] `POST /messages/stream/:streamId` appends content to the stream
- [x] `POST /messages/stream/:streamId/end` finalizes the message in DB and cleans up
- [x] All endpoints use JWT cookie auth via Gateway authMiddleware
- [x] One active stream per user per channel (409 STREAM_CONFLICT)
- [x] Content limit: 16,000 characters (400 CONTENT_TOO_LONG)
- [x] Duration limit: 5 minutes (400 STREAM_TIMEOUT)
- [x] Stream state stored in Redis with 120s TTL (auto-cleanup on abandon)
- [x] Throttled pub/sub: at most one `message:streaming:update` per 150ms per stream
- [x] Frontend shows blinking cursor and "Streaming..." badge during active streams
- [x] Action buttons (react, pin, thread, edit, delete) disabled during streaming
- [x] Streaming-aware auto-scroll follows content as it arrives
- [x] Partial markdown sanitized (unclosed fences/bold/italic closed automatically)
- [x] Staleness cleanup removes streaming flag after 30s of no updates
- [x] Final message has no "(edited)" badge — direct DB update bypasses editedAt

## Technical Approach

### Components Affected

| Component     | Change | Details                                                                       |
| ------------- | ------ | ----------------------------------------------------------------------------- |
| services/chat | New    | stream-service.ts (Redis state, throttle, pub/sub)                            |
| services/chat | Modify | message-routes.ts (3 stream routes), pubsub.ts (streaming events)             |
| apps/gateway  | New    | message-stream-routes.ts (auth + proxy)                                       |
| apps/gateway  | Modify | chat-client.ts (3 proxy functions), pubsub.ts (event types), index.ts (mount) |
| apps/web      | Modify | messages store (handlers), MessageItem (UI), MessageList (scroll)             |
| apps/web      | New    | sanitize-partial-markdown.ts utility                                          |

### Interface Contract

```typescript
// REST API (Gateway)
POST /api/v1/channels/:channelId/messages/stream  → { streamId: string, messageId: string }
POST /api/v1/messages/stream/:streamId             → { totalLength: number }
  // Body: { content: string }
POST /api/v1/messages/stream/:streamId/end         → { messageId: string }

// WebSocket Events (Server → Client, via Redis pub/sub)
"message:new"              // Extended: includes streaming?: true flag
"message:streaming:update" // { channelId, messageId, content (accumulated) }
"message:streaming:end"    // { channelId, messageId, finalContent }
```

### Data Changes

No database schema changes. Stream state is ephemeral in Redis:

```
Key: stream:{streamId}  (HASH, TTL 120s)
  userId, channelId, messageId, serverId,
  accumulatedContent, createdAt, lastAppendAt

Key: stream:active:{userId}:{channelId}  (STRING=streamId, TTL 120s)
  Concurrent stream guard
```

### Server-Side Throttling

In-memory timer map in stream-service.ts. First append publishes immediately, then a 150ms `setInterval` checks for pending data. Multiple appends within the interval get batched — only the latest accumulated content is published. Timer is cleared when no more pending updates exist or when the stream ends.

### Frontend Rendering

- Messages store adds `streaming?: boolean` and `streamingUpdatedAt?: number` to Message interface
- `handleStreamingUpdate` finds message by ID, updates content in-place
- `handleStreamingEnd` removes streaming flag, message becomes normal
- MessageItem shows green pulsing dot + "Streaming..." text, blinking cursor after content
- `sanitizePartialMarkdown` closes unclosed code fences, bold, italic, strikethrough
- Staleness interval (15s) removes streaming flag from messages not updated in 30s

## Test Cases

| Scenario          | Given                             | When                     | Then                                                          |
| ----------------- | --------------------------------- | ------------------------ | ------------------------------------------------------------- |
| Start stream      | User has SEND_MESSAGES            | Calls start endpoint     | Stream created, message in DB, streamId returned              |
| Append content    | Stream active, user is owner      | Calls append endpoint    | Content accumulated, throttled pub/sub update                 |
| End stream        | Stream active, user is owner      | Calls end endpoint       | Message updated in DB, streaming:end published, Redis cleaned |
| Concurrent stream | User already streaming in channel | Calls start again        | 409 STREAM_CONFLICT                                           |
| Wrong owner       | Stream owned by another user      | Calls append/end         | 403 STREAM_FORBIDDEN                                          |
| Expired stream    | Stream TTL elapsed (120s idle)    | Calls append             | 404 STREAM_NOT_FOUND                                          |
| Content limit     | Accumulated content > 16K chars   | Calls append             | 400 CONTENT_TOO_LONG                                          |
| Duration limit    | Stream older than 5 minutes       | Calls append             | 400 STREAM_TIMEOUT                                            |
| Abandoned stream  | Client disconnects                | TTL expires              | Redis keys auto-deleted, frontend staleness cleanup           |
| No edited badge   | Stream ends normally              | Message displayed        | No "(edited)" marker                                          |
| Auto-scroll       | User at bottom of chat            | Streaming update arrives | View scrolls to follow new content                            |

## Security Hardening (Post-Review)

- **Zod validation**: Append endpoint uses `zValidator("json", appendStreamContentSchema)` matching all other gateway routes
- **Rate limiting**: All 3 endpoints rate-limited via `checkRateLimitGeneric` (start: 10/min, append: 120/min, end: 10/min)
- **Runtime type guard**: `appendToStream` validates `typeof content === 'string'` before processing
- **Atomic Redis append**: Lua script atomically reads, concatenates, and writes `accumulatedContent` to prevent data loss from concurrent appends

## Implementation Notes

### Direct DB Update on End

`endStream` uses a direct `db.update(messages).set({ content })` instead of `messageService.updateMessage()` to avoid setting `editedAt`, which would cause the message to show an "(edited)" badge in the UI.

### Throttle Architecture

The throttle uses `setInterval` (not `setTimeout`) for consistent timing. The pending publish map always stores the latest data, and the timer publishes whatever is pending at each tick. When no pending data exists, the timer self-clears.

### Gateway Event Forwarding

The Gateway's Redis subscriber in connection-manager.ts generically forwards all events without inspecting their type. Adding new event types to the Chat Service pub/sub automatically routes them to WebSocket clients. The Gateway's pubsub.ts type definitions were updated for type safety only.

### Empty Content on Start

The initial message is created with empty content (`""`). On end, if content is still empty, it's saved as a single space (`" "`) to avoid empty message display issues.

## Files Created/Modified

**New Files:**

- `services/chat/src/services/stream-service.ts` — Core streaming logic
- `apps/gateway/src/routes/message-stream-routes.ts` — Gateway routes with authMiddleware
- `apps/web/src/utils/sanitize-partial-markdown.ts` — Close unclosed markdown constructs

**Modified Files:**

- `services/chat/src/lib/pubsub.ts` — Streaming event types and publish functions
- `services/chat/src/routes/message-routes.ts` — 3 stream routes
- `apps/gateway/src/lib/chat-client.ts` — 3 proxy functions
- `apps/gateway/src/lib/pubsub.ts` — Streaming types in RedisMessageEvent union
- `apps/gateway/src/index.ts` — Mount message-stream-routes
- `apps/web/src/stores/messages.ts` — Streaming flag, handlers, staleness cleanup
- `apps/web/src/components/MessageItem/MessageItem.tsx` — Streaming UI (cursor, badge, disabled actions)
- `apps/web/src/components/MessageItem/MessageItem.module.css` — Streaming cursor + badge styles
- `apps/web/src/components/MessageList/MessageList.tsx` — Streaming-aware auto-scroll

## Dependencies

- **Requires**: F004 (Real-time Messaging), F024a (Bot Framework)
- **Enables**: Future structured streaming (reasoning/tool calls), DM streaming, thread streaming

## Open Questions

None — all design decisions resolved during implementation:

- Auth: JWT cookies (chosen over HMAC to reuse existing Gateway auth)
- Protocol: Multi-request REST (chosen over single NDJSON stream)
- Content mode: Accumulated (chosen over delta for simplicity and late-joining clients)
- Throttle: 150ms server-side (chosen over client-side debounce)

## v1 Scope Boundaries

**Included:** Text-only streaming in server channels with JWT auth
**Not included (v2):** Structured chunks (reasoning/tool calls), DM streaming, thread streaming, HMAC bot auth variant, file attachments during streaming
