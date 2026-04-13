# Messaging Tables

Tables for messages, threads, reactions, file attachments, and read state.

## messages (F004)

```sql
CREATE TABLE messages (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id    UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id     UUID NOT NULL REFERENCES users(id),
  content       TEXT NOT NULL,
  thread_id     UUID,                              -- F011: Thread reply parent
  link_previews JSONB,                             -- F015: OpenGraph preview metadata
  components    JSONB,                             -- F044: GenUI interactive UI blocks (buttons, selects, tables, modals)
  mentions_user_ids JSONB NOT NULL DEFAULT '[]',   -- F036: Array of mentioned user IDs
  mentions_everyone BOOLEAN NOT NULL DEFAULT FALSE, -- F036: Whether @everyone was used
  pinned_at     TIMESTAMP,                         -- F016: null = not pinned
  pinned_by     UUID REFERENCES users(id) ON DELETE SET NULL,  -- F016: who pinned
  edited_at     TIMESTAMP,
  deleted_at    TIMESTAMP,                         -- Soft delete
  created_at    TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_messages_channel ON messages(channel_id);
CREATE INDEX idx_messages_channel_created ON messages(channel_id, created_at DESC);
CREATE INDEX idx_messages_author ON messages(author_id);
CREATE INDEX idx_messages_thread ON messages(thread_id);                              -- F011
CREATE INDEX idx_messages_channel_pinned ON messages(channel_id, pinned_at) WHERE pinned_at IS NOT NULL;  -- F016
CREATE INDEX idx_messages_mentions ON messages USING gin(mentions_user_ids);          -- F036
CREATE INDEX idx_messages_mentions_everyone ON messages(channel_id, mentions_everyone) WHERE mentions_everyone = true;  -- F036

-- Agent thread queries (F043)
CREATE INDEX idx_messages_author_thread ON messages(author_id, thread_id) WHERE thread_id IS NOT NULL;

-- Full-text search
CREATE INDEX idx_messages_content_search ON messages USING gin(to_tsvector('english', content));
```

## files (F009)

File attachments for channel messages and DM messages.

```sql
CREATE TABLE files (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id         UUID NOT NULL REFERENCES users(id),
  channel_id          UUID REFERENCES channels(id) ON DELETE SET NULL,
  message_id          UUID REFERENCES messages(id) ON DELETE SET NULL,
  dm_conversation_id  UUID REFERENCES dm_conversations(id) ON DELETE SET NULL,  -- F013
  dm_message_id       UUID REFERENCES dm_messages(id) ON DELETE SET NULL,       -- F013
  filename            VARCHAR(255) NOT NULL,
  size                BIGINT NOT NULL,
  content_type        VARCHAR(100) NOT NULL,
  s3_key              VARCHAR(255) NOT NULL,
  width               INTEGER,          -- Image/video width in pixels
  height              INTEGER,          -- Image/video height in pixels
  thumbnail_key       VARCHAR(255),     -- S3 key for generated thumbnail
  created_at          TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_files_message ON files(message_id);
CREATE INDEX idx_files_channel ON files(channel_id);
CREATE INDEX idx_files_uploader ON files(uploader_id);
CREATE INDEX idx_files_dm_conversation ON files(dm_conversation_id);  -- F013
CREATE INDEX idx_files_dm_message ON files(dm_message_id);            -- F013
```

## threads (F011, F043)

```sql
CREATE TABLE threads (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id           UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  parent_message_id    UUID NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  name                 VARCHAR(100),
  creator_id           UUID NOT NULL REFERENCES users(id),
  reply_count          INTEGER NOT NULL DEFAULT 0,
  last_reply_at        TIMESTAMP,
  last_reply_author_id UUID REFERENCES users(id),
  archived_at          TIMESTAMP,
  created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_threads_channel ON threads(channel_id);
CREATE UNIQUE INDEX idx_threads_parent_message ON threads(parent_message_id);
CREATE INDEX idx_threads_last_reply ON threads(last_reply_at);
CREATE INDEX idx_threads_creator ON threads(creator_id);                         -- F043
CREATE INDEX idx_threads_channel_activity ON threads(channel_id, last_reply_at DESC, id DESC);  -- F043
CREATE INDEX idx_threads_updated ON threads(updated_at DESC);                    -- F043
```

## message_reactions (F012)

```sql
CREATE TABLE message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      VARCHAR(32) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL,
  UNIQUE (message_id, user_id)  -- One reaction per user per message
);

CREATE INDEX idx_reactions_message ON message_reactions(message_id);
CREATE INDEX idx_reactions_message_emoji ON message_reactions(message_id, emoji);
```

## channel_read_state (F035)

Tracks per-user read position in channels for the unread messages separator.

```sql
CREATE TABLE channel_read_state (
  channel_id           UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at         TIMESTAMP NOT NULL DEFAULT NOW(),
  last_read_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX idx_channel_read_state_user ON channel_read_state(user_id);
CREATE INDEX idx_channel_read_state_channel ON channel_read_state(channel_id);
```

### Full-Text Search Index (F038)

GIN index on `messages.content` for performant full-text search. Without this, `to_tsvector`/`plainto_tsquery` queries do sequential scans.

