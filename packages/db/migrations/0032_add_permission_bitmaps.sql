-- F047: Scoped permission bitmap projections
-- Adds fast, precomputed permission lookups at global/server/channel scopes.
-- Legacy role tables remain source-of-truth during rollout.

-- ============================================================================
-- 1) Projection tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_global_permissions (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  permissions BIGINT NOT NULL DEFAULT 0,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_global_permissions_permissions
  ON user_global_permissions(permissions);

CREATE TABLE IF NOT EXISTS member_server_permissions (
  user_id UUID NOT NULL,
  server_id UUID NOT NULL,
  permissions BIGINT NOT NULL DEFAULT 0,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, server_id),
  FOREIGN KEY (user_id, server_id)
    REFERENCES members(user_id, server_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_member_server_permissions_server_user
  ON member_server_permissions(server_id, user_id);

CREATE TABLE IF NOT EXISTS member_channel_permissions (
  user_id UUID NOT NULL,
  server_id UUID NOT NULL,
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  permissions BIGINT NOT NULL DEFAULT 0,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, channel_id),
  FOREIGN KEY (user_id, server_id)
    REFERENCES members(user_id, server_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_member_channel_permissions_channel_user
  ON member_channel_permissions(channel_id, user_id);

CREATE INDEX IF NOT EXISTS idx_member_channel_permissions_server_user
  ON member_channel_permissions(server_id, user_id);

-- ============================================================================
-- 2) Enforce single default role per server
-- ============================================================================

-- Defensive cleanup: remove duplicate default roles (keep earliest per server)
DELETE FROM roles
WHERE is_default = TRUE
  AND id NOT IN (
    SELECT DISTINCT ON (server_id) id
    FROM roles
    WHERE is_default = TRUE
    ORDER BY server_id, created_at ASC
  );

-- Enforce exactly one default role per server
CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_one_default_per_server
  ON roles(server_id)
  WHERE is_default = TRUE;

-- ============================================================================
-- 3) Backfill global projections
-- ============================================================================
-- 14 = ADMINISTRATOR bit in current permission map.

INSERT INTO user_global_permissions (user_id, permissions, computed_at)
SELECT
  u.id,
  CASE
    WHEN ga.user_id IS NOT NULL THEN (1::BIGINT << 14)
    ELSE 0::BIGINT
  END AS permissions,
  NOW()
FROM users u
LEFT JOIN global_admins ga
  ON ga.user_id = u.id
 AND ga.revoked_at IS NULL
ON CONFLICT (user_id) DO UPDATE
SET
  permissions = EXCLUDED.permissions,
  computed_at = EXCLUDED.computed_at;

-- ============================================================================
-- 4) Backfill server projections
-- ============================================================================
-- server_permissions = everyone_role_permissions OR assigned_role_permissions OR global_permissions

WITH everyone_roles AS (
  SELECT r.server_id, r.permissions
  FROM roles r
  WHERE r.is_default = TRUE
),
assigned_role_permissions AS (
  SELECT
    mr.user_id,
    mr.server_id,
    bit_or(r.permissions) AS permissions
  FROM member_roles mr
  INNER JOIN roles r ON r.id = mr.role_id
  GROUP BY mr.user_id, mr.server_id
)
INSERT INTO member_server_permissions (user_id, server_id, permissions, computed_at)
SELECT
  m.user_id,
  m.server_id,
  (COALESCE(er.permissions, 0::BIGINT) | COALESCE(arp.permissions, 0::BIGINT) | COALESCE(ugp.permissions, 0::BIGINT)) AS permissions,
  NOW()
FROM members m
LEFT JOIN everyone_roles er
  ON er.server_id = m.server_id
LEFT JOIN assigned_role_permissions arp
  ON arp.user_id = m.user_id
 AND arp.server_id = m.server_id
LEFT JOIN user_global_permissions ugp
  ON ugp.user_id = m.user_id
ON CONFLICT (user_id, server_id) DO UPDATE
SET
  permissions = EXCLUDED.permissions,
  computed_at = EXCLUDED.computed_at;

-- ============================================================================
-- 5) Backfill sparse channel projections
-- ============================================================================
-- Only channels affected by overrides get rows.
-- channel_permissions = (server_permissions & ~deny_mask) | allow_mask

WITH member_role_scope AS (
  -- @everyone role always applies
  SELECT
    m.user_id,
    m.server_id,
    r.id AS role_id
  FROM members m
  INNER JOIN roles r
    ON r.server_id = m.server_id
   AND r.is_default = TRUE
  UNION ALL
  -- Assigned roles
  SELECT
    mr.user_id,
    mr.server_id,
    mr.role_id
  FROM member_roles mr
),
override_masks AS (
  SELECT
    mrs.user_id,
    mrs.server_id,
    cpo.channel_id,
    bit_or(cpo.allow) AS allow_mask,
    bit_or(cpo.deny) AS deny_mask
  FROM member_role_scope mrs
  INNER JOIN channel_permission_overrides cpo
    ON cpo.role_id = mrs.role_id
  INNER JOIN channels c
    ON c.id = cpo.channel_id
   AND c.server_id = mrs.server_id
  GROUP BY mrs.user_id, mrs.server_id, cpo.channel_id
)
INSERT INTO member_channel_permissions (
  user_id,
  server_id,
  channel_id,
  permissions,
  computed_at
)
SELECT
  om.user_id,
  om.server_id,
  om.channel_id,
  ((msp.permissions & ~om.deny_mask) | om.allow_mask) AS permissions,
  NOW()
FROM override_masks om
INNER JOIN member_server_permissions msp
  ON msp.user_id = om.user_id
 AND msp.server_id = om.server_id
ON CONFLICT (user_id, channel_id) DO UPDATE
SET
  permissions = EXCLUDED.permissions,
  computed_at = EXCLUDED.computed_at;
