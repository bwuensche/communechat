-- Migration: Add Link Previews columns (F015)
-- Created: 2026-01-14
--
-- Adds link_previews JSONB column to store OpenGraph metadata for URLs in messages.
-- Column is nullable - messages without URLs will have NULL.
-- JSONB stores array of LinkPreview objects with url, title, description, image, etc.

-- =============================================================================
-- Add link_previews column to messages table
-- =============================================================================
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "link_previews" jsonb;

-- =============================================================================
-- Add link_previews column to dm_messages table
-- =============================================================================
--> statement-breakpoint
ALTER TABLE "dm_messages" ADD COLUMN IF NOT EXISTS "link_previews" jsonb;
