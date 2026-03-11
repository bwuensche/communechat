# F043: Agent-Centric Thread & Reply API

**ID**: F043 | **Status**: ✅ Done | **Priority**: P1 | **Size**: L
**Created**: 2026-02-15

---

## A) Current-State Map

### A.1 Existing Thread/Reply Endpoints

| Method | Path                    | Purpose                                             | File                                             |
| ------ | ----------------------- | --------------------------------------------------- | ------------------------------------------------ |
| POST   | `/messages/:id/thread`  | Create thread from message (requires initial reply) | `apps/gateway/src/modules/threads/routes.ts:54`  |
| GET    | `/threads/:id`          | Get thread with preview (parent message + metadata) | `apps/gateway/src/modules/threads/routes.ts:93`  |
| GET    | `/threads/:id/messages` | Get thread replies (cursor pagination)              | `apps/gateway/src/modules/threads/routes.ts:110` |
| POST   | `/threads/:id/messages` | Reply to thread                                     | `apps/gateway/src/modules/threads/routes.ts:136` |
| GET    | `/channels/:id/threads` | List channel threads (by lastReplyAt)               | `apps/gateway/src/modules/threads/routes.ts:172` |
| POST   | `/threads/summaries`    | Batch-load thread summaries for message IDs         | `apps/gateway/src/modules/threads/routes.ts:197` |
| POST   | `/threads/:id/archive`  | Archive a thread (read-only)                        | `apps/gateway/src/modules/threads/routes.ts:220` |

**Agent-specific endpoints (F038)** — no thread support today:

| Method | Path                        | Purpose                                                         | File                                           |
| ------ | --------------------------- | --------------------------------------------------------------- | ---------------------------------------------- |
| GET    | `/channels/:id/context`     | Compact channel catch-up (messages, pins, files, thread counts) | `apps/gateway/src/modules/agents/routes.ts:27` |
| GET    | `/channels/:id/activity`    | Message count + participants since timestamp                    | `apps/gateway/src/modules/agents/routes.ts:52` |
| GET    | `/servers/:id/search/agent` | Cross-channel FTS with compact results                          | `apps/gateway/src/modules/agents/routes.ts:77` |

**WebSocket events:**

| Direction | Event             | Purpose                                      |
| --------- | ----------------- | -------------------------------------------- |
| C→S       | `thread:create`   | Create thread (messageId + content + nonce)  |
| C→S       | `thread:reply`    | Reply to thread (threadId + content + nonce) |
| S→C       | `thread:created`  | Broadcast: thread created with first reply   |
| S→C       | `thread:reply`    | Broadcast: new reply in thread               |
| S→C       | `thread:updated`  | Broadcast: thread metadata changed           |
| S→C       | `thread:archived` | Broadcast: thread archived                   |

### A.2 Current Data Model

**`threads` table** (`packages/db/src/schema.ts:354-382`):

| Column                 | Type             | Notes                           |
| ---------------------- | ---------------- | ------------------------------- |
| `id`                   | uuid PK          |                                 |
| `channel_id`           | uuid FK→channels | ON DELETE CASCADE               |
| `parent_message_id`    | uuid FK→messages | UNIQUE (one thread per message) |
| `name`                 | varchar(100)     | Optional thread title           |
| `creator_id`           | uuid FK→users    |                                 |
| `reply_count`          | integer          | Denormalized counter            |
| `last_reply_at`        | timestamp        | Denormalized for sorting        |
| `last_reply_author_id` | uuid FK→users    | Denormalized                    |
| `archived_at`          | timestamp        | null = active                   |
| `created_at`           | timestamp        |                                 |

**`messages` table** (thread-relevant columns, `schema.ts:258-308`):

| Column              | Type             | Notes                                             |
| ------------------- | ---------------- | ------------------------------------------------- |
| `id`                | uuid PK          |                                                   |
| `channel_id`        | uuid FK→channels |                                                   |
| `author_id`         | uuid FK→users    |                                                   |
| `content`           | text             |                                                   |
| `thread_id`         | uuid FK→threads  | null for channel messages, set for thread replies |
| `mentions_user_ids` | jsonb            | string[] of mentioned user IDs                    |
| `mentions_everyone` | boolean          |                                                   |
| `deleted_at`        | timestamp        | Soft delete                                       |
| `created_at`        | timestamp        |                                                   |

### A.3 Current Indexes

