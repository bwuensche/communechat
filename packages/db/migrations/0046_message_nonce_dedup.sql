-- Migration: 0046_message_nonce_dedup (F062)
--
-- Creates the message_nonces dedup table that backs idempotency for message POSTs.
-- Retried POSTs that carry the same (scope_type, scope_id, author_id, nonce) triple
-- return the originally stored message row instead of inserting a duplicate.
--
-- Scope types:
--   'channel' -> scope_id = channel_id,      dedupes channel message inserts (incl. webhooks via createMessage)
--   'dm'      -> scope_id = conversation_id, dedupes DM message inserts
--   'thread'  -> scope_id = thread_id,       dedupes thread reply inserts
--
-- message_id is NOT a foreign key — it points polymorphically into either
-- `messages.id` or `dm_messages.id` depending on scope_type. The cleanup job
-- (apps/gateway/src/jobs/cleanup-old-message-nonces.ts) is responsible for
-- dropping orphaned rows whose referenced message has been hard-deleted.
--
-- See docs/features/f062-message-nonce-idempotency.md for the full contract.
-- See docs/plans/F062-message-nonce-idempotency.md for implementation notes.

CREATE TABLE message_nonces (
  id bigserial PRIMARY KEY,
  scope_type varchar(16) NOT NULL CHECK (scope_type IN ('channel', 'dm', 'thread')),
  scope_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  nonce varchar(64) NOT NULL,
  message_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

-- Dedup lookup: the hot path for retried POSTs.
CREATE UNIQUE INDEX message_nonces_unique
  ON message_nonces (scope_type, scope_id, author_id, nonce);

-- TTL cleanup scans — the cleanup job sweeps by created_at.
CREATE INDEX message_nonces_created_at_idx
  ON message_nonces (created_at);
