-- Remove Bomberman, Settlers, and Plugin system (games not working, removing dead code)
-- Drops all game and plugin tables, their indexes, and seed data.
-- Tables dropped in FK-safe order (children before parents).

-- ============================================================================
-- 1. Drop game tables (F029: Bomberman)
-- ============================================================================

-- Drop child tables first (they reference parent tables)
DROP TABLE IF EXISTS "bomberman_session_players" CASCADE;
DROP TABLE IF EXISTS "bomberman_player_stats" CASCADE;
DROP TABLE IF EXISTS "bomberman_sessions" CASCADE;
DROP TABLE IF EXISTS "bomberman_maps" CASCADE;

-- ============================================================================
-- 2. Drop plugin tables (F021: Plugin System)
-- ============================================================================

-- Drop child tables first
DROP TABLE IF EXISTS "plugin_commands" CASCADE;
DROP TABLE IF EXISTS "plugin_storage" CASCADE;
DROP TABLE IF EXISTS "installed_plugins" CASCADE;
DROP TABLE IF EXISTS "plugins" CASCADE;
