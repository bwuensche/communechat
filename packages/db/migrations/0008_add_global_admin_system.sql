-- F020: Global Admin System
-- Adds tables and columns to support platform-wide administration
-- Includes: global admins, user suspensions, activity logging, login history

-- 1. Create global_admins table
CREATE TABLE IF NOT EXISTS global_admins (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMP,
  reason TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Index for finding active admins
CREATE INDEX IF NOT EXISTS idx_global_admins_revoked ON global_admins(revoked_at) WHERE revoked_at IS NULL;

-- 2. Create user_suspensions table
CREATE TABLE IF NOT EXISTS user_suspensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  suspended_by UUID NOT NULL REFERENCES global_admins(user_id),
  reason TEXT NOT NULL,
  expires_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  lifted_at TIMESTAMP,
  lifted_by UUID REFERENCES global_admins(user_id)
);

-- Indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_user_suspensions_user ON user_suspensions(user_id, lifted_at) WHERE lifted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_user_suspensions_created ON user_suspensions(created_at DESC);

-- 3. Create global_activity_logs table
CREATE TABLE IF NOT EXISTS global_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action_type VARCHAR(50) NOT NULL,
  target_type VARCHAR(30),
  target_id UUID,
  changes JSONB,
  metadata JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_global_activity_logs_actor ON global_activity_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_global_activity_logs_target ON global_activity_logs(target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_global_activity_logs_action ON global_activity_logs(action_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_global_activity_logs_created ON global_activity_logs(created_at DESC);

-- 4. Create user_login_history table
CREATE TABLE IF NOT EXISTS user_login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address INET NOT NULL,
  user_agent TEXT,
  success BOOLEAN NOT NULL,
  failure_reason TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Index for efficient querying
CREATE INDEX IF NOT EXISTS idx_user_login_history_user ON user_login_history(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_login_history_created ON user_login_history(created_at DESC);

-- 5. Alter users table to add admin/suspension tracking fields
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_until TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_manually BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_required BOOLEAN DEFAULT FALSE;

-- Index for filtering suspended users
CREATE INDEX IF NOT EXISTS idx_users_suspended ON users(suspended_at) WHERE suspended_at IS NOT NULL;

-- Add a check constraint to ensure password_reset_required is only set when emailVerified
ALTER TABLE users
ADD CONSTRAINT check_password_reset_with_verified
CHECK (password_reset_required = FALSE OR email_verified = TRUE)
DEFERRABLE INITIALLY DEFERRED;

-- Commit message: feat: add global admin system tables (F020)
