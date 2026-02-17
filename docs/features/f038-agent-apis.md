# F038: Agent-Tailored APIs

**Status**: ✅ Done | **Size**: L | **Dependencies**: F004, F010, F024a

## Summary

Dedicated REST API endpoints optimized for AI agents and bots interacting with Commune. Provides compact, LLM-friendly response formats for channel context retrieval, cross-channel search, persistent memory storage, and channel activity polling. Agent endpoints share query logic with human-facing APIs but return optimized formats (no HTML, truncated content, minimal author objects).

## Architecture

Agent APIs are separate endpoints from human-facing ones. They share service-layer query logic but diverge at the route/response layer for LLM-optimized formats:

- **Compact messages**: `{ id, content, authorName, createdAt }` instead of full `MessageWithAuthor` with UUIDs, full author objects, attachments, reactions
- **Plain text highlights**: No `<mark>` HTML tags in search results
- **Participant summaries**: `{ name, messageCount, lastMessageAt }` instead of full user objects

### Components

| Component            | Type                  | Description                                                  |
| -------------------- | --------------------- | ------------------------------------------------------------ |
| Agent Context API    | New endpoint          | Channel catch-up: recent messages, pins, participants, files |
| Cross-Channel Search | New endpoint          | Multi-channel FTS with channel name resolution, facets       |
| Agent Memory Store   | New table + endpoints | Persistent key-value storage per agent user (isBot=true)     |
| Channel Activity     | New endpoint          | REST polling for message counts, participants, mentions      |
| FTS GIN Index        | Migration             | Performance prerequisite for search                          |

## API Endpoints

| Method | Path                                     | Description                                       |
| ------ | ---------------------------------------- | ------------------------------------------------- |
| GET    | `/api/v1/channels/:channelId/context`    | Channel context for agent session startup         |
| GET    | `/api/v1/servers/:serverId/search/agent` | Cross-channel search with agent-optimized results |
| GET    | `/api/v1/channels/:channelId/activity`   | Channel activity since timestamp                  |
| GET    | `/api/v1/agents/memory`                  | List memory keys (query: prefix)                  |
| GET    | `/api/v1/agents/memory/:key`             | Get memory value                                  |
| PUT    | `/api/v1/agents/memory/:key`             | Set memory value                                  |
| DELETE | `/api/v1/agents/memory/:key`             | Delete memory value                               |

## Data Changes

### Table: agent_memory (Migration 0019 + 0020)

Originally `bot_memory` keyed on `bot_id` (FK to `bots` table). Migration 0020 decoupled this to key on `user_id` (FK to `users` table) so any user with `isBot=true` can use memory, not just webhook bots registered in the `bots` table.

| Column     | Type         | Description                     |
| ---------- | ------------ | ------------------------------- |
| id         | UUID         | Primary key                     |
| user_id    | UUID         | FK to users(id), CASCADE delete |
| key        | VARCHAR(255) | Storage key                     |
| value      | JSONB        | Stored value                    |
| created_at | TIMESTAMP    | Creation time                   |
| updated_at | TIMESTAMP    | Last update time                |

Unique constraint on (user_id, key). Prefix index with varchar_pattern_ops for efficient LIKE queries.

### New Index: FTS GIN (Migration 0018)

GIN index on `to_tsvector('english', content)` for the messages table. Makes full-text search performant at scale (previously did sequential scans).

## Design Decisions

- **Separate agent endpoints**: Agent responses need LLM-optimized formats that would clutter human UI APIs if bolted on. Share query logic, diverge at response layer.
- **Dedicated agent_memory table**: Simpler than wrapping plugin storage (avoids 3-4 hop resolution chain and Plugin Service dependency). Resolution: userId → check users.isBot → direct CRUD. Decoupled from bots table so AI agent user accounts (not webhook bots) can use memory too.
- **REST polling for activity**: Avoids being the first non-reactive WebSocket feature. Agent controls its own polling interval.
- **Deferred AI features**: Digest mode, keyword extraction, semantic search deferred — agents can summarize raw messages themselves.

## Implementation Notes

- Migration: 0018_add_fts_gin_index.sql, 0019_add_bot_memory.sql, 0020_decouple_agent_memory.sql
- Agent memory resolution: JWT userId → check users.isBot → CRUD on agent_memory (no bots table lookup)
- Search shares core query builder with existing searchMessages, adds compact formatter
- Context API orchestrates existing getMessages, getPinnedMessages, getChannel with new participant aggregation and recent files queries
- **Zod validation**: All agent query/body params validated via schemas in `packages/utils/src/validation.ts` (agentContextQuerySchema, agentSearchQuerySchema, agentMemorySetBodySchema, etc.)
- **Date normalization**: `before`/`after` search params accept both `YYYY-MM-DD` (date-only) and full ISO 8601 datetime strings. Date-only values are normalized to end-of-day (`before`) or start-of-day (`after`) UTC.
- **Admin UI**: Bot status toggle in admin user management (Mark Bot / Revoke Bot buttons)
- **Rate limiting**: Agent search (20/min), memory writes (60/min) — configured in `apps/gateway/src/lib/redis.ts`
- **Memory value size limit**: 64KB max per serialized value (enforced by Zod schema)

## Related

- [BACKLOG.md](../../BACKLOG.md) - F038
- [Agent APIs](../architecture/components/agent-apis.md) - API reference
- [Agent Data Model](../architecture/data-model/bots-agents.md) - Table schemas
- [f024a-bot-framework.md](f024a-bot-framework.md) - Bot framework (dependency)
- [f010-message-search.md](f010-message-search.md) - Message search (dependency)
