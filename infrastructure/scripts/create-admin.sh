#!/bin/bash
# =============================================================================
# Create Admin User Script
# =============================================================================
# Creates an admin user directly in the production database.
#
# Prerequisites:
#   - commune-gateway and commune-postgres containers running
#   - .env.prod file with database credentials
#
# Usage:
#   ./create-admin.sh
#   ./create-admin.sh --email admin@example.com --username admin --password secret
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOCKER_DIR="$(cd "$SCRIPT_DIR/../docker" && pwd)"
ENV_FILE="$DOCKER_DIR/.env.prod"

# Load env vars
if [[ -f "$ENV_FILE" ]]; then
    set -a
    source "$ENV_FILE"
    set +a
else
    echo "Error: $ENV_FILE not found"
    exit 1
fi

# Parse arguments
EMAIL=""
USERNAME=""
PASSWORD=""

while [[ $# -gt 0 ]]; do
    case $1 in
        --email) EMAIL="$2"; shift 2 ;;
        --username) USERNAME="$2"; shift 2 ;;
        --password) PASSWORD="$2"; shift 2 ;;
        *) echo "Unknown option: $1"; exit 1 ;;
    esac
done

# Prompt for missing values
if [[ -z "$EMAIL" ]]; then
    read -rp "Email: " EMAIL
fi
if [[ -z "$USERNAME" ]]; then
    read -rp "Username: " USERNAME
fi
if [[ -z "$PASSWORD" ]]; then
    read -rsp "Password: " PASSWORD
    echo
fi

# Validate inputs
if [[ -z "$EMAIL" || -z "$USERNAME" || -z "$PASSWORD" ]]; then
    echo "Error: Email, username, and password are all required."
    exit 1
fi

echo "Creating admin user: $USERNAME ($EMAIL)..."

# Step 1: Hash the password inside the gateway container
# The app uses double-hashing: SHA-256 (client-side) → Argon2id (server-side)
# Pass password via env var to avoid shell injection issues
echo "Hashing password..."
HASH_SCRIPT='
const argon2 = require("argon2");
const crypto = require("crypto");

async function main() {
    const password = process.env.ADMIN_PASSWORD;
    // Simulate client-side SHA-256 hash
    const sha256 = crypto.createHash("sha256").update(password).digest("hex");
    // Server-side Argon2id hash
    const hash = await argon2.hash(sha256, {
        type: argon2.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 4,
    });
    process.stdout.write(hash);
}
main();
'

PASSWORD_HASH=$(docker exec -e ADMIN_PASSWORD="$PASSWORD" commune-gateway bun -e "$HASH_SCRIPT")

if [[ -z "$PASSWORD_HASH" ]]; then
    echo "Error: Failed to hash password"
    exit 1
fi

echo "Password hashed successfully."

# Step 2: Insert into database using prepared statements via psql
# We use \set + format() to safely handle the Argon2 hash which contains $ characters
echo "Inserting into database..."

# Escape single quotes in inputs for SQL string literals
SQL_EMAIL=$(echo "$EMAIL" | sed "s/'/''/g")
SQL_USERNAME=$(echo "$USERNAME" | sed "s/'/''/g")
# The Argon2 hash contains $ but no single quotes, still escape for safety
SQL_HASH=$(echo "$PASSWORD_HASH" | sed "s/'/''/g")

docker exec commune-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "
DO \$fn\$
DECLARE
    new_actor_id UUID;
    v_email CONSTANT TEXT := '${SQL_EMAIL}';
    v_username CONSTANT TEXT := '${SQL_USERNAME}';
    v_hash CONSTANT TEXT := '${SQL_HASH}';
BEGIN
    -- Check if email already exists
    IF EXISTS (SELECT 1 FROM user_credentials WHERE email = lower(v_email)) THEN
        RAISE EXCEPTION 'User with email % already exists', v_email;
    END IF;

    -- Check if username already exists
    IF EXISTS (SELECT 1 FROM actors WHERE username = lower(v_username)) THEN
        RAISE EXCEPTION 'User with username % already exists', v_username;
    END IF;

    -- Create actor
    INSERT INTO actors (username, display_name, status, actor_type)
    VALUES (lower(v_username), v_username, 'offline', 'human')
    RETURNING id INTO new_actor_id;

    -- Create credentials (email verified, no verification token needed)
    INSERT INTO user_credentials (actor_id, email, password_hash, email_verified, email_verified_manually)
    VALUES (new_actor_id, lower(v_email), v_hash, true, true);

    -- Grant global admin
    INSERT INTO global_admins (user_id, reason)
    VALUES (new_actor_id, 'Initial admin setup via create-admin script');

    RAISE NOTICE 'Admin user created successfully (id: %)', new_actor_id;
END
\$fn\$;
"

echo ""
echo "Admin user created successfully!"
echo "  Email:    $EMAIL"
echo "  Username: $USERNAME"
echo ""
echo "You can now log in at the web interface."
