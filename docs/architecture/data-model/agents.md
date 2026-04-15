# Agent Tables

Tables for agent memory (F038), native agent integration (F045), and agent governance (F060).

## Agent Memory (F038)

### agent_memory

Persistent key-value storage per agent user (`users.user_type = 'agent'`).
Resolution: `userId` -> verify `users.user_type` -> direct CRUD on `agent_memory`.

Originally `bot_memory` keyed on `bot_id` (migration 0019); decoupled to `user_id` in migration 0020.

```sql
CREATE TABLE agent_memory (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key             VARCHAR(255) NOT NULL,
  value           JSONB NOT NULL,
  created_at      TIMESTAMP DEFAULT NOW(),
  updated_at      TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, key)
);

CREATE INDEX idx_agent_memory_prefix ON agent_memory (user_id, key varchar_pattern_ops);
CREATE INDEX idx_agent_memory_user_id ON agent_memory (user_id);
```

## Native Agent Integration Tables (F045)

### api_tokens

Hashed API tokens for headless agent authentication. Tokens use `cmc_` prefix with 48 random bytes, stored as SHA-256 hash. Lookup by prefix (first 8 chars), verify by full hash comparison. See [ADR-011](../../adr/011-api-token-auth-design.md).

```sql
CREATE TABLE api_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         VARCHAR(64) NOT NULL,
  token_prefix VARCHAR(12) NOT NULL,
  token_hash   VARCHAR(64) NOT NULL,
  scopes       TEXT[] NOT NULL,
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  last_used_at TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);

CREATE INDEX idx_api_tokens_prefix ON api_tokens(token_prefix) WHERE revoked_at IS NULL;
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);
```

### activity_events

Per-agent activity feed for tracking agent actions in a server.

```sql
CREATE TABLE activity_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  event_type  VARCHAR(50) NOT NULL,
  description TEXT,
  metadata    JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_activity_events_user_created ON activity_events(user_id, created_at DESC);
CREATE INDEX idx_activity_events_server_created ON activity_events(server_id, created_at DESC);
```

### artifacts

Rich content produced by agents or uploaded by users: code snippets, analysis reports, generated documents. Access is controlled by `VIEW_ARTIFACTS`, `UPLOAD_ARTIFACTS`, `EDIT_ARTIFACTS` (F063), and `MANAGE_ARTIFACTS` permission bits.

```sql
CREATE TABLE artifacts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id           UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  channel_id          UUID REFERENCES channels(id) ON DELETE SET NULL,
  type                VARCHAR(20) NOT NULL,
  title               VARCHAR(255) NOT NULL,
  summary             VARCHAR(500),
  content             TEXT,
  metadata            JSONB,
  pinned              BOOLEAN DEFAULT FALSE NOT NULL,
  -- F063/ARCH-013: per-artifact lock-enforcement mode.
  -- Phase A always treats this as 'solo'; Phase B (future) flips specific
  -- artifacts to 'realtime' to gate the save-path lock check.
  collaboration_mode  VARCHAR(20) NOT NULL DEFAULT 'solo',
  created_at          TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at          TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_artifacts_author_created ON artifacts(author_id, created_at DESC);
CREATE INDEX idx_artifacts_server_created ON artifacts(server_id, created_at DESC);
CREATE INDEX idx_artifacts_channel_created ON artifacts(channel_id, created_at DESC);

-- F051: Full-text search indexes (migration 0037)
CREATE INDEX idx_artifacts_title_fts ON artifacts USING gin(to_tsvector('english', title));
CREATE INDEX idx_artifacts_summary_fts ON artifacts USING gin(to_tsvector('english', COALESCE(summary, '')));
```

### artifact_versions (F063, migration 0047)

Rolling version history per artifact. Each row is a full content snapshot — no diffs, no chains — so `GET /artifacts/:id/versions/:versionId` is a single indexed row fetch with no reconstruction. Retention is enforced at save time from the server's `settings.artifactRetentionCap` (default 50, range 5–500); the oldest version is pruned by the `saveArtifactWithVersion` service when the cap is exceeded. `save_nonce` provides idempotent retry semantics via a partial unique index — clients sending a retry after a network timeout bypass the save-rate-limit and replay the cached response (F063 / I-004, reuses the F062 message-nonce pattern).

