-- F045a: Add user_type enum, owner_id, and agent_meta to users table
-- Replaces boolean is_bot with a proper type discriminator

-- Step 1: Add new columns
ALTER TABLE users ADD COLUMN user_type VARCHAR(10) NOT NULL DEFAULT 'human';
ALTER TABLE users ADD COLUMN owner_id UUID REFERENCES users(id);
ALTER TABLE users ADD COLUMN agent_meta JSONB;

-- Step 2: Backfill user_type from is_bot
UPDATE users SET user_type = 'bot' WHERE is_bot = true;

-- Step 3: Backfill owner_id from bots table
UPDATE users u SET owner_id = b.owner_id FROM bots b WHERE b.user_id = u.id AND u.is_bot = true;

-- Step 4: Add constraints
ALTER TABLE users ADD CONSTRAINT chk_user_type CHECK (user_type IN ('human', 'bot', 'agent'));

-- Note: We cannot add chk_nonhuman_owner yet because existing bot users without
-- a bots table entry would violate it. The constraint is enforced at the application layer.
-- In the future, once all non-human users have owner_id set, we can add:
-- ALTER TABLE users ADD CONSTRAINT chk_nonhuman_owner CHECK (user_type = 'human' OR owner_id IS NOT NULL);

-- Step 5: Add indexes
CREATE INDEX idx_users_user_type ON users(user_type);
CREATE INDEX idx_users_owner_id ON users(owner_id) WHERE owner_id IS NOT NULL;
