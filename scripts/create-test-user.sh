#!/usr/bin/env bash
# Create a test user with a known password for local development.
# Usage: ./scripts/create-test-user.sh [email] [username] [display_name] [password]
#
# Defaults:
#   email:        test@test.com
#   username:     testuser
#   display_name: Test User
#   password:     TestPassword123!
#
# Also generates an API token (cmc_...) for headless API access.
# Requires: bun, psql, and a running local Postgres on port 5433.

set -euo pipefail

EMAIL="${1:-test@test.com}"
USERNAME="${2:-testuser}"
DISPLAY_NAME="${3:-Test User}"
PASSWORD="${4:-TestPassword123!}"

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5433}"
DB_USER="${DB_USER:-commune}"
DB_PASS="${DB_PASS:-commune}"
DB_NAME="${DB_NAME:-commune}"

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "=== Commune Test User Creator ==="
echo "Email:    $EMAIL"
echo "Username: $USERNAME"
echo "Display:  $DISPLAY_NAME"
echo ""

# 1. Hash the password using the same flow as the gateway
#    Client SHA-256 → Server Argon2id
echo "Hashing password..."
CLIENT_HASH=$(echo -n "$PASSWORD" | shasum -a 256 | cut -d' ' -f1)

ARGON_HASH=$(cd "$SCRIPT_DIR" && bun -e "
const argon2 = require('argon2');
const h = await argon2.hash('$CLIENT_HASH', {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
});
process.stdout.write(h);
" 2>/dev/null)

echo "Password hashed."

# 2. Create actor + credentials in a single transaction
echo "Creating user in database..."
ACTOR_ID=$(PGPASSWORD="$DB_PASS" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -t -A -c "
DO \$\$
DECLARE
  v_actor_id UUID;
BEGIN
  -- Check if user already exists
  SELECT a.id INTO v_actor_id
  FROM actors a
  JOIN user_credentials uc ON uc.actor_id = a.id
  WHERE uc.email = '$EMAIL';

  IF v_actor_id IS NOT NULL THEN
    -- Update existing user
    UPDATE actors SET username = '$USERNAME', display_name = '$DISPLAY_NAME' WHERE id = v_actor_id;
    UPDATE user_credentials
    SET password_hash = '$ARGON_HASH', email_verified = true, email_verified_manually = true
    WHERE actor_id = v_actor_id;
    RAISE NOTICE 'Updated existing user: %', v_actor_id;
  ELSE
    -- Create new user
    INSERT INTO actors (id, username, display_name)
    VALUES (gen_random_uuid(), '$USERNAME', '$DISPLAY_NAME')
    RETURNING id INTO v_actor_id;

    INSERT INTO user_credentials (actor_id, email, password_hash, email_verified, email_verified_manually)
    VALUES (v_actor_id, '$EMAIL', '$ARGON_HASH', true, true);
    RAISE NOTICE 'Created new user: %', v_actor_id;
  END IF;
END \$\$;

SELECT a.id FROM actors a JOIN user_credentials uc ON uc.actor_id = a.id WHERE uc.email = '$EMAIL';
")

echo "Actor ID: $ACTOR_ID"

# 3. Generate an API token
echo "Generating API token..."
API_TOKEN=$(cd "$SCRIPT_DIR" && bun -e "
import { generateToken } from './apps/gateway/src/modules/tokens/service.ts';

const result = await generateToken(
  '$ACTOR_ID',
  'dev-cli-token',
  ['messages:send', 'messages:read', 'channels:read', 'ws:connect'],
);
if (result.ok) {
  process.stdout.write(result.value.token);
} else {
  process.stderr.write('Failed to generate token: ' + JSON.stringify(result.error));
  process.exit(1);
}
" 2>/dev/null)

echo ""
echo "=== User Created Successfully ==="
echo ""
echo "  Email:    $EMAIL"
echo "  Username: $USERNAME"
echo "  Password: $PASSWORD"
echo "  Actor ID: $ACTOR_ID"
echo ""
echo "  API Token: $API_TOKEN"
echo ""
echo "  Login (client SHA-256): $CLIENT_HASH"
echo ""
echo "Usage examples:"
echo ""
echo "  # API call with token:"
echo "  curl -H 'Authorization: Bearer $API_TOKEN' http://localhost:3000/api/v1/servers"
echo ""
echo "  # Login via API (send SHA-256 of password):"
echo "  curl -X POST http://localhost:3000/api/v1/auth/login \\"
echo "    -H 'Content-Type: application/json' \\"
echo "    -d '{\"email\":\"$EMAIL\",\"password\":\"$CLIENT_HASH\"}'"
echo ""
