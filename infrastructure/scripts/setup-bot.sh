http://172.17.0.1:9999/webhook
#!/bin/bash
# =============================================================================
# Commune Bot Setup Script
# =============================================================================
# Creates a bot registration in Commune from your local machine.
#
# Usage:
#   ./setup-bot.sh
#
# Prerequisites:
#   - curl and jq installed
#   - A Commune user account with MANAGE_SERVER permission
#   - Traefik basic auth credentials (if enabled)
# =============================================================================

set -euo pipefail

# Configuration
COMMUNE_URL="https://communechat.space"
COOKIE_JAR=$(mktemp)
trap 'rm -f "$COOKIE_JAR"' EXIT

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $1"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }
log_step()  { echo -e "\n${CYAN}${BOLD}==> $1${NC}"; }

# Check prerequisites
for cmd in curl jq sha256sum; do
    if ! command -v "$cmd" &>/dev/null; then
        # macOS uses shasum instead of sha256sum
        if [[ "$cmd" == "sha256sum" ]] && command -v shasum &>/dev/null; then
            sha256sum() { shasum -a 256 "$@"; }
            export -f sha256sum
        else
            log_error "$cmd is required but not installed."
            exit 1
        fi
    fi
done

# =============================================================================
# Step 1: Collect credentials
# =============================================================================
log_step "Commune Bot Setup"
echo ""

# Basic auth (Traefik layer)
read -rp "Traefik basic auth username (leave empty if none): " BASIC_USER
BASIC_AUTH_OPTS=""
if [[ -n "$BASIC_USER" ]]; then
    read -rsp "Traefik basic auth password: " BASIC_PASS
    echo ""
    BASIC_AUTH_OPTS="-u ${BASIC_USER}:${BASIC_PASS}"
fi

# Commune account
read -rp "Commune email: " COMMUNE_EMAIL
read -rsp "Commune password: " COMMUNE_PASSWORD
echo ""

# =============================================================================
# Step 2: Login
# =============================================================================
log_step "Logging in to Commune..."

PASSWORD_HASH=$(echo -n "$COMMUNE_PASSWORD" | sha256sum | cut -d' ' -f1)

LOGIN_RESPONSE=$(curl -s -w "\n%{http_code}" \
    $BASIC_AUTH_OPTS \
    -X POST "${COMMUNE_URL}/api/v1/auth/login" \
    -H "Content-Type: application/json" \
    -d "{\"email\": \"${COMMUNE_EMAIL}\", \"password\": \"${PASSWORD_HASH}\"}" \
    -c "$COOKIE_JAR" 2>&1)

HTTP_CODE=$(echo "$LOGIN_RESPONSE" | tail -1)
BODY=$(echo "$LOGIN_RESPONSE" | sed '$d')

if [[ "$HTTP_CODE" != "200" ]]; then
    log_error "Login failed (HTTP $HTTP_CODE)"
    echo "$BODY" | jq . 2>/dev/null || echo "$BODY"
    exit 1
fi

# Extract CSRF token
CSRF_TOKEN=$(grep csrf_token "$COOKIE_JAR" | awk '{print $NF}')
if [[ -z "$CSRF_TOKEN" ]]; then
    log_error "No CSRF token received. Login may have failed."
    exit 1
fi

USER_ID=$(echo "$BODY" | jq -r '.user.id')
USERNAME=$(echo "$BODY" | jq -r '.user.username')
log_info "Logged in as ${USERNAME} (${USER_ID})"

# =============================================================================
# Step 3: Select server
# =============================================================================
log_step "Fetching servers..."

SERVERS_RESPONSE=$(curl -s \
    $BASIC_AUTH_OPTS \
    -b "$COOKIE_JAR" \
    "${COMMUNE_URL}/api/v1/servers")

SERVER_COUNT=$(echo "$SERVERS_RESPONSE" | jq '.servers | length')

if [[ "$SERVER_COUNT" == "0" ]]; then
    log_error "No servers found. You need to be a member of at least one server."
    exit 1
fi

echo ""
echo "Available servers:"
echo "$SERVERS_RESPONSE" | jq -r '.servers | to_entries[] | "  \(.key + 1)) \(.value.name) (\(.value.id))"'
echo ""

if [[ "$SERVER_COUNT" == "1" ]]; then
    SERVER_ID=$(echo "$SERVERS_RESPONSE" | jq -r '.servers[0].id')
    SERVER_NAME=$(echo "$SERVERS_RESPONSE" | jq -r '.servers[0].name')
    log_info "Auto-selected: ${SERVER_NAME}"
