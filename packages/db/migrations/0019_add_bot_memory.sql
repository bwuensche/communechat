-- Migration: Add bot memory table (F038)
--
-- Dedicated key-value storage for bot/agent persistent memory.
-- Bots authenticate via JWT as their user account; we resolve userId -> botId
-- and then do direct CRUD on this table. No Plugin Service dependency.

CREATE TABLE IF NOT EXISTS "bot_memory" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "bot_id" uuid NOT NULL,
  "key" varchar(255) NOT NULL,
  "value" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now(),
  CONSTRAINT "unique_bot_memory_key" UNIQUE ("bot_id", "key")
);

-- Foreign key to bots table with cascade delete
DO $$ BEGIN
  ALTER TABLE "bot_memory" ADD CONSTRAINT "bot_memory_bot_id_fk"
    FOREIGN KEY ("bot_id") REFERENCES "bots"("id") ON DELETE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Index for efficient prefix-based key listing (LIKE 'prefix%')
CREATE INDEX IF NOT EXISTS "idx_bot_memory_prefix"
  ON "bot_memory" ("bot_id", "key" varchar_pattern_ops);

-- Index for looking up all entries for a bot
CREATE INDEX IF NOT EXISTS "idx_bot_memory_bot_id"
  ON "bot_memory" ("bot_id");
