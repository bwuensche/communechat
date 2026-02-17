# Plan: F038 - Agent-Tailored APIs

**Author**: Claude Agent | **Created**: 2026-02-07 | **Status**: Draft

## Overview

Implement dedicated REST API endpoints optimized for AI agents and bots interacting with Commune. This includes channel context retrieval, cross-channel search with compact results, persistent bot memory storage, and channel activity polling. Two database migrations add a FTS GIN index and a bot_memory table.

## Prerequisites

Before implementing, complete these steps:

- [ ] Read feature spec: [docs/features/f038-agent-apis.md](../features/f038-agent-apis.md)
- [ ] Read relevant architecture: [Agent APIs](../architecture/components/agent-apis.md)
- [ ] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues
- [ ] Verify dependencies are complete: F004 (Real-time Messaging) ✅, F010 (Message Search) ✅, F024a (Bot Framework) ✅

## Approach

### Option A: Separate Agent Route Files with Shared Query Logic (Recommended)

**Description**: Create new route files for agent endpoints that import and reuse existing service-layer query functions (getMessages, searchMessages, getChannel, etc.) but format responses into compact, LLM-friendly shapes. Bot memory gets its own service and routes.

**Pros**:

- Clean separation between agent and human response formats
- No risk of breaking existing API contracts
- Reuses battle-tested query logic
- Easy to extend with new agent-specific features

**Cons**:

- Some code duplication in response formatting
- Two route files to maintain for overlapping queries

**Effort**: L

### Option B: Add Format Query Parameter to Existing Endpoints

**Description**: Add a `?format=agent` query parameter to existing endpoints that switches the response format.

**Pros**:

- Single route file per resource
- Less code overall

**Cons**:

- Pollutes human-facing routes with agent logic
- Risk of breaking existing clients if format logic has bugs
- Harder to add agent-specific features (memory, activity) that don't have human equivalents

**Why not chosen**: Coupling agent and human formats in the same routes creates maintenance risk and limits agent-specific features.

## Implementation Steps

### Phase 1: Database & Types

1. [ ] Create migration 0018_add_fts_gin_index.sql
   - **Files**: `packages/db/migrations/0018_add_fts_gin_index.sql`, `packages/db/migrations/meta/_journal.json`
   - **Details**: GIN index on `to_tsvector('english', content)` for messages table

2. [ ] Create migration 0019_add_bot_memory.sql
   - **Files**: `packages/db/migrations/0019_add_bot_memory.sql`, `packages/db/migrations/meta/_journal.json`
   - **Details**: bot_memory table with id, bot_id (FK), key, value (JSONB), timestamps. Unique constraint on (bot_id, key). Prefix index with varchar_pattern_ops.

3. [ ] Add bot_memory to Drizzle schema
   - **Files**: `packages/db/src/schema.ts`
   - **Details**: Define botMemory table matching migration

4. [ ] Add agent API types to shared types package
   - **Files**: `packages/types/src/index.ts`
   - **Details**: CompactMessage, CompactSearchResult, AgentContextResponse, ChannelActivity, BotMemoryEntry types

### Phase 2: Backend Services (Chat Service)

5. [ ] Create agent-context service
   - **Files**: `services/chat/src/services/agent-context-service.ts`
   - **Details**: Orchestrates getMessages, getPinnedMessages, getChannel with participant aggregation and recent files. Returns compact format.

6. [ ] Create agent-search service
   - **Files**: `services/chat/src/services/agent-search-service.ts`
   - **Details**: Wraps existing searchMessages with compact formatter. Strips HTML highlights, adds channel name resolution, supports multi-channel IDs.

7. [ ] Create channel-activity service
   - **Files**: `services/chat/src/services/channel-activity-service.ts`
   - **Details**: Queries message count, unique participants, and mention flag since a given timestamp.

8. [ ] Create agent routes in Chat Service
   - **Files**: `services/chat/src/routes/agent-routes.ts`
   - **Details**: GET /channels/:channelId/context, GET /servers/:serverId/search/agent, GET /channels/:channelId/activity

### Phase 3: Backend Services (Bots Service)

9. [ ] Create bot-memory service
   - **Files**: `services/bots/src/services/bot-memory-service.ts`
   - **Details**: CRUD operations on bot_memory table. userId → bots lookup → botId resolution. Prefix-based key listing with LIKE query.

