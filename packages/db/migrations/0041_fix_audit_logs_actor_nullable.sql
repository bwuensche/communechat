-- Migration: Fix audit_logs actor_id nullability (F056)
-- The original migration (0006) defined actor_id as NOT NULL with ON DELETE SET NULL,
-- which is contradictory. When a user is deleted, PostgreSQL tries to SET NULL but
-- the NOT NULL constraint prevents it, causing a constraint violation error.
-- This fix allows actor_id to be NULL so deleted users' audit history is preserved.

ALTER TABLE "audit_logs" ALTER COLUMN "actor_id" DROP NOT NULL;
