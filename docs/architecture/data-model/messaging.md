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