10. [ ] Create bot-memory routes
    - **Files**: `services/bots/src/routes/bot-memory-routes.ts`
    - **Details**: GET/PUT/DELETE /bots/memory/:key, GET /bots/memory (with prefix query param)

### Phase 4: Gateway Integration

11. [ ] Create agent-client proxy functions
    - **Files**: `apps/gateway/src/lib/agent-client.ts`
    - **Details**: HTTP proxy functions for agent context, search, and activity endpoints on Chat Service

12. [ ] Create bot-memory proxy functions
    - **Files**: `apps/gateway/src/lib/bots-client.ts` (extend existing)
    - **Details**: HTTP proxy functions for bot memory CRUD on Bots Service

13. [ ] Create agent gateway routes
    - **Files**: `apps/gateway/src/routes/agent-routes.ts`
    - **Details**: Mount all agent endpoints with authMiddleware

14. [ ] Mount routes in gateway index
    - **Files**: `apps/gateway/src/index.ts`
    - **Details**: app.route("/api/v1", agentRoutes)

### Phase 5: Testing

15. [ ] Write agent-context service tests
    - **Files**: `services/chat/src/services/agent-context-service.test.ts`

16. [ ] Write agent-search service tests
    - **Files**: `services/chat/src/services/agent-search-service.test.ts`

17. [ ] Write channel-activity service tests
    - **Files**: `services/chat/src/services/channel-activity-service.test.ts`

18. [ ] Write bot-memory service tests
    - **Files**: `services/bots/src/services/bot-memory-service.test.ts`

## Test Strategy

| Test Type   | Coverage                              | Location                                                |
| ----------- | ------------------------------------- | ------------------------------------------------------- |
| Unit        | Service functions, compact formatters | `services/chat/src/services/agent-*.test.ts`            |
| Unit        | Bot memory CRUD, userId resolution    | `services/bots/src/services/bot-memory-service.test.ts` |
| Integration | Gateway routes with auth              | Manual testing via curl/httpie                          |

**Key test cases**:

- [ ] Happy path: Agent context returns compact messages, pins, participants, files
- [ ] Happy path: Agent search returns plain-text highlights without HTML
- [ ] Happy path: Bot memory CRUD with prefix listing
- [ ] Error handling: Non-bot user cannot access bot memory (403)
- [ ] Error handling: Invalid channel/server returns 404
- [ ] Edge cases: Empty channel context, search with no results, activity with no messages since timestamp

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/features/f038-agent-apis.md` - Update status to Done, add implementation notes
- [ ] `docs/architecture/components/agent-apis.md` - Add agent API endpoints
- [ ] `docs/architecture/data-model/bots-agents.md` - Add bot_memory table schema
- [ ] `BACKLOG.md` - Mark F038 complete, check acceptance criteria
- [ ] `WHATS_NEW.md` - Add entry for Agent-Tailored APIs

## Risks & Mitigations

| Risk                                        | Impact | Likelihood | Mitigation                                       |
| ------------------------------------------- | ------ | ---------- | ------------------------------------------------ |
| FTS GIN index creation locks messages table | H      | M          | Use CREATE INDEX CONCURRENTLY in migration       |
| Bot memory unbounded growth                 | M      | L          | Add configurable max keys per bot (default 1000) |
| Agent search performance on large servers   | M      | L          | GIN index + pagination + query timeout           |
| userId → botId resolution adds latency      | L      | M          | Cache bot lookup in Redis with short TTL         |

## Open Questions

- [ ] Should agent context include thread summaries or just top-level messages?
- [ ] Should bot memory have a max value size limit? (Suggested: 64KB per value)
- [ ] Should agent search support sorting by date in addition to relevance?

## Review Checklist

Before starting implementation, verify:

- [ ] Approach aligns with feature spec acceptance criteria
- [ ] All dependencies are identified and complete
- [ ] Test strategy covers acceptance criteria
- [ ] Documentation update list is complete
- [ ] No conflicts with existing ADRs
- [ ] Migration numbers (0018, 0019) don't conflict with other in-progress work

---

## Execution Log

### Session 1 - YYYY-MM-DD

**Completed**:

- (Not yet started)

**Next**:

- Phase 1: Database migrations and types

---

## Completion

When plan is complete:

- [ ] All steps checked off
- [ ] All tests passing (`pnpm test`)
- [ ] Lint passing (`pnpm lint`)
- [ ] Documentation updated (run `/docs-touched`)
- [ ] WHATS_NEW.md entry added
- [ ] Plan status changed to "Completed"
- [ ] BACKLOG.md updated
