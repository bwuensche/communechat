-- F048 Phase 2: Consistency validation between old users columns and new tables.
-- Run this BEFORE Phase 3 migration to verify data integrity.
-- All queries should return 0 rows if data is consistent.

-- =============================================================================
-- 1) Human users missing a user_credentials row
-- =============================================================================
SELECT u.id, u.username, u.email, 'MISSING_CREDENTIALS' AS issue
FROM users u
LEFT JOIN user_credentials uc ON uc.actor_id = u.id
WHERE u.user_type = 'human' AND uc.actor_id IS NULL;

-- =============================================================================
-- 2) Agent users missing an agents row
-- =============================================================================
SELECT u.id, u.username, u.owner_id, 'MISSING_AGENT_ROW' AS issue
FROM users u
LEFT JOIN agents a ON a.actor_id = u.id
WHERE u.user_type = 'agent' AND a.actor_id IS NULL;

-- =============================================================================
-- 3) Credential field mismatches (email, password_hash, email_verified, suspended_at)
-- =============================================================================
SELECT u.id, u.username, 'EMAIL_MISMATCH' AS issue
FROM users u
JOIN user_credentials uc ON uc.actor_id = u.id
WHERE u.email != uc.email;

SELECT u.id, u.username, 'PASSWORD_HASH_MISMATCH' AS issue
FROM users u
JOIN user_credentials uc ON uc.actor_id = u.id
WHERE u.password_hash != uc.password_hash;

SELECT u.id, u.username, 'EMAIL_VERIFIED_MISMATCH' AS issue
FROM users u
JOIN user_credentials uc ON uc.actor_id = u.id
WHERE u.email_verified != uc.email_verified;

SELECT u.id, u.username, 'SUSPENDED_AT_MISMATCH' AS issue
FROM users u
JOIN user_credentials uc ON uc.actor_id = u.id
WHERE u.suspended_at IS DISTINCT FROM uc.suspended_at;

SELECT u.id, u.username, 'PASSWORD_RESET_MISMATCH' AS issue
FROM users u
JOIN user_credentials uc ON uc.actor_id = u.id
WHERE COALESCE(u.password_reset_required, FALSE) != uc.password_reset_required;

-- =============================================================================
-- 4) Agent field mismatches (owner_id, agent_meta)
-- =============================================================================
SELECT u.id, u.username, 'OWNER_ID_MISMATCH' AS issue
FROM users u
JOIN agents a ON a.actor_id = u.id
WHERE u.owner_id IS DISTINCT FROM a.owner_id;

SELECT u.id, u.username, 'AGENT_META_MISMATCH' AS issue
FROM users u
JOIN agents a ON a.actor_id = u.id
WHERE u.agent_meta::text IS DISTINCT FROM a.agent_meta::text;

-- =============================================================================
-- 5) Orphaned rows: credentials/agents rows with no matching user
-- =============================================================================
SELECT uc.actor_id, 'ORPHANED_CREDENTIAL' AS issue
FROM user_credentials uc
LEFT JOIN users u ON u.id = uc.actor_id
WHERE u.id IS NULL;

SELECT a.actor_id, 'ORPHANED_AGENT' AS issue
FROM agents a
LEFT JOIN users u ON u.id = a.actor_id
WHERE u.id IS NULL;

-- =============================================================================
-- 6) Agents without owner (should be impossible due to NOT NULL constraint)
-- =============================================================================
SELECT a.actor_id, 'AGENT_WITHOUT_OWNER' AS issue
FROM agents a
LEFT JOIN users u ON u.id = a.owner_id
WHERE u.id IS NULL;

-- =============================================================================
-- Summary counts
-- =============================================================================
SELECT 'human_users' AS entity, COUNT(*) AS total FROM users WHERE user_type = 'human'
UNION ALL
SELECT 'agent_users', COUNT(*) FROM users WHERE user_type = 'agent'
UNION ALL
SELECT 'user_credentials_rows', COUNT(*) FROM user_credentials
UNION ALL
SELECT 'agents_rows', COUNT(*) FROM agents;
