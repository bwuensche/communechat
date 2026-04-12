# F045: Native Agent Integration

**ID**: F045 | **Status**: Done | **Priority**: P2 | **Size**: XL
**Dependencies**: F008 (Presence), F038 (Agent APIs), F042 (Agent Status)

## What

Make agents first-class citizens in Commune with dedicated API endpoints for status updates, artifact publishing, and presence — all rendered natively in the UI. Introduces `user_type` enum (human/agent), API token authentication (`cmc_` prefix), global agent status, artifacts system, and full frontend UI.

## Why

Currently agents authenticate via JWT sessions (designed for browser-based humans) and lack native identity, token-based auth, persistent artifacts, or dedicated UI. This feature:

- Gives agents a proper identity separate from legacy webhook-style integrations
- Enables headless API token auth (no cookies/CSRF needed)
- Provides artifact publishing for agent-produced documents
- Extends presence system with agent-specific status fields
- Delivers frontend UI for agent management and artifact browsing

## Sub-Features

| ID    | Name                                  | Size | Dependencies |
| ----- | ------------------------------------- | ---- | ------------ |
| F045a | Agent User Type + Server Settings     | M    | None         |
| F045b | API Token Auth                        | L    | F045a        |
| F045c | Global Agent Status + Activity Events | M    | F045b        |
| F045d | Artifacts System                      | L    | F045b        |
| F045e | Agent Frontend + WebSocket            | XL   | F045c, F045d |

## Acceptance Criteria

### F045a: Agent User Type + Server Settings

- [x] `user_type` column on users table (human/agent) with CHECK constraint
- [x] `owner_id` column on users referencing owner (mandatory for non-human)
- [x] `agent_meta` JSONB column for agent profile (description, capabilities, avatar)
- [x] Backfill for legacy non-human users and owner relationships
- [x] `agents_enabled` and `max_agents_per_user` columns on servers table
- [x] Agent CRUD: POST/GET /servers/:serverId/agents, GET /agents/:userId, PATCH/DELETE /servers/:serverId/agents/:userId (routes moved to server-scoped in F060)
- [x] Server settings: GET/PATCH /servers/:serverId/settings/agents
- [x] `verifyAgentUser()` checks `user_type = 'agent'`

### F045b: API Token Auth

- [x] `api_tokens` table with SHA-256 hash + prefix index (NOT bcrypt)
- [x] Token format: `cmc_` + 48 random bytes (base64url)
- [x] Token CRUD: POST/GET/DELETE /api/v1/tokens
- [x] Auth middleware detects `cmc_` prefix → SHA-256 → prefix lookup → set userId + scopes
- [x] CSRF middleware exempts `Bearer cmc_*` tokens
- [x] WS upgrade accepts `cmc_` tokens (Authorization header)
- [x] Scope system: agent:status, agent:artifacts, messages:send, messages:read, channels:read, ws:connect
- [x] `requireScope()` middleware helper

### F045c: Global Agent Status + Activity Events

- [x] Extend presence Redis HASH: agentActivity, agentActivityDetail, agentChannelId
- [x] Add `busy` to PresenceStatus type
- [x] Subagent tracking: `agent:subagents:{userId}` Redis key
- [x] `activity_events` table (append-only, 30-day auto-prune)
- [x] PUT /agents/:userId/status (token auth, scope: agent:status)
- [x] GET /agents/activity, GET /agents/:userId/activity (paginated feeds)
- [x] WS broadcast: agent:status, agent:activity events

### F045d: Artifacts System

- [x] `artifacts` table with author, channel, type, content fields
- [x] CRUD: POST/GET/PUT/DELETE /artifacts, GET /artifacts/:id/render
- [x] HTML sanitization (DOMPurify or equivalent)
- [x] CSP headers on render endpoint
- [x] Size limits: 5MB content, 255 title, 500 summary
- [x] Cursor-based pagination
- [x] WS broadcast: artifact:created, artifact:updated, artifact:deleted

### F045e: Agent Frontend + WebSocket

- [x] Zustand stores: agentStore, artifactStore
- [x] WS event handlers for agent:_ and artifact:_ events
- [x] Sidebar agent list with status dots
- [x] Agent detail panel (slide-out)
- [x] Artifact viewer modal (HTML iframe, markdown, JSON, image)
- [x] Artifact browser (card grid, type/author filters, cursor pagination)
- [x] Server Settings: agentsEnabled toggle + maxAgentsPerUser slider
- [x] User Settings: "My Agents" section with token management