| Index                          | Columns                           | Type             |
| ------------------------------ | --------------------------------- | ---------------- |
| `idx_threads_channel`          | `channel_id`                      | B-tree           |
| `idx_threads_parent_message`   | `parent_message_id`               | UNIQUE           |
| `idx_threads_last_reply`       | `last_reply_at`                   | B-tree           |
| `idx_messages_thread`          | `thread_id`                       | B-tree           |
| `idx_messages_thread_created`  | `thread_id, created_at`           | B-tree composite |
| `idx_messages_author`          | `author_id`                       | B-tree           |
| `idx_messages_channel_created` | `channel_id, created_at`          | B-tree composite |
| `idx_messages_mentions`        | `mentions_user_ids`               | GIN              |
| `idx_messages_content_fts`     | `to_tsvector('english', content)` | GIN              |

### A.4 Current Pagination

- **Type**: Cursor-based using `before`/`after` message UUIDs
- **Implementation**: Looks up cursor message's `created_at`, then filters `< createdAt` or `> createdAt` (`apps/gateway/src/modules/threads/service.ts:541-557`)
- **Default limit**: 50, max 100
- **Ordering**: `DESC created_at` (reversed to oldest-first on output)
- **hasMore**: Fetches `limit+1`, slices to `limit`
- **Gap**: Cursor is non-opaque (raw UUID), no ordering guarantees beyond timestamp

### A.5 Known Performance Risks & Missing Indexes

1. **No index for "threads where user is parent message author"** — the key agent query ("threads on my messages") requires joining `threads → messages` and filtering by `messages.author_id`. Missing composite index `(threads.parent_message_id, messages.author_id)` means this is a seq-scan or nested-loop join on large datasets.

2. **No index for "threads where user has participated"** — finding threads where an agent has replied requires scanning `messages WHERE author_id = ? AND thread_id IS NOT NULL`, then deduplicating thread_ids. No covering index exists.

3. **`getChannelThreads` returns ALL threads** without cursor pagination — uses only `limit` (default 20) with `ORDER BY last_reply_at DESC`. No cursor for incremental loading.

4. **Thread summaries fetch does N+1 on authors** — `getThreadSummariesForMessages` makes 2 queries (threads + authors), but the authors query uses `IN (...)` which is fine for small batches but has no limit check.

5. **No `updated_at` on threads** — impossible to do delta sync ("give me threads changed since X").

6. **`getThreadReplies` cursor uses timestamp comparison** with `<` which can miss messages with identical timestamps (Postgres `NOW()` microsecond precision, but JS `Date` has ms precision — a known gotcha from LEARNINGS L025).

7. **No batch message fetch** — there's no endpoint to fetch multiple messages by ID in one call.

---

## B) Agent-Centric Requirements

### B.1 Jobs To Be Done

An AI agent needs to:

1. **Discover threads it should respond to** — "What threads exist on messages I originally wrote, where someone has replied?"
2. **Catch up on thread activity** — "What's new in my threads since I last checked?"
3. **Read thread context efficiently** — "Give me the thread's parent message + last N replies, without fetching full author objects"
4. **Search within threads** — "Find messages matching a keyword in a specific thread or across all threads"
5. **Batch-fetch referenced messages** — "Give me messages X, Y, Z in one call (for following reply chains)"
6. **Track thread state changes** — "Which threads were created/updated/archived since cursor C?"
7. **Reply to threads** — Already supported via existing API

### B.2 Prioritized Requirements

**P0 — Must Have (MVP)**

| ID  | Requirement                                                                                                                                      | Rationale                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| R1  | **GET `/agents/threads`** — list threads where parent message was authored by the authenticated agent, with cursor pagination and `since` filter | Core use case: agent finds threads it needs to respond to |
| R2  | **GET `/agents/threads/:id/context`** — compact thread context (parent + latest N replies, oldest-first, compact format)                         | Agent needs minimal context to formulate response         |
| R3  | **GET `/agents/threads/activity`** — threads with new replies since cursor, scoped to agent's authored messages                                  | Incremental sync: agent polls for new activity            |
| R4  | **GET `/messages/batch`** — fetch multiple messages by ID (max 50) in compact format                                                             | Efficiently hydrate references (reply chains, quotes)     |

**P1 — Should Have**

| ID  | Requirement                                                          | Rationale                                                                |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| R5  | Cursor pagination on `GET /channels/:id/threads`                     | Existing endpoint lacks cursor; agents processing large channels need it |
| R6  | `fields` parameter for sparse fieldsets on thread endpoints          | Reduce payload: agent doesn't need avatarUrl, displayName                |
| R7  | `expand` parameter for optional author/reaction/attachment inclusion | Agent controls what data it gets                                         |
| R8  | Thread search: extend agent search to support `inThread` filter      | Agent finds specific info within a thread                                |

