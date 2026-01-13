-- Migration: Add Direct Messages tables (F013)
-- Created: 2026-01-13
--
-- Adds support for Direct Messages (DMs):
-- - dm_conversations: 1:1 and group DM conversations (2-10 participants)
-- - dm_participants: tracks who is in each conversation
-- - dm_messages: messages within DM conversations
-- - dm_message_reactions: emoji reactions on DM messages
-- - files table extension: adds dm_conversation_id and dm_message_id columns

-- =============================================================================
-- Create dm_conversations table
-- =============================================================================
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dm_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"is_group" boolean DEFAULT false NOT NULL,
	"name" varchar(100),
	"icon_url" text,
	"creator_id" uuid NOT NULL,
	"last_message_at" timestamp,
	"last_message_preview" varchar(100),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_conversations" ADD CONSTRAINT "dm_conversations_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_conversations_last_message" ON "dm_conversations" ("last_message_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_conversations_creator" ON "dm_conversations" ("creator_id");

-- =============================================================================
-- Create dm_participants table
-- =============================================================================
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dm_participants" (
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"joined_at" timestamp DEFAULT now() NOT NULL,
	"last_read_at" timestamp,
	"muted_until" timestamp,
	CONSTRAINT "dm_participants_conversation_id_user_id_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_participants" ADD CONSTRAINT "dm_participants_conversation_id_dm_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."dm_conversations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_participants" ADD CONSTRAINT "dm_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_participants_user" ON "dm_participants" ("user_id");

-- =============================================================================
-- Create dm_messages table
-- =============================================================================
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dm_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"content" text NOT NULL,
	"edited_at" timestamp,
	"deleted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_messages" ADD CONSTRAINT "dm_messages_conversation_id_dm_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."dm_conversations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_messages" ADD CONSTRAINT "dm_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_messages_conversation" ON "dm_messages" ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_messages_conversation_created" ON "dm_messages" ("conversation_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_messages_author" ON "dm_messages" ("author_id");

-- =============================================================================
-- Create dm_message_reactions table
-- =============================================================================
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dm_message_reactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"emoji" varchar(32) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_message_reactions" ADD CONSTRAINT "dm_message_reactions_message_id_dm_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."dm_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dm_message_reactions" ADD CONSTRAINT "dm_message_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_reactions_message" ON "dm_message_reactions" ("message_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dm_reactions_message_emoji" ON "dm_message_reactions" ("message_id", "emoji");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_dm_user_message_emoji" ON "dm_message_reactions" ("message_id", "user_id", "emoji");

-- =============================================================================
-- Extend files table for DM support
-- =============================================================================
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "dm_conversation_id" uuid;
--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "dm_message_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "files" ADD CONSTRAINT "files_dm_conversation_id_dm_conversations_id_fk" FOREIGN KEY ("dm_conversation_id") REFERENCES "public"."dm_conversations"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "files" ADD CONSTRAINT "files_dm_message_id_dm_messages_id_fk" FOREIGN KEY ("dm_message_id") REFERENCES "public"."dm_messages"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_files_dm_conversation" ON "files" ("dm_conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_files_dm_message" ON "files" ("dm_message_id");
