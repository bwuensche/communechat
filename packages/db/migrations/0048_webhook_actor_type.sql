-- Fix: Allow 'webhook' as an actor_type value.
--
-- Migration 0035 created the chk_actor_type CHECK constraint with only
-- ('human', 'agent'). Migration 0042 added the webhooks table, which
-- creates actors with actor_type = 'webhook' — but never updated the
-- constraint. This migration closes the gap.

ALTER TABLE "actors" DROP CONSTRAINT IF EXISTS "chk_actor_type";
ALTER TABLE "actors"
  ADD CONSTRAINT "chk_actor_type"
  CHECK ("actor_type" IN ('human', 'agent', 'webhook'));