**P2 — Nice to Have**

| ID  | Requirement                                                          | Rationale                              |
| --- | -------------------------------------------------------------------- | -------------------------------------- |
| R9  | Thread participant list (distinct authors in thread)                 | Agent knows who's in the conversation  |
| R10 | Thread summary/digest endpoint (participants + topic + key messages) | High-level thread overview for triage  |
| R11 | `ETag`/`If-None-Match` caching on thread reads                       | Reduce bandwidth for polling agents    |
| R12 | Vector/hybrid search interface for thread content                    | Future: semantic search within threads |

### B.3 Measurable Goals

| Metric                                       | Target                              |
| -------------------------------------------- | ----------------------------------- |
| Latency: thread list (R1)                    | < 100ms p95                         |
| Latency: thread context (R2)                 | < 150ms p95                         |
| Latency: batch messages (R4)                 | < 100ms p95                         |
| Payload: compact thread context (20 replies) | < 4KB                               |
| Payload: agent thread list (20 threads)      | < 6KB                               |
| Query count per agent polling cycle          | ≤ 2 (activity + context per thread) |
| Cache hit rate (ETag on thread context)      | > 60% for polling agents            |

---

## C) Proposed API Design

### C.1 New Endpoint Set

All new endpoints mounted under `/api/v1` with `authMiddleware`. Agent-optimized endpoints use `CompactMessage` format.

#### C.1.1 Agent Thread Discovery

```
GET /api/v1/agents/threads
```

List threads where the authenticated user authored the parent message.

**Query Parameters:**

| Param       | Type     | Default  | Description                                                          |
| ----------- | -------- | -------- | -------------------------------------------------------------------- |
| `since`     | ISO 8601 | —        | Only threads with activity after this timestamp                      |
| `cursor`    | string   | —        | Opaque cursor for pagination (base64-encoded `lastReplyAt:threadId`) |
| `limit`     | int      | 20       | Max threads to return (1–50)                                         |
| `status`    | string   | `active` | `active`, `archived`, or `all`                                       |
| `channelId` | uuid     | —        | Filter to specific channel                                           |

**Response:**

```json
{
  "threads": [
    {
      "id": "t-uuid-1",
      "channelId": "ch-uuid",
      "channelName": "general",
      "parentMessage": {
        "id": "msg-uuid",
        "content": "How should we handle auth?",
        "authorName": "agent-author",
        "createdAt": "2026-02-10T14:00:00Z"
      },
      "replyCount": 5,
      "lastReplyAt": "2026-02-15T09:30:00Z",
      "lastReplyAuthor": "alice",
      "newReplySince": true,
      "archivedAt": null,
      "createdAt": "2026-02-10T14:01:00Z"
    }
  ],
  "cursor": "eyJsYXN0UmVwbHlBdCI6...",
  "hasMore": true
}
```

#### C.1.2 Agent Thread Context

```
GET /api/v1/agents/threads/:threadId/context
```

Get compact thread context for agent consumption.

**Query Parameters:**

| Param     | Type     | Default | Description                                                 |
| --------- | -------- | ------- | ----------------------------------------------------------- |
| `limit`   | int      | 20      | Max replies to include (1–100)                              |
| `since`   | ISO 8601 | —       | Only replies after this timestamp                           |
| `include` | string   | —       | Comma-separated: `reactions`, `attachments`, `participants` |

**Response:**

```json
{
  "thread": {
    "id": "t-uuid-1",
    "channelId": "ch-uuid",
    "channelName": "general",
    "replyCount": 5,
    "archivedAt": null,
    "createdAt": "2026-02-10T14:01:00Z"
  },
  "parentMessage": {
    "id": "msg-uuid",
    "content": "How should we handle auth?",
    "authorName": "agent-author",
    "authorId": "u-agent",
    "createdAt": "2026-02-10T14:00:00Z"
  },
  "replies": [
    {
      "id": "r-uuid-1",
      "content": "I think JWT is the way to go",
      "authorName": "alice",
      "authorId": "u-alice",
      "createdAt": "2026-02-10T14:05:00Z",
      "editedAt": null
    },
    {
      "id": "r-uuid-2",
      "content": "Agree, with refresh tokens",
      "authorName": "bob",
      "authorId": "u-bob",
      "createdAt": "2026-02-10T14:10:00Z",
      "editedAt": null
    }
  ],
  "hasMoreReplies": false,
  "participants": [
    { "name": "alice", "id": "u-alice", "replyCount": 3 },
    { "name": "bob", "id": "u-bob", "replyCount": 2 }
  ]
}
```