```sql
CREATE INDEX idx_messages_content_fts
  ON messages USING gin(to_tsvector('english', content));
```

## embeddings (F041)

Vector embeddings for semantic search. Stores pgvector embeddings for messages and artifacts.

```sql
CREATE TABLE embeddings (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type   VARCHAR(20) NOT NULL,   -- 'message' | 'artifact'
  source_id     UUID NOT NULL,
  chunk_index   SMALLINT NOT NULL DEFAULT 0,
  content_hash  VARCHAR(64) NOT NULL,   -- SHA-256 of input text (dedup)
  embedding     vector(768) NOT NULL,   -- pgvector column (nomic-embed-text)
  model         VARCHAR(50) NOT NULL DEFAULT 'nomic-embed-text',
  created_at    TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE(source_type, source_id, chunk_index)
);

-- HNSW index for fast cosine similarity search
CREATE INDEX idx_embeddings_hnsw ON embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Lookup index for source references
CREATE INDEX idx_embeddings_source ON embeddings(source_type, source_id);
```

### Vector Search Index (F041)

HNSW (Hierarchical Navigable Small World) index parameters:

- `m = 16` — max connections per node (higher = better recall, more memory)
- `ef_construction = 64` — build-time search width (higher = better index, slower build)
- `vector_cosine_ops` — cosine distance operator class

Estimated disk usage: ~6GB per 1M messages (768-dim float32 vectors).

## message_artifact_refs (F058)

Junction table linking messages to artifact references with positional ordering.

```sql
CREATE TABLE message_artifact_refs (
  message_id  UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  artifact_id UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  position    SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (message_id, artifact_id)
);

CREATE INDEX idx_message_artifact_refs_artifact
  ON message_artifact_refs(artifact_id);
```

### Cascade Behavior

- **Message deleted**: All artifact refs for that message are removed (CASCADE)
- **Artifact deleted**: All refs pointing to that artifact are removed (CASCADE) — messages silently lose the reference with no placeholder

### Batch Loading

`getArtifactRefsForMessages(messageIds)` uses a single JOIN query alongside `getAttachmentsForMessages` and `getReactionsForMessages` in the message fetch paths. Returns `Map<messageId, ArtifactRef[]>` with summaries truncated to 100 chars.

## message_nonces (F062)

Polymorphic dedup table that backs idempotency for message POSTs across channels, DMs, and thread replies. A retried POST carrying the same `(scope_type, scope_id, author_id, nonce)` triple returns the originally stored `message_id` instead of inserting a duplicate.

```sql
CREATE TABLE message_nonces (
  id bigserial PRIMARY KEY,
  scope_type varchar(16) NOT NULL
    CHECK (scope_type IN ('channel', 'dm', 'thread')),
  scope_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  nonce varchar(64) NOT NULL,
  message_id uuid NOT NULL,  -- polymorphic: messages.id or dm_messages.id
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX message_nonces_unique
  ON message_nonces (scope_type, scope_id, author_id, nonce);

CREATE INDEX message_nonces_created_at_idx
  ON message_nonces (created_at);
```

### Scope types

| scope_type | scope_id maps to              | Covers                                                  |
| ---------- | ----------------------------- | ------------------------------------------------------- |
| `channel`  | `messages.channel_id`         | Channel POSTs + webhooks (via `createMessage`)          |
| `dm`       | `dm_messages.conversation_id` | DM POSTs                                                |
| `thread`   | `messages.thread_id`          | Thread reply POSTs (distinct from parent channel scope) |

Thread scope is intentionally distinct from the channel containing the thread so a client that reuses the same nonce for a channel message AND a thread reply in that channel does NOT collide.

### Polymorphic message_id

`message_id` is NOT a foreign key — it points into either `messages.id` (for `scope_type` in `channel`/`thread`) or `dm_messages.id` (for `scope_type = dm`). The cleanup job handles orphan sweep via three `NOT EXISTS` passes (one per scope) since no single FK can express the polymorphic relationship.

### Dedup contract

Written by `apps/gateway/src/platform/nonceDedup.ts` — `lookupMessageNonce` (cheap pre-check) and `insertMessageNonce` / `assertNonceInsert` (the transactional variant that throws `NonceRaceError` on unique-constraint violation so a `db.transaction(...)` wrapping both the message insert and the nonce insert rolls back atomically).

Consumed by:

- `modules/messages/service.ts:createMessage` (scope `channel`)
- `modules/dms/service.ts:sendDMMessage` (scope `dm`)
- `modules/threads/service.ts:replyToThread` (scope `thread`)

Each service uses a **dual-path**: a plain insert when no nonce is supplied (common case, no transaction overhead), and a transactional insert when a nonce is present. Content mismatches on retry return the stored row and log a warn with SHA-256 hashes of both payloads — raw content is never logged.

### TTL cleanup

`apps/gateway/src/jobs/cleanup-old-message-nonces.ts` runs daily, sweeps rows older than `DEFAULT_NONCE_RETENTION_DAYS = 7`, and then runs a secondary orphan sweep (nonces whose `message_id` no longer exists in `messages`/`dm_messages`). Soft-deleted messages preserve their nonce rows so retries still dedupe correctly.