## Data Changes

### Migration 0024: Agent User Type

```sql
ALTER TABLE users ADD COLUMN user_type VARCHAR(10) NOT NULL DEFAULT 'human';
ALTER TABLE users ADD COLUMN owner_id UUID REFERENCES users(id);
ALTER TABLE users ADD COLUMN agent_meta JSONB;
-- Legacy backfill for pre-agent non-human users and ownership metadata
ALTER TABLE users ADD CONSTRAINT chk_user_type CHECK (user_type IN ('human', 'agent'));
ALTER TABLE users ADD CONSTRAINT chk_nonhuman_owner CHECK (user_type = 'human' OR owner_id IS NOT NULL);
```

### Migration 0025: Server Agent Settings

```sql
ALTER TABLE servers ADD COLUMN agents_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE servers ADD COLUMN max_agents_per_user INTEGER NOT NULL DEFAULT 3;
```

### Migration 0026: API Tokens

```sql
CREATE TABLE api_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(64) NOT NULL,
  token_prefix VARCHAR(12) NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  scopes TEXT[] NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX idx_api_tokens_prefix ON api_tokens(token_prefix) WHERE revoked_at IS NULL;
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);
```

### Migration 0027: Activity Events

```sql
CREATE TABLE activity_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL,
  description TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
CREATE INDEX idx_activity_events_user ON activity_events(user_id, created_at);
CREATE INDEX idx_activity_events_server ON activity_events(server_id, created_at);
```

### Migration 0028: Artifacts

```sql
CREATE TABLE artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES channels(id) ON DELETE SET NULL,
  type VARCHAR(20) NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary VARCHAR(500),
  content TEXT NOT NULL,
  metadata JSONB,
  pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
CREATE INDEX idx_artifacts_author ON artifacts(author_id, created_at);
CREATE INDEX idx_artifacts_server ON artifacts(server_id, created_at);
CREATE INDEX idx_artifacts_channel ON artifacts(channel_id, created_at);
ALTER TABLE artifacts ADD CONSTRAINT chk_artifact_type CHECK (type IN ('html', 'markdown', 'json', 'image', 'text'));
```

## Dependency Graph

```
F045a (User Type + Settings)
  └─> F045b (API Token Auth + WS Token Auth)
        ├─> F045c (Global Status + Activity)
        │     └─> F045e (Frontend + WS Events)
        └─> F045d (Artifacts)
              └─> F045e (Frontend + WS Events)
```

## Key Design Decisions

1. **`user_type` enum vs separate booleans**: Single column prevents impossible states (multiple non-human markers). CHECK constraint ensures valid values.

2. **SHA-256 vs bcrypt for tokens**: bcrypt can't do lookup (random salt means different hash each time). SHA-256 with 384-bit entropy tokens is safe. GitHub, Stripe, GitLab use same approach.

3. **Extend F008 presence vs new system**: Agent status fields added to existing Redis HASH rather than creating parallel system. Saves Redis ops and keeps one source of truth.

4. **Artifacts vs GenUI (F044)**: Different scope — GenUI is inline message components, artifacts are standalone persistent documents (up to 5MB).

5. **CSRF exemption for API tokens**: Headless agents have no cookies, so CSRF double-submit pattern doesn't apply. Bearer `cmc_*` tokens are exempt.

## Technical Notes

### Token Format

- Prefix: `cmc_` (Commune API)
- Body: 48 random bytes, base64url encoded
- Total: ~70 characters
- Storage: SHA-256 hash of full token, first 8 chars as prefix for O(1) lookup
- Display: Full token shown exactly once at creation, then only prefix visible

### Auth Flow

1. Bearer header: `Authorization: Bearer cmc_...`
2. Auth middleware detects `cmc_` prefix
3. SHA-256 hash the token
4. Lookup by prefix (first 8 chars) in api_tokens where revoked_at IS NULL
5. Verify full hash matches
6. Set userId + scopes in Hono context
7. Downstream handlers check scopes via `requireScope()` middleware

### WebSocket Token Auth

1. Client connects to `/ws` with `Authorization` header containing `cmc_` token
2. `upgradeToWebSocket()` checks for `cmc_` token in Authorization header
3. Same SHA-256 verification as REST
4. Scope must include `ws:connect`
5. Returns WSData with userId/username

## ADR References

- [ADR-011: API Token Auth Design](../adr/011-api-token-auth-design.md) — SHA-256 prefix+hash chosen over bcrypt/JWT for headless agent token storage
