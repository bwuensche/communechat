-- F036: Channel Unread Indicators & Mentions
-- Add mention tracking columns to messages table

-- Add mentions_user_ids column (JSONB array of user IDs)
ALTER TABLE "messages" ADD COLUMN "mentions_user_ids" jsonb NOT NULL DEFAULT '[]';

-- Add mentions_everyone column (boolean flag for @everyone mentions)
ALTER TABLE "messages" ADD COLUMN "mentions_everyone" boolean NOT NULL DEFAULT false;

-- Create GIN index for efficient queries on mentioned user IDs
-- This enables fast lookups like "find all messages mentioning user X"
CREATE INDEX "idx_messages_mentions" ON "messages" USING GIN ("mentions_user_ids");

-- Create index for channel + mentions_everyone for counting @everyone mentions efficiently
CREATE INDEX "idx_messages_mentions_everyone" ON "messages" ("channel_id", "mentions_everyone") WHERE "mentions_everyone" = true;