#### C.1.3 Agent Thread Activity (Delta Sync)

```
GET /api/v1/agents/threads/activity
```

Get threads with new activity since a cursor. Scoped to threads on messages authored by the authenticated user.

**Query Parameters:**

| Param       | Type     | Default      | Description                   |
| ----------- | -------- | ------------ | ----------------------------- |
| `since`     | ISO 8601 | **required** | Activity since this timestamp |
| `channelId` | uuid     | —            | Filter to specific channel    |
| `limit`     | int      | 20           | Max threads (1–50)            |

**Response:**

```json
{
  "threads": [
    {
      "id": "t-uuid-1",
      "channelName": "general",
      "parentMessageId": "msg-uuid",
      "parentContent": "How should we handle auth?",
      "newReplyCount": 2,
      "totalReplyCount": 5,
      "lastReplyAt": "2026-02-15T09:30:00Z",
      "lastReplyAuthor": "alice",
      "latestReply": {
        "id": "r-uuid-5",
        "content": "Can you clarify the token rotation?",
        "authorName": "alice",
        "createdAt": "2026-02-15T09:30:00Z"
      }
    }
  ],
  "syncCursor": "2026-02-15T09:30:00.123456Z",
  "hasMore": false
}
```

#### C.1.4 Batch Message Fetch

```
POST /api/v1/messages/batch
```

Fetch multiple messages by ID in compact format.

**Request Body:**

```json
{
  "messageIds": ["msg-1", "msg-2", "msg-3"],
  "include": ["reactions", "attachments"]
}
```

**Response:**

```json
{
  "messages": {
    "msg-1": {
      "id": "msg-1",
      "content": "Hello world",
      "authorName": "alice",
      "authorId": "u-alice",
      "channelId": "ch-uuid",
      "channelName": "general",
      "createdAt": "2026-02-10T14:00:00Z",
      "editedAt": null,
      "threadId": null
    },
    "msg-2": {
      "id": "msg-2",
      "content": "[deleted]",
      "authorName": "bob",
      "authorId": "u-bob",
      "channelId": "ch-uuid",
      "channelName": "general",
      "createdAt": "2026-02-10T14:05:00Z",
      "editedAt": null,
      "threadId": "t-uuid-1"
    }
  },
  "missing": ["msg-3"]
}
```

### C.2 Enhanced Existing Endpoints

#### C.2.1 Cursor Pagination for Channel Threads

Enhance existing `GET /channels/:id/threads`:

**New Query Parameters:**

| Param    | Type     | Default | Description                                     |
| -------- | -------- | ------- | ----------------------------------------------- |
| `cursor` | string   | —       | Opaque cursor (base64 `lastReplyAt:threadId`)   |
| `since`  | ISO 8601 | —       | Only threads with activity after this timestamp |

**Response (enhanced):**

```json
{
  "threads": [...],
  "cursor": "eyJsYXN0...",
  "hasMore": true
}
```

### C.3 Pagination Spec

**Cursor Format**: Opaque base64-encoded JSON `{ "t": "<ISO timestamp>", "id": "<uuid>" }`

- **Encoding**: `btoa(JSON.stringify({ t: lastReplyAt, id: threadId }))`
- **Decoding**: Server decodes, uses `(last_reply_at, id) < (cursor.t, cursor.id)` for keyset pagination
- **Ordering guarantee**: `last_reply_at DESC, id DESC` (deterministic for ties)
- **Deletions**: Cursor remains valid; deleted items are simply skipped
- **Edits**: Thread metadata updates don't change cursor position (cursor is based on `last_reply_at`)

**For message cursors** (thread replies): Same pattern with `(created_at, id)`.

### C.4 Field Projection & Expansions

**`fields` parameter** (future, P1):

```
GET /agents/threads?fields=id,replyCount,lastReplyAt,parentContent
```

Omits: `channelName`, `lastReplyAuthor`, `parentMessage.authorName`, etc.

**`include` parameter** (immediate):

| Value          | Effect                                 |
| -------------- | -------------------------------------- |
| `reactions`    | Include reaction summaries on messages |
| `attachments`  | Include attachment metadata            |
| `participants` | Include thread participant list        |

**Hard limits:**

- `limit` max: 50 threads, 100 messages
- `messageIds` max: 50 per batch request
- `include` params: max 3 values

### C.5 Search Hooks

Extend the existing agent search endpoint:

```
GET /api/v1/servers/:serverId/search/agent?q=auth&inThread=t-uuid-1
```

New parameter `inThread` (uuid) restricts search to messages with `thread_id = :inThread`.

**Future interface for vector search:**

```
GET /api/v1/servers/:serverId/search/agent?q=auth&mode=hybrid
```

Where `mode` can be `fts` (default), `vector`, or `hybrid`. This is a placeholder — no vector index exists today.

### C.6 Consistency Model

| Read                     | Consistency         | Rationale                                          |
| ------------------------ | ------------------- | -------------------------------------------------- |
| Thread list / activity   | **Eventual** (< 1s) | `last_reply_at` updated asynchronously after reply |
| Thread context / replies | **Strong**          | Direct DB read, no caching layer                   |
| Batch messages           | **Strong**          | Direct DB read                                     |
| Search                   | **Eventual** (< 5s) | FTS index updates asynchronously                   |

**Caching (P2):**

- `ETag` on thread context: hash of `(threadId, replyCount, lastReplyAt)`
- `If-None-Match`: return 304 if unchanged
- Agent polling cycle: request with `ETag` → 304 saves bandwidth

### C.7 Permissions Model

| Operation            | Rule                                                                |
| -------------------- | ------------------------------------------------------------------- |
| List agent's threads | User must be member of the server containing the thread's channel   |
| Read thread context  | User must be member of the server (checked via channel → server)    |
| Read thread replies  | User must be member of the server                                   |
| Batch fetch messages | User must be member of each message's server (enforced per-message) |
| Search in thread     | User must be member of the server                                   |

**Visibility of deleted/moderated content:**

- Soft-deleted messages show `"[deleted]"` for content, empty attachments/reactions
- Archived threads are readable but not writable
- No agent-specific scoping — agents have same visibility as the user they authenticate as

**Redaction rules for agent scopes:**

- Agents see the same content as their authenticated user
- No special redaction beyond standard soft-delete handling
- Future: per-channel agent permissions could restrict which channels an agent can read

---

## D) Data Model & Indexing Changes

### D.1 New Indexes (Migration 0022)

```sql
-- D1: Index for "threads on messages authored by user X"
-- Supports R1 (agent thread discovery): join threads → messages WHERE author_id = ?
-- Use: SELECT t.* FROM threads t JOIN messages m ON t.parent_message_id = m.id
--      WHERE m.author_id = ? ORDER BY t.last_reply_at DESC
CREATE INDEX idx_threads_creator ON threads(creator_id);

-- D2: Index for "threads with activity since timestamp" in a channel
-- Supports R3 (activity endpoint) and R5 (cursor pagination)
-- Use: WHERE channel_id = ? AND last_reply_at > ? ORDER BY last_reply_at DESC, id DESC
CREATE INDEX idx_threads_channel_activity
  ON threads(channel_id, last_reply_at DESC, id DESC);

-- D3: Covering index for thread replies by author (agent participation)
-- Supports: "threads where I have replied" query
-- Use: SELECT DISTINCT thread_id FROM messages WHERE author_id = ? AND thread_id IS NOT NULL
CREATE INDEX idx_messages_author_thread
  ON messages(author_id, thread_id)
  WHERE thread_id IS NOT NULL;
```

### D.2 Schema Addition: `updated_at` on threads

```sql
-- D4: Add updated_at column for delta sync
ALTER TABLE threads ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT NOW();

-- D5: Index for delta sync queries
CREATE INDEX idx_threads_updated ON threads(updated_at DESC);
```

Update the Drizzle schema to include:

```typescript
updatedAt: timestamp("updated_at").defaultNow().notNull(),
```

And update `replyToThread()` and `archiveThread()` to set `updatedAt: new Date()` alongside other updates.

### D.3 Adjacency List vs Materialized Path

**Current model**: Flat adjacency list — messages have `thread_id` FK to threads, no nesting within threads.

**Recommendation**: Keep flat adjacency list. Reasons:

1. **Threads are one level deep** — there's no reply-to-reply within a thread (same as Slack/Discord). Adding a materialized path adds complexity with zero benefit.
2. **Query patterns are simple** — "get all messages in thread X ordered by created_at" is a single indexed query.
3. **If nested replies are needed later**, add a `reply_to_message_id` FK column to messages (adjacency within thread). Do NOT use materialized path unless read-heavy tree traversal is needed.

### D.4 Reply-To / Quote References (Future)

Not implemented today. When needed, add:

```sql
ALTER TABLE messages ADD COLUMN reply_to_message_id UUID REFERENCES messages(id) ON DELETE SET NULL;
CREATE INDEX idx_messages_reply_to ON messages(reply_to_message_id) WHERE reply_to_message_id IS NOT NULL;
```

This enables "replies to X" queries without changing the thread model.

### D.5 Summary of All Schema Changes

| Change                         | Type                | Migration |
| ------------------------------ | ------------------- | --------- |
| `idx_threads_creator`          | New index           | 0022      |
| `idx_threads_channel_activity` | New index           | 0022      |
| `idx_messages_author_thread`   | New index (partial) | 0022      |
| `threads.updated_at`           | New column + index  | 0022      |

---

## E) Performance Plan

### E.1 Query Plans — Avoiding N+1

**Agent Thread Discovery (R1):**

```sql
-- Single query with JOIN, uses idx_threads_creator + idx_threads_channel_activity
SELECT t.*, m.content AS parent_content, u.username AS parent_author_name,
       u2.username AS last_reply_author_name, ch.name AS channel_name
FROM threads t
JOIN messages m ON t.parent_message_id = m.id
JOIN users u ON m.author_id = u.id
LEFT JOIN users u2 ON t.last_reply_author_id = u2.id
JOIN channels ch ON t.channel_id = ch.id
WHERE t.creator_id = :userId
  AND (t.last_reply_at, t.id) < (:cursorTime, :cursorId)
ORDER BY t.last_reply_at DESC, t.id DESC
LIMIT :limit + 1;
```

1 query. No N+1 — all joins done in SQL.

**Thread Context (R2):**

```sql
-- Query 1: Thread + parent message (1 query)
SELECT t.*, m.content, u.username, ch.name
FROM threads t
JOIN messages m ON t.parent_message_id = m.id
JOIN users u ON m.author_id = u.id
JOIN channels ch ON t.channel_id = ch.id
WHERE t.id = :threadId;

-- Query 2: Replies with authors (1 query, uses idx_messages_thread_created)
SELECT msg.id, msg.content, msg.created_at, msg.edited_at,
       u.username AS author_name, u.id AS author_id
FROM messages msg
JOIN users u ON msg.author_id = u.id
WHERE msg.thread_id = :threadId AND msg.deleted_at IS NULL
ORDER BY msg.created_at ASC
LIMIT :limit + 1;

-- Optional Query 3: Participants (1 query, only if include=participants)
SELECT u.username, u.id, COUNT(*) AS reply_count
FROM messages msg
JOIN users u ON msg.author_id = u.id
WHERE msg.thread_id = :threadId AND msg.deleted_at IS NULL
GROUP BY u.id, u.username;
```

2–3 queries total. Reactions/attachments loaded via existing batch helpers if `include=reactions,attachments`.

**Batch Messages (R4):**

```sql
-- Single query with IN clause (max 50 IDs)
SELECT m.id, m.content, m.created_at, m.edited_at, m.channel_id, m.thread_id,
       m.deleted_at, u.username, u.id AS author_id, ch.name AS channel_name
FROM messages m
JOIN users u ON m.author_id = u.id
JOIN channels ch ON m.channel_id = ch.id
WHERE m.id IN (:id1, :id2, ..., :idN);
```

1 query. Postgres handles `IN (...)` with up to 50 UUIDs efficiently via index.

### E.2 Caching Strategy

| Data                 | Cache                | TTL | Invalidation                      |
| -------------------- | -------------------- | --- | --------------------------------- |
| Thread list (R1)     | None (fast query)    | —   | —                                 |
| Thread context (R2)  | ETag (P2)            | —   | `thread:reply` event changes ETag |
| Batch messages (R4)  | None (one-shot)      | —   | —                                 |
| Thread activity (R3) | Redis (cursor state) | 1h  | Per-agent cursor tracking         |

**Per-thread ETag (P2):** Computed as `sha256(threadId + replyCount + lastReplyAt)`. Agent sends `If-None-Match` → server returns 304 if unchanged. Saves bandwidth for polling agents.

### E.3 Payload Budgeting

| Endpoint                     | Default response                            | Compact message size        | Total budget |
| ---------------------------- | ------------------------------------------- | --------------------------- | ------------ |
| Thread list (20 threads)     | ~120B/thread metadata + ~80B/parent preview | —                           | ~4KB         |
| Thread context (20 replies)  | ~150B/reply compact message                 | ~3KB replies + ~200B thread | ~3.5KB       |
| Thread activity (10 threads) | ~200B/thread + ~150B latest reply           | —                           | ~3.5KB       |
| Batch messages (50 msgs)     | ~150B/message                               | —                           | ~7.5KB       |

