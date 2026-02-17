# Plan: F045 — Native Agent Integration

**Feature**: F045 | **Status**: 🚧 In Progress | **Created**: 2026-02-17

## Overview

Implement native agent integration in Commune: `user_type` enum, API token auth, global agent status, artifacts system, and frontend UI. Five sub-features with clear dependency ordering.

## Prerequisites

- [x] Read feature spec: [docs/features/f045-native-agent-integration.md](../features/f045-native-agent-integration.md)
- [x] Read BACKLOG.md for feature ID reservation
- [x] Read existing schema.ts, auth-middleware.ts, csrf-middleware.ts, websocket-handler.ts
- [x] Read presence-service.ts, agent-memory-service.ts, agent-routes.ts
- [x] Understand existing bot framework (F024a), agent APIs (F038), agent status (F042)

## Implementation Steps

### Phase 1: F045a — Agent User Type + Server Settings

**Migration 0024** (`packages/db/migrations/0024_add_agent_user_type.sql`):

- Add `user_type VARCHAR(10) NOT NULL DEFAULT 'human'` to users
- Add `owner_id UUID REFERENCES users(id)` to users
- Add `agent_meta JSONB` to users
- Backfill: `SET user_type = 'bot' WHERE is_bot = true`
- Backfill: `SET owner_id = bots.owner_id` from bots table
- Add CHECK constraint: `user_type IN ('human', 'bot', 'agent')`
- Add CHECK constraint: `user_type = 'human' OR owner_id IS NOT NULL`
- Add index on `user_type` and `owner_id`

**Migration 0025** (`packages/db/migrations/0025_add_server_agent_settings.sql`):

- Add `agents_enabled BOOLEAN NOT NULL DEFAULT false` to servers
- Add `max_agents_per_user INTEGER NOT NULL DEFAULT 3` to servers

**Schema** (`packages/db/src/schema.ts`):

- Add `userType`, `ownerId`, `agentMeta` columns to users table definition
- Add `agentsEnabled`, `maxAgentsPerUser` to servers table definition
- Export `AgentMeta` interface for the JSONB type

**Types** (`packages/types/src/agent.ts`):

- Add `AgentProfile` interface (id, username, displayName, userType, ownerId, agentMeta, createdAt)
- Add `AgentMeta` interface (description?, capabilities?, avatarUrl?)
- Add `AgentServerSettings` interface (agentsEnabled, maxAgentsPerUser)
- Add `UserType` union type: 'human' | 'bot' | 'agent'

**Service** (`services/chat/src/services/agent-memory-service.ts`):

- Update `verifyAgentUser()`: check `user_type IN ('bot', 'agent')` instead of `isBot`

**Agent Profile Service** (`apps/gateway/src/services/agent-profile-service.ts`):

- `createAgent(serverId, ownerId, data)` → creates user with user_type='agent', owner_id set, adds to server members
- `listAgents(serverId)` → list agents in server
- `getAgent(userId)` → get agent profile
- `updateAgent(userId, ownerId, data)` → update agent (only owner can update)
- `deleteAgent(userId, ownerId)` → soft delete agent
- `getAgentServerSettings(serverId)` → get server agent settings
- `updateAgentServerSettings(serverId, userId, settings)` → update (server owner/admin only)

**Routes** (`apps/gateway/src/routes/agent-profile-routes.ts`):

- `POST /servers/:serverId/agents` — create agent (auth required, checks agents_enabled + max count)
- `GET /servers/:serverId/agents` — list server agents
- `GET /agents/:userId` — get agent profile
- `PATCH /agents/:userId` — update agent (owner only)
- `DELETE /agents/:userId` — delete agent (owner only)
- `GET /servers/:serverId/settings/agents` — get settings
- `PATCH /servers/:serverId/settings/agents` — update settings (server owner/admin)

**Gateway index.ts**:

- Import and mount agent-profile-routes at `/api/v1`

**Journal** (`packages/db/migrations/meta/_journal.json`):

- Add entries for 0024 and 0025

### Phase 2: F045b — API Token Auth

**Migration 0026** (`packages/db/migrations/0026_add_api_tokens.sql`):

