-- Remove legacy bot framework artifacts after migration to native agents.
-- Keeps agent features intact while dropping unused bot tables and enum values.

-- 1) Remove invocation log table (depends on bots).
DROP TABLE IF EXISTS "bot_invocations";

-- 2) Remove legacy bots table.
DROP TABLE IF EXISTS "bots";

-- 3) Normalize any legacy bot users to agents.
UPDATE "users" SET "user_type" = 'agent' WHERE "user_type" = 'bot';

-- 4) Tighten user_type constraint to supported values only.
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "chk_user_type";
ALTER TABLE "users"
  ADD CONSTRAINT "chk_user_type"
  CHECK ("user_type" IN ('human', 'agent'));
