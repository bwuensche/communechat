-- Migration: Add Pinned Messages support (F016)
-- Created: 2026-01-14
--
-- Adds columns to track pinned messages in channels.
-- Users with MANAGE_MESSAGES permission can pin up to 50 messages per channel.
-- Pinned messages are shown in a dedicated panel and with a visual badge in chat.

-- =============================================================================
-- Add pinnedAt and pinnedBy columns to messages table
-- =============================================================================
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "pinned_at" timestamp;
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "pinned_by" uuid;

-- =============================================================================
-- Add foreign key constraint for pinned_by
-- =============================================================================
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "messages" ADD CONSTRAINT "messages_pinned_by_users_id_fk"
   FOREIGN KEY ("pinned_by") REFERENCES "public"."users"("id") ON DELETE set null;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

-- =============================================================================
-- Create composite index for fetching pinned messages per channel
-- Used for: GET /pins/channel/:channelId queries
-- =============================================================================
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_messages_channel_pinned" ON "messages" ("channel_id", "pinned_at") WHERE "pinned_at" IS NOT NULL;

-- =============================================================================
-- Create index for counting pins per channel (for 50-message limit enforcement)
-- Used for: Checking if channel has reached 50 pin limit
-- =============================================================================
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_messages_pinned_count" ON "messages" ("channel_id") WHERE "pinned_at" IS NOT NULL AND "deleted_at" IS NULL;
