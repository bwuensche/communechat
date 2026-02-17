# F043: Agent-Centric Thread & Reply API

**Status**: ✅ Done | **Size**: L | **Dependencies**: F011, F038

## Summary

Dedicated REST endpoints optimized for AI agents to discover, read, and poll threads. Agents can find threads where they authored the parent message and someone has replied, retrieve compact thread context for formulating responses, poll for new activity via delta sync, batch-fetch referenced messages, and search within specific threads. All endpoints use compact, LLM-friendly response formats matching the F038 agent API conventions.

## Architecture

Agent thread APIs follow the same proxy pattern as F038: Gateway authenticates via JWT, proxies to Chat Service with `userId`. Thread-specific service logic lives in a new `agent-thread-service.ts` that queries the DB directly with JOINs to avoid N+1 patterns.

### Components

| Component            | Type           | Description                                                |
| -------------------- | -------------- | ---------------------------------------------------------- |
| Agent Thread Service | New service    | Thread discovery, context, activity, batch messages        |
| Agent Thread Routes  | New routes     | Internal chat service routes at `/agent-threads/`          |
| Gateway Routes       | Modified       | 4 new endpoints in `agent-routes.ts` with rate limiting    |
| Chat Client          | Modified       | 4 new proxy functions for agent thread endpoints           |
| Types                | Modified       | 12 new types in `packages/types/src/agent.ts`              |
| Validation           | Modified       | 4 new Zod schemas in `packages/utils/src/validation.ts`    |
| Schema + Migration   | Modified + New | `updated_at` column + 4 indexes on threads/messages tables |
| Agent Search         | Modified       | `inThread` filter parameter for thread-scoped search       |

## API Endpoints

| Method | Path                                       | Description                                  |
| ------ | ------------------------------------------ | -------------------------------------------- |
| GET    | `/api/v1/agents/threads`                   | List threads where agent authored parent msg |
| GET    | `/api/v1/agents/threads/:threadId/context` | Compact thread context (parent + replies)    |
| GET    | `/api/v1/agents/threads/activity`          | Delta sync: threads with new activity        |
| POST   | `/api/v1/agents/messages/batch`            | Batch fetch messages by ID (max 50)          |

### Enhanced Existing Endpoints

| Method | Path                               | Change                                  |
| ------ | ---------------------------------- | --------------------------------------- |
| GET    | `/api/v1/servers/:id/search/agent` | Added `inThread` query parameter (UUID) |

### Endpoint Details

**GET /agents/threads** — Thread Discovery

Query params: `since` (ISO 8601), `cursor` (opaque), `limit` (1-50, default 20), `status` (active/archived/all), `channelId` (UUID)

Returns threads where `creator_id = userId`, ordered by `last_reply_at DESC`. Uses keyset cursor pagination with opaque base64-encoded `{ t: timestamp, id: uuid }` cursors.

**GET /agents/threads/:threadId/context** — Thread Context

Query params: `limit` (1-100, default 20), `since` (ISO 8601), `include` (comma-separated: reactions, attachments, participants)

Returns thread metadata, parent message, and latest N replies in oldest-first order. Checks server membership. Optional participant aggregation with per-user reply counts.

**GET /agents/threads/activity** — Delta Sync

Query params: `since` (ISO 8601, required), `channelId` (UUID), `limit` (1-50, default 20)

Returns threads with `updated_at > since`, including new reply count, total reply count, and latest reply preview. Returns `syncCursor` for next poll.

**POST /agents/messages/batch** — Batch Message Fetch

Body: `{ messageIds: string[] }` (max 50)

Returns a map of `messageId → CompactMessage` plus list of missing IDs. Scoped to servers the user is a member of. Soft-deleted messages show `[deleted]` content.

## Data Changes

### Migration 0022: `0022_agent_thread_indexes.sql`

**New column:**

| Table   | Column       | Type      | Default | Description              |
| ------- | ------------ | --------- | ------- | ------------------------ |
| threads | `updated_at` | TIMESTAMP | NOW()   | Updated on reply/archive |

**New indexes:**

| Index                          | Table    | Columns                                         | Notes                |
| ------------------------------ | -------- | ----------------------------------------------- | -------------------- |
| `idx_threads_creator`          | threads  | `creator_id`                                    | Agent thread lookup  |
| `idx_threads_channel_activity` | threads  | `channel_id, last_reply_at DESC, id DESC`       | Cursor pagination    |
| `idx_messages_author_thread`   | messages | `author_id, thread_id` WHERE thread_id NOT NULL | Thread participation |
| `idx_threads_updated`          | threads  | `updated_at DESC`                               | Delta sync queries   |

Backfill: `UPDATE threads SET updated_at = COALESCE(last_reply_at, created_at)`

### Schema Changes

`updated_at` is set to `new Date()` in `replyToThread()` and `archiveThread()` in `thread-service.ts`.

## Rate Limits

| Endpoint              | Limit           |
| --------------------- | --------------- |
| Agent thread list     | 30 requests/min |
| Agent thread context  | 60 requests/min |
| Agent thread activity | 30 requests/min |
| Batch messages        | 30 requests/min |

## Design Decisions

- **Separate from existing thread endpoints**: Agent responses need compact formats (no full author objects, no avatar URLs). Sharing query logic would require complex conditional formatting. New service is cleaner.
- **`creator_id` as thread ownership proxy**: Threads inherit `creator_id` from the user who creates the thread (which is the parent message author). This serves as a reliable proxy for "threads on my messages" without needing a separate join.
- **Cursor pagination with opaque cursors**: Base64-encoded `{ t, id }` cursors prevent clients from constructing arbitrary cursors and enable keyset pagination for stable ordering.
- **`updated_at` for delta sync**: Avoids expensive queries that scan all threads. Simple timestamp comparison with index support.
- **Batch messages as POST**: Using POST (not GET) because the request contains a list of IDs that could exceed URL length limits.

## Implementation Notes

- Migration: `0022_agent_thread_indexes.sql`
- Service: `services/chat/src/services/agent-thread-service.ts` — 4 functions with SQL JOINs (no N+1)
- Routes: `services/chat/src/routes/agent-thread-routes.ts` — mounted at `/agent-threads/`
- Gateway: Routes added to `apps/gateway/src/routes/agent-routes.ts`
- Proxy: Functions added to `apps/gateway/src/lib/chat-client.ts`
- Types: 12 new interfaces in `packages/types/src/agent.ts`
- Validation: 4 new Zod schemas in `packages/utils/src/validation.ts`
- Rate limits: 4 new entries in `apps/gateway/src/lib/redis.ts`
- Search extension: `inThread` param added to `agentSearchQuerySchema` and `searchMessagesForAgent()`

## Related

- [BACKLOG.md](../../BACKLOG.md) - F043
- [Agent APIs](../architecture/components/agent-apis.md) - API reference
- [Agent Data Model](../architecture/data-model/bots-agents.md) - Table schemas
- [f011-threads-replies.md](f011-threads-replies.md) - Threads feature (dependency)
- [f038-agent-apis.md](f038-agent-apis.md) - Agent APIs (dependency)
- [F043 Plan](../plans/F043-agent-thread-api.md) - Design document
