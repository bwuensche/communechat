-- F048 Phase 1: Create user_credentials and agents tables.
-- Additive only — no columns removed, no table renames, no breaking changes.
-- Rollback: DROP TABLE agents; DROP TABLE user_credentials;

-- =============================================================================
-- 1) Create user_credentials table (auth-specific data for human users)
-- =============================================================================

CREATE TABLE "user_credentials" (
  "actor_id"                UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "email"                   VARCHAR(255) NOT NULL UNIQUE,
  "password_hash"           VARCHAR(255) NOT NULL,
  "email_verified"          BOOLEAN NOT NULL DEFAULT FALSE,
  "email_verified_manually" BOOLEAN DEFAULT FALSE,
  "verification_token"      VARCHAR(64),
  "suspended_at"            TIMESTAMP,
  "suspended_until"         TIMESTAMP,
  "password_reset_required" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at"              TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at"              TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "idx_user_credentials_email" ON "user_credentials"("email");
CREATE INDEX "idx_user_credentials_verification_token" ON "user_credentials"("verification_token")
  WHERE "verification_token" IS NOT NULL;
CREATE INDEX "idx_user_credentials_suspended" ON "user_credentials"("suspended_at")
  WHERE "suspended_at" IS NOT NULL;

-- =============================================================================
-- 2) Create agents table (agent-specific data)
-- =============================================================================

CREATE TABLE "agents" (
  "actor_id"    UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "owner_id"    UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "agent_meta"  JSONB,
  "created_at"  TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at"  TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "idx_agents_owner" ON "agents"("owner_id");

-- =============================================================================
-- 3) Populate user_credentials from existing human users
-- =============================================================================

INSERT INTO "user_credentials" (
  "actor_id", "email", "password_hash",
  "email_verified", "email_verified_manually", "verification_token",
  "suspended_at", "suspended_until", "password_reset_required",
  "created_at", "updated_at"
)
SELECT
  "id", "email", "password_hash",
  "email_verified", "email_verified_manually", "verification_token",
  "suspended_at", "suspended_until", COALESCE("password_reset_required", FALSE),
  "created_at", "updated_at"
FROM "users"
WHERE "user_type" = 'human';

-- =============================================================================
-- 4) Populate agents from existing agent users
-- =============================================================================

INSERT INTO "agents" ("actor_id", "owner_id", "agent_meta", "created_at", "updated_at")
SELECT "id", "owner_id", "agent_meta", "created_at", "updated_at"
FROM "users"
WHERE "user_type" = 'agent' AND "owner_id" IS NOT NULL;