All within a single TCP segment (< 16KB). Compared to existing `ThreadWithPreview` responses (~400B/thread with full author objects), compact format saves ~60%.

### E.4 Rate Limits

| Endpoint              | Limit  | Window   | Rationale                  |
| --------------------- | ------ | -------- | -------------------------- |
| Agent thread list     | 30/min | Per user | Moderate polling           |
| Agent thread context  | 60/min | Per user | Multiple threads per cycle |
| Agent thread activity | 30/min | Per user | Polling endpoint           |
| Batch messages        | 30/min | Per user | One-shot queries           |

Reuse existing `checkRateLimitGeneric` from `apps/gateway/src/platform/redis.ts`.

### E.5 Migration & Rollout Plan

**Phase 1: Schema migration (non-breaking)**

1. Deploy migration 0022 (new indexes + `updated_at` column)
2. Backfill `updated_at = COALESCE(last_reply_at, created_at)` for existing threads
3. Update thread service to set `updated_at` on mutations

**Phase 2: New endpoints (additive)**

1. Add agent thread service in chat service
2. Add agent thread routes in gateway
3. Deploy behind existing auth — no feature flag needed (new endpoints only)

**Phase 3: Enhanced existing endpoints (backward-compatible)**

1. Add `cursor` + `hasMore` to `GET /channels/:id/threads` response
2. Existing clients ignore `cursor` field; new agents use it
3. Add `inThread` filter to agent search

**Phase 4: Caching (P2)**

1. Add ETag computation to thread context
2. Add `If-None-Match` handling

**No breaking changes.** All existing endpoints continue working unchanged. New endpoints are purely additive.

---

## F) Implementation Tasks

### Task 1: Database Migration 0022

**Files:**

- `packages/db/migrations/0022_agent_thread_indexes.sql` (new)
- `packages/db/migrations/meta/_journal.json` (update)
- `packages/db/src/schema.ts` (add `updatedAt` to threads table)

**Work:**

1. Create SQL migration with indexes D1–D3 and `updated_at` column + index D4–D5
2. Add `updatedAt` to Drizzle schema for threads table
3. Add backfill SQL: `UPDATE threads SET updated_at = COALESCE(last_reply_at, created_at)`
4. Update journal

**Tests:** `pnpm run validate-migrations` in packages/db

**Acceptance:** Migration runs cleanly; `EXPLAIN ANALYZE` on key queries shows index usage.

---

### Task 2: Update Thread Service — Set `updated_at`

**Files:**

- `apps/gateway/src/modules/threads/service.ts` (edit)

**Work:**

1. In `replyToThread()` (line 462): add `updatedAt: new Date()` to the `.set()` call
2. In `archiveThread()` (line 918): add `updatedAt: new Date()` to the `.set()` call
3. In `createThread()` (line 283): `updatedAt` uses default from schema

**Tests:** Update `apps/gateway/src/modules/threads/service.test.ts` — verify `updatedAt` is set after reply/archive.

**Acceptance:** `updatedAt` column is maintained on all thread mutations.

---

### Task 3: Agent Thread Service (Chat Service)

**Files:**

- `apps/gateway/src/modules/agents/thread-service.ts` (new)

**Work:**

1. `getAgentThreads(userId, options)` — query threads where `creator_id = userId`, with cursor pagination + `since` filter, JOIN to messages + users + channels for compact format
2. `getAgentThreadContext(threadId, userId, options)` — compact thread + parent + replies
3. `getAgentThreadActivity(userId, since, options)` — threads with `last_reply_at > since` and `creator_id = userId`, include latest reply preview
4. `batchGetMessages(messageIds, userId)` — fetch messages by IDs, check membership per-channel

All functions return compact types (`CompactMessage`-style), not full `ThreadWithPreview`.

**Tests:** `apps/gateway/src/modules/agents/thread-service.test.ts` — unit tests with mock DB.

**Acceptance:** All 4 functions work correctly with proper permission checks.

---

### Task 4: Agent Thread Routes (Chat Service)

**Files:**

- `apps/gateway/src/modules/agents/routes.ts` (new)
- `apps/gateway/src/index.ts` (mount routes)

**Work:**

1. `GET /agent/threads` → `getAgentThreads`
2. `GET /agent/threads/:threadId/context` → `getAgentThreadContext`
3. `GET /agent/threads/activity` → `getAgentThreadActivity`
4. `POST /agent/messages/batch` → `batchGetMessages`

**Tests:** Integration tests (HTTP-level) if existing patterns support it.

