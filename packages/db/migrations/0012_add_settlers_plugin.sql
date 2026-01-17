-- =============================================================================
-- F033: Settlers of Mars Plugin Registration
-- =============================================================================
-- Following the same pattern as Bomberman in migration 0010

-- Insert Settlers as a default plugin
INSERT INTO "plugins" (
  "id",
  "name",
  "description",
  "version",
  "author",
  "icon_url",
  "permissions",
  "entry_point",
  "category"
) VALUES (
  '00000000-0000-0000-0000-000000000002',
  'Settlers of Mars',
  'Turn-based multiplayer strategy game inspired by Settlers of Catan, themed for Mars colonization. Build outposts, collect resources, trade with players, and terraform Mars to victory!',
  '1.0.0',
  'Commune Team',
  '/images/plugins/settlers-icon.png',
  '["readMessages", "sendMessages", "useStorage"]',
  '/plugins/settlers/bundle.js',
  'fun'
) ON CONFLICT ("id") DO NOTHING;

-- Auto-install Settlers on all existing servers (using server owner as installer)
INSERT INTO "installed_plugins" ("plugin_id", "server_id", "enabled", "config", "installed_by")
SELECT
  '00000000-0000-0000-0000-000000000002'::uuid,
  s.id,
  true,
  '{}',
  s.owner_id
FROM "servers" s
WHERE NOT EXISTS (
  SELECT 1 FROM "installed_plugins" ip
  WHERE ip.plugin_id = '00000000-0000-0000-0000-000000000002'::uuid
  AND ip.server_id = s.id
);
