-- Migration: Add Threads support (F011)
-- Created: 2026-01-18
--
-- Adds threads table for threaded conversations and thread_id column to messages table.
-- Users can create a thread from any message, with replies stored as messages with thread_id set.

-- =============================================================================
-- Create threads table
-- =============================================================================
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"parent_message_id" uuid NOT NULL,
	"name" varchar(100),
	"creator_id" uuid NOT NULL,
	"reply_count" integer DEFAULT 0 NOT NULL,
	"last_reply_at" timestamp,
	"last_reply_author_id" uuid,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

-- =============================================================================
-- Add thread_id column to messages table
-- =============================================================================
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "thread_id" uuid;

-- =============================================================================
-- Add foreign key constraints for threads table
-- =============================================================================
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "threads" ADD CONSTRAINT "threads_channel_id_channels_id_fk"
   FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "threads" ADD CONSTRAINT "threads_parent_message_id_messages_id_fk"
   FOREIGN KEY ("parent_message_id") REFERENCES "public"."messages"("id") ON DELETE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "threads" ADD CONSTRAINT "threads_creator_id_users_id_fk"
   FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id");
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "threads" ADD CONSTRAINT "threads_last_reply_author_id_users_id_fk"
   FOREIGN KEY ("last_reply_author_id") REFERENCES "public"."users"("id");
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

-- =============================================================================
-- Add foreign key constraint for messages.thread_id
-- =============================================================================
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "messages" ADD CONSTRAINT "messages_thread_id_threads_id_fk"
   FOREIGN KEY ("thread_id") REFERENCES "public"."threads"("id") ON DELETE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

-- =============================================================================
-- Create indexes for threads table
-- =============================================================================
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_threads_channel" ON "threads" ("channel_id");

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_threads_parent_message" ON "threads" ("parent_message_id");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_threads_last_reply" ON "threads" ("last_reply_at");

-- =============================================================================
-- Create indexes for messages.thread_id
-- =============================================================================
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_messages_thread" ON "messages" ("thread_id");

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_messages_thread_created" ON "messages" ("thread_id", "created_at");