```sql
CREATE TABLE artifact_versions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id     UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  version_number  INTEGER NOT NULL,              -- 1-based, sequential per artifact
  content         TEXT NOT NULL,
  title           VARCHAR(255) NOT NULL,          -- snapshot of artifact.title at save time
  summary         VARCHAR(500),                   -- snapshot of artifact.summary at save time
  editor_id       UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  save_nonce      UUID,                           -- optional client-supplied retry dedup
  created_at      TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Hot path: version list for an artifact, newest first.
CREATE INDEX idx_artifact_versions_artifact_created
  ON artifact_versions(artifact_id, created_at DESC);

-- Catch concurrent-insert races at the DB layer.
CREATE UNIQUE INDEX artifact_versions_unique_number
  ON artifact_versions(artifact_id, version_number);

-- Partial unique for saveNonce idempotency — only enforced when nonce is present.
CREATE UNIQUE INDEX artifact_versions_unique_save_nonce
  ON artifact_versions(artifact_id, save_nonce)
  WHERE save_nonce IS NOT NULL;
```

**Permission model**: `EDIT_ARTIFACTS` (permission bit 28) grants save access with channel-scoped dispatch (security H-001). The artifact's author always retains an implicit edit fallback regardless of the bit. Lock state is held ephemerally in Redis at `artifact:{id}:lock` with a 60-second TTL — see [gateway component doc](../components/gateway.md) for the F063 WebSocket + route surface.

**Write atomicity** (F063 hardening, 2026-04-15): `artifacts` UPDATE, `artifact_versions` INSERT, and the retention prune DELETE all run inside a single `db.transaction()` in `saveArtifactWithVersion`. A failure at any step rolls back all three, so an artifact can never end up with updated content and a missing version row (or vice versa). `createArtifact` likewise wraps the artifact INSERT and its v1 seed in one transaction. When clients supply an optional `baseVersion` (the `updatedAt` from their last read), the UPDATE carries a `WHERE updated_at = baseVersion` guard — a zero-row result rolls the transaction back with `VERSION_CONFLICT` (409), giving optimistic concurrency on top of the soft lock.

## Agent Governance Tables (F060)

### agent_bindings

Maps agents to conversation targets (channels, threads, or DMs) within a server. Used by OpenClaw for routing conversations to bound agent sessions. Each binding carries a priority and an enabled flag, with optional mention override behavior.

`target_id` has no foreign key — it references `channels.id`, `messages.id` (for threads), or `dm_conversations.id` depending on `target_type`. The application layer validates referential integrity.

```sql
CREATE TABLE agent_bindings (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id                UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  agent_id                 UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  target_type              VARCHAR(10) NOT NULL CHECK (target_type IN ('channel', 'thread', 'dm')),
  target_id                UUID NOT NULL,
  priority                 INTEGER NOT NULL DEFAULT 0,
  enabled                  BOOLEAN NOT NULL DEFAULT true,
  require_mention_override BOOLEAN,         -- null = inherit server default
  created_by_id            UUID NOT NULL REFERENCES actors(id),
  created_at               TIMESTAMP NOT NULL DEFAULT now(),
  updated_at               TIMESTAMP NOT NULL DEFAULT now()
);

-- One binding per agent per target within a server
CREATE UNIQUE INDEX idx_agent_bindings_unique ON agent_bindings(server_id, agent_id, target_id);
CREATE INDEX idx_agent_bindings_server ON agent_bindings(server_id);
CREATE INDEX idx_agent_bindings_target ON agent_bindings(target_type, target_id);
CREATE INDEX idx_agent_bindings_agent ON agent_bindings(agent_id);
```

**Permission model**: Creating, updating, and deleting bindings requires `ASSIGN_AGENTS` permission (bit 26). Listing bindings requires server membership only.