- Create `api_tokens` table (id, user_id, name, token_prefix, token_hash, scopes, created_at, last_used_at, expires_at, revoked_at)
- Partial index on token_prefix WHERE revoked_at IS NULL
- Index on user_id

**Schema** (`packages/db/src/schema.ts`):

- Add `apiTokens` table definition

**Types** (`packages/types/src/agent.ts`):

- Add `ApiToken` interface (id, name, prefix, scopes, createdAt, lastUsedAt, expiresAt)
- Add `ApiTokenCreateResponse` (token + prefix — full token shown once)
- Add `ApiTokenScope` union type

**Token Service** (`apps/gateway/src/services/token-service.ts`):

- `generateToken(userId, name, scopes, expiresAt?)` → generate cmc\_ token, hash with SHA-256, store prefix + hash
- `verifyToken(rawToken)` → extract prefix, lookup by prefix, verify SHA-256 hash, return userId + scopes
- `listTokens(userId)` → list user's tokens (prefix only, never full token)
- `revokeToken(tokenId, userId)` → set revoked_at
- `updateLastUsed(tokenId)` → update last_used_at (fire-and-forget)

**Auth Middleware** (`apps/gateway/src/middleware/auth-middleware.ts`):

- Add early check: if Bearer token starts with `cmc_`, delegate to token-service.verifyToken()
- Set userId from token's user_id
- Store scopes in context via new `tokenScopes` variable
- Add `requireScope(scope)` middleware factory

**CSRF Middleware** (`apps/gateway/src/middleware/csrf-middleware.ts`):

- Add early check: if Authorization header contains `Bearer cmc_`, skip CSRF validation

**WebSocket Handler** (`apps/gateway/src/ws/websocket-handler.ts`):

- In `upgradeToWebSocket()`: check for Authorization header with `cmc_` prefix
- Verify via token-service, check ws:connect scope
- Return WSData on success

**Routes** (`apps/gateway/src/routes/token-routes.ts`):

- `POST /tokens` — create token (auth required, body: name, scopes, expiresAt?)
- `GET /tokens` — list user's tokens
- `DELETE /tokens/:tokenId` — revoke token

**Gateway index.ts**:

- Import and mount token-routes at `/api/v1`

**Journal**: Add entry for 0026

### Phase 3: F045c — Global Agent Status + Activity Events (parallel with Phase 4)

**Migration 0027** (`packages/db/migrations/0027_add_activity_events.sql`):

- Create `activity_events` table
- Indexes on (user_id, created_at) and (server_id, created_at)

**Schema** (`packages/db/src/schema.ts`):

- Add `activityEvents` table definition

**Types** (`packages/types/src/agent.ts`):

- Add `busy` to PresenceStatus (in settings.ts or wherever defined)
- Add `AgentStatusUpdate` interface for global status (extends existing per-channel)
- Add `ActivityEvent` interface
- Add `SubagentInfo` interface
- Add WS event types: `AgentStatusEvent`, `AgentActivityEvent`

**Presence Service** (`apps/gateway/src/services/presence-service.ts`):

- Extend `setOnline()`, `getPresence()`, `getPresenceInternal()` to handle agent fields:
  - `agentActivity` (text)
  - `agentActivityDetail` (text)
  - `agentChannelId` (uuid)
- Add `updateAgentStatus(userId, activity, detail?, channelId?)` function
- Add `getSubagents(userId)` / `setSubagents(userId, subagents[])` using separate Redis key

**Activity Service** (`apps/gateway/src/services/activity-service.ts`):

- `recordActivity(userId, serverId, eventType, description?, metadata?)` → insert into activity_events
- `getActivityFeed(serverId?, userId?, limit, before?)` → cursor-paginated feed
- `cleanupOldEvents(days)` → delete events older than N days

**Routes** (`apps/gateway/src/routes/agent-status-routes.ts`):

- `PUT /agents/:userId/status` — update global agent status (token auth, scope: agent:status)
- `GET /agents/activity` — global activity feed
- `GET /agents/:userId/activity` — per-agent activity feed

**WS broadcast**: Use `broadcastToServer()` with `agent:status` and `agent:activity` event types

**Gateway index.ts**: Mount routes, add auto-prune setInterval for activity_events (30 days)

