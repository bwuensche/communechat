# Direct Message Tables (F013)

Tables supporting 1:1 and group DM conversations.

## dm_conversations

```sql
CREATE TABLE dm_conversations (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_group             BOOLEAN NOT NULL DEFAULT false,
  name                 VARCHAR(100),           -- Only for group DMs
  icon_url             TEXT,                   -- Only for group DMs
  creator_id           UUID NOT NULL REFERENCES users(id),
  last_message_at      TIMESTAMP,
  last_message_preview VARCHAR(100),
  created_at           TIMESTAMP DEFAULT NOW(),
  updated_at           TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_dm_conversations_last_message ON dm_conversations(last_message_at DESC);
```

## dm_participants

```sql
CREATE TABLE dm_participants (
  conversation_id UUID NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at       TIMESTAMP DEFAULT NOW(),
  last_read_at    TIMESTAMP,      -- For unread indicators
  muted_until     TIMESTAMP,      -- Optional mute
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX idx_dm_participants_user ON dm_participants(user_id);
```

## dm_messages

```sql
CREATE TABLE dm_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
  author_id       UUID NOT NULL REFERENCES users(id),
  content         TEXT NOT NULL,
  edited_at       TIMESTAMP,
  deleted_at      TIMESTAMP,      -- Soft delete
  link_previews   JSONB,          -- F015: OpenGraph preview metadata
  created_at      TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_dm_messages_conversation ON dm_messages(conversation_id);
CREATE INDEX idx_dm_messages_conversation_created ON dm_messages(conversation_id, created_at DESC);
```

## dm_message_reactions

```sql
CREATE TABLE dm_message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES dm_messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      VARCHAR(32) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(message_id, user_id)  -- One reaction per user per message
);

CREATE INDEX idx_dm_reactions_message ON dm_message_reactions(message_id);
CREATE INDEX idx_dm_reactions_message_emoji ON dm_message_reactions(message_id, emoji);
```
