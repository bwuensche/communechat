-- F045b: API token authentication table
-- Tokens use SHA-256 hash with prefix index for O(1) lookup

CREATE TABLE api_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(64) NOT NULL,
  token_prefix VARCHAR(12) NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  scopes TEXT[] NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

-- Partial index for fast prefix lookup on active (non-revoked) tokens
CREATE INDEX idx_api_tokens_prefix ON api_tokens(token_prefix) WHERE revoked_at IS NULL;

-- Index for listing user's tokens
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);