**Journal**: Add entry for 0027

### Phase 4: F045d — Artifacts System (parallel with Phase 3)

**Migration 0028** (`packages/db/migrations/0028_add_artifacts.sql`):

- Create `artifacts` table with indexes
- CHECK constraint on type

**Schema** (`packages/db/src/schema.ts`):

- Add `artifacts` table definition

**Types** (`packages/types/src/agent.ts`):

- Add `Artifact` interface (id, authorId, serverId, channelId?, type, title, summary?, content, metadata, pinned, createdAt, updatedAt)
- Add `ArtifactType` union: 'html' | 'markdown' | 'json' | 'image' | 'text'
- Add WS event types: `ArtifactCreatedEvent`, `ArtifactUpdatedEvent`, `ArtifactDeletedEvent`

**Artifact Service** (`apps/gateway/src/services/artifact-service.ts`):

- `createArtifact(authorId, serverId, data)` → insert, broadcast artifact:created
- `getArtifact(id)` → select
- `listArtifacts(serverId, filters?)` → cursor-paginated list
- `updateArtifact(id, authorId, data)` → update, broadcast artifact:updated
- `deleteArtifact(id, authorId)` → delete, broadcast artifact:deleted
- `renderArtifact(id)` → return sanitized HTML with CSP headers

**Routes** (`apps/gateway/src/routes/artifact-routes.ts`):

- `POST /artifacts` — create (token auth, scope: agent:artifacts)
- `GET /artifacts` — list (paginated, filter by author/channel/type/server)
- `GET /artifacts/:id` — get single
- `PUT /artifacts/:id` — update
- `DELETE /artifacts/:id` — delete
- `GET /artifacts/:id/render` — sandboxed HTML render

**Gateway index.ts**: Mount artifact routes

**Journal**: Add entry for 0028

### Phase 5: F045e — Agent Frontend + WebSocket

**Stores**:

- `apps/web/src/stores/agents.ts` — agent list, status, CRUD
- `apps/web/src/stores/artifacts.ts` — artifact list, CRUD

**WS Events**:

- Subscribe to `agent:status`, `agent:activity`, `artifact:created`, `artifact:updated`, `artifact:deleted`
- Update stores on receive

**Components**:

- `AgentSidebar/` — list of agents with status dots
- `AgentDetailPanel/` — slide-out panel
- `ArtifactViewer/` — modal viewer (iframe, markdown, JSON, image)
- `ArtifactBrowser/` — card grid browser
- Server Settings additions: agents toggle + max slider
- User Settings additions: "My Agents" section, token management

## Test Strategy

| Layer       | Area                  | Key Tests                                  |
| ----------- | --------------------- | ------------------------------------------ |
| Unit        | Token service         | Generate, verify, revoke, expired tokens   |
| Unit        | Agent profile service | CRUD, ownership checks, server limits      |
| Unit        | Artifact service      | CRUD, size limits, ownership               |
| Unit        | Activity service      | Record, query, cleanup                     |
| Integration | Auth middleware       | JWT vs cmc\_ token routing, scope checking |
| Integration | CSRF exemption        | cmc\_ tokens skip CSRF                     |
| Integration | WS upgrade            | cmc\_ token WS auth                        |

## Documentation Updates

After implementation:

- [ ] Update docs/architecture/data-model/bots-agents.md (new tables)
- [ ] Update docs/architecture/components/agent-apis.md (new endpoints)
- [ ] Update BACKLOG.md (F045 status)
- [ ] Add to WHATS_NEW.md
- [ ] Update dependency graph in BACKLOG.md

## Risks & Mitigations

| Risk                       | Impact | Likelihood | Mitigation                                             |
| -------------------------- | ------ | ---------- | ------------------------------------------------------ |
| Token leak                 | High   | Low        | SHA-256 + prefix lookup, full token shown once         |
| HTML XSS in artifacts      | High   | Medium     | Server-side sanitization, sandboxed iframe, strict CSP |
| Migration backfill failure | Medium | Low        | Transaction wrapping, test with existing data          |

## Execution Log

### Session 1 (2026-02-17)

- Created feature spec and plan docs
- Starting implementation with agent team
