-- F048 Phase 4: Drop backward-compat "users" view.
-- The view was created in 0035 as a transition aid. All application code now
-- reads from actors / user_credentials / agents directly.
-- Rollback: re-create the view from 0035_actors_schema_phase3.sql step 6.

DROP VIEW IF EXISTS "users";