**Acceptance:** Routes respond correctly with Zod-validated inputs.

---

### Task 5: Gateway Agent Thread Routes

**Files:**

- `apps/gateway/src/modules/agents/routes.ts` (edit — add new routes)
- `apps/gateway/src/modules/agents/routes.ts` (edit — add proxy functions)

**Work:**

1. Add 4 new proxy functions in `chat-client.ts`: `getAgentThreads`, `getAgentThreadContext`, `getAgentThreadActivity`, `batchGetMessages`
2. Add 4 route handlers in `agent-routes.ts` with `authMiddleware` + Zod validation + rate limiting
3. Wire up rate limits using existing `checkRateLimitGeneric`

**Tests:** Existing gateway test patterns.

**Acceptance:** All 4 endpoints accessible via Gateway, auth + rate limits enforced.

---

### Task 6: Types Package — Agent Thread Types

**Files:**

- `packages/types/src/agent.ts` (edit — add new types)
- `packages/types/src/index.ts` (verify exports)

**Work:**

1. Add `AgentThread`, `AgentThreadContext`, `AgentThreadActivity`, `BatchMessageRequest`, `BatchMessageResponse` types
2. Add validation schemas in `packages/utils/src/validation.ts`
3. Export from `packages/types`

**Tests:** TypeScript compilation check.

**Acceptance:** Types are importable from `@commune/types`.

---

### Task 7: Enhanced Channel Threads — Cursor Pagination

**Files:**

- `apps/gateway/src/modules/threads/service.ts` (edit `getChannelThreads`)
- `apps/gateway/src/modules/threads/routes.ts` (edit route handler)
- `apps/gateway/src/modules/threads/routes.ts` (edit route handler)
- `apps/gateway/src/modules/agents/routes.ts` (edit proxy function)

**Work:**

1. Add `cursor` query parameter to `getChannelThreads`
2. Parse cursor, apply keyset pagination `(last_reply_at, id) < (cursor.t, cursor.id)`
3. Return `cursor` and `hasMore` in response
4. Keep backward compatible — cursor is optional

**Tests:** Test pagination with cursor, test without cursor (legacy behavior).

**Acceptance:** Existing clients unaffected; new clients can paginate.

---

### Task 8: Agent Search — Thread Filter

**Files:**

- `apps/gateway/src/modules/search/service.ts` (edit)
- `packages/utils/src/validation.ts` (edit — add `inThread` to schema)
- `apps/gateway/src/modules/agents/routes.ts` (edit — pass `inThread`)

**Work:**

1. Add `inThread` parameter to `agentSearchQuerySchema`
2. When `inThread` provided, add `AND thread_id = :threadId` to search query
3. Pass through gateway

**Tests:** Test search with and without `inThread` filter.

**Acceptance:** `GET /servers/:id/search/agent?q=auth&inThread=t-uuid` returns only messages in that thread.

---

### Task 9: Documentation Updates

**Files:**

- `docs/architecture/components/agent-apis.md` (edit — add new endpoints)
- `docs/architecture/data-model/agents.md` (edit — add indexes, `updated_at`)
- `docs/features/f011-threads-replies.md` (edit — reference F043)
- `BACKLOG.md` (edit — add F043 entry, update next ID to F044)
- `WHATS_NEW.md` (edit — add entry)

**Acceptance:** All documentation reflects new API surface.

---

### Dependency Graph

```
Task 1 (migration)
  ├── Task 2 (update thread service - updated_at)
  ├── Task 6 (types)
  │     └── Task 3 (agent thread service)
  │           └── Task 4 (chat service routes)
  │                 └── Task 5 (gateway routes)
  └── Task 7 (cursor pagination) — independent
  └── Task 8 (search filter) — independent

Task 9 (docs) — after all others
```

**Recommended implementation order:** T1 → T6 → T2 → T3 → T4 → T5 → T7 → T8 → T9

---

## Recommended Path

**Implement first for biggest win:**

1. **Task 1 + Task 2** (migration + updated_at) — foundation, < 1 hour
2. **Task 6 + Task 3 + Task 4 + Task 5** (agent thread discovery + context) — core agent value, 2–3 hours
3. **Task 7** (cursor pagination on existing endpoint) — quick quality-of-life improvement

These 7 tasks unlock the primary agent use case: _"As an agent, find threads on my messages where someone has replied, read the context, and respond."_

Tasks 8 (search filter) and 9 (docs) are follow-up work. P2 items (ETag caching, field projection) should be deferred until agents are actively using the new endpoints and latency/bandwidth data confirms the need.