else
    read -rp "Select server number [1-${SERVER_COUNT}]: " SERVER_NUM
    SERVER_IDX=$((SERVER_NUM - 1))
    SERVER_ID=$(echo "$SERVERS_RESPONSE" | jq -r ".servers[${SERVER_IDX}].id")
    SERVER_NAME=$(echo "$SERVERS_RESPONSE" | jq -r ".servers[${SERVER_IDX}].name")
fi

if [[ "$SERVER_ID" == "null" || -z "$SERVER_ID" ]]; then
    log_error "Invalid server selection."
    exit 1
fi

log_info "Selected server: ${SERVER_NAME} (${SERVER_ID})"

# =============================================================================
# Step 4: Configure bot
# =============================================================================
log_step "Bot configuration"
echo ""

read -rp "Bot name [clawdbot]: " BOT_NAME
BOT_NAME=${BOT_NAME:-clawdbot}

read -rp "Bot description [AI assistant bot]: " BOT_DESC
BOT_DESC=${BOT_DESC:-AI assistant bot}

read -rp "Webhook URL [http://host.docker.internal:9999/webhook]: " WEBHOOK_URL
WEBHOOK_URL=${WEBHOOK_URL:-http://host.docker.internal:9999/webhook}

read -rp "Enable mention trigger? [Y/n]: " MENTION_TRIGGER
MENTION_TRIGGER=${MENTION_TRIGGER:-Y}

MENTION_BOOL="true"
if [[ "$MENTION_TRIGGER" =~ ^[Nn] ]]; then
    MENTION_BOOL="false"
fi

read -rp "Keyword triggers (comma-separated, leave empty for none): " KEYWORDS_RAW

KEYWORDS_JSON="[]"
if [[ -n "$KEYWORDS_RAW" ]]; then
    KEYWORDS_JSON=$(echo "$KEYWORDS_RAW" | jq -R 'split(",") | map(ltrimstr(" ") | rtrimstr(" ")) | map(select(. != ""))')
fi

# =============================================================================
# Step 5: Create bot
# =============================================================================
log_step "Creating bot..."

CREATE_BODY=$(jq -n \
    --arg name "$BOT_NAME" \
    --arg webhookUrl "$WEBHOOK_URL" \
    --arg description "$BOT_DESC" \
    --argjson onMention "$MENTION_BOOL" \
    --argjson keywords "$KEYWORDS_JSON" \
    '{
        name: $name,
        webhookUrl: $webhookUrl,
        description: $description,
        config: {
            triggers: {
                onMention: $onMention,
                keywords: (if ($keywords | length) > 0 then $keywords else null end)
            }
        }
    }')

CREATE_RESPONSE=$(curl -s -w "\n%{http_code}" \
    $BASIC_AUTH_OPTS \
    -X POST "${COMMUNE_URL}/api/v1/servers/${SERVER_ID}/bots" \
    -H "Content-Type: application/json" \
    -H "X-CSRF-Token: ${CSRF_TOKEN}" \
    -b "$COOKIE_JAR" \
    -d "$CREATE_BODY" 2>&1)

HTTP_CODE=$(echo "$CREATE_RESPONSE" | tail -1)
BODY=$(echo "$CREATE_RESPONSE" | sed '$d')

if [[ "$HTTP_CODE" != "201" ]]; then
    log_error "Bot creation failed (HTTP $HTTP_CODE)"
    echo "$BODY" | jq . 2>/dev/null || echo "$BODY"
    exit 1
fi

BOT_ID=$(echo "$BODY" | jq -r '.id // .value.id')
BOT_USER_ID=$(echo "$BODY" | jq -r '.userId // .value.userId')
WEBHOOK_SECRET=$(echo "$BODY" | jq -r '.webhookSecret // .value.webhookSecret')

# =============================================================================
# Done
# =============================================================================
log_step "Bot created successfully!"
echo ""
echo -e "${BOLD}Bot Details:${NC}"
echo "  Name:           ${BOT_NAME}"
echo "  Bot ID:         ${BOT_ID}"
echo "  Bot User ID:    ${BOT_USER_ID}"
echo "  Server:         ${SERVER_NAME} (${SERVER_ID})"
echo "  Webhook URL:    ${WEBHOOK_URL}"
echo ""
echo -e "${BOLD}${RED}Webhook Secret (save this!):${NC}"
echo "  ${WEBHOOK_SECRET}"
echo ""
echo -e "${BOLD}Test with:${NC}"
echo "  1. Start a webhook server on the configured URL"
echo "  2. Send '@${BOT_NAME} hello' in any channel on ${SERVER_NAME}"
echo ""
