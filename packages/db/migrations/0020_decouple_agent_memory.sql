-- Migration 0020: Decouple agent memory from bots table
-- Changes bot_memory to agent_memory, keying on user_id instead of bot_id.
-- This allows any user with isBot=true to use memory, not just webhook bots in the bots table.

-- Step 1: Add user_id column
ALTER TABLE "bot_memory" ADD COLUMN "user_id" uuid;

-- Step 2: Backfill user_id from bots table
UPDATE "bot_memory" bm SET "user_id" = b."user_id" FROM "bots" b WHERE bm."bot_id" = b."id";

-- Step 3: Remove orphaned rows (bot_memory entries whose bot no longer exists)
DELETE FROM "bot_memory" WHERE "user_id" IS NULL;

-- Step 4: Make user_id NOT NULL
ALTER TABLE "bot_memory" ALTER COLUMN "user_id" SET NOT NULL;

-- Step 5: Drop old constraints and indexes
ALTER TABLE "bot_memory" DROP CONSTRAINT IF EXISTS "bot_memory_bot_id_fk";
ALTER TABLE "bot_memory" DROP CONSTRAINT IF EXISTS "unique_bot_memory_key";
DROP INDEX IF EXISTS "idx_bot_memory_prefix";
DROP INDEX IF EXISTS "idx_bot_memory_bot_id";

-- Step 6: Drop the bot_id column
ALTER TABLE "bot_memory" DROP COLUMN "bot_id";

-- Step 7: Rename table
ALTER TABLE "bot_memory" RENAME TO "agent_memory";

-- Step 8: Add new FK and indexes
ALTER TABLE "agent_memory" ADD CONSTRAINT "agent_memory_user_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;

CREATE UNIQUE INDEX "unique_agent_memory_key" ON "agent_memory" ("user_id", "key");
CREATE INDEX "idx_agent_memory_user_id" ON "agent_memory" ("user_id");
CREATE INDEX "idx_agent_memory_prefix" ON "agent_memory" ("user_id", "key" varchar_pattern_ops);
