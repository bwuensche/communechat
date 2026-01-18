-- Migration: One reaction per user per message (F012)
-- Created: 2026-01-18
--
-- Changes from "one reaction per emoji per user per message" to "one total reaction per user per message".
-- When a user reacts with a different emoji, it replaces their existing reaction.

-- Step 1: Clean up existing data - keep only the most recent reaction per user per message
-- Delete older duplicate reactions for message_reactions
--> statement-breakpoint
DELETE FROM message_reactions r1
WHERE EXISTS (
  SELECT 1 FROM message_reactions r2
  WHERE r2.message_id = r1.message_id
    AND r2.user_id = r1.user_id
    AND r2.created_at > r1.created_at
);

-- Step 2: Drop old unique constraint and create new one for message_reactions
--> statement-breakpoint
DROP INDEX IF EXISTS "unique_user_message_emoji";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_user_message" ON "message_reactions" ("message_id", "user_id");

-- Step 3: Clean up existing data for dm_message_reactions
--> statement-breakpoint
DELETE FROM dm_message_reactions r1
WHERE EXISTS (
  SELECT 1 FROM dm_message_reactions r2
  WHERE r2.message_id = r1.message_id
    AND r2.user_id = r1.user_id
    AND r2.created_at > r1.created_at
);

-- Step 4: Drop old unique constraint and create new one for dm_message_reactions
--> statement-breakpoint
DROP INDEX IF EXISTS "unique_dm_user_message_emoji";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_dm_user_message" ON "dm_message_reactions" ("message_id", "user_id");
