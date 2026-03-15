#!/bin/bash
# =============================================================================
# Commune Secrets Generator
# =============================================================================
# Generates secure random secrets for production deployment.
# Run once during initial setup, save output securely.
#
# Usage:
#   ./secrets-init.sh > .env.prod
#   # Then encrypt with SOPS:
#   sops -e .env.prod > .env.prod.encrypted
# =============================================================================

set -euo pipefail

# Generate cryptographically secure random string
generate_secret() {
    local length="${1:-32}"
    openssl rand -base64 48 | tr -dc 'a-zA-Z0-9' | head -c "$length"
}

# Generate API key format (prefix + random)
generate_api_key() {
    local prefix="${1:-API}"
    echo "${prefix}$(generate_secret 16)"
}

cat << EOF
# =============================================================================
# Commune Production Environment
# =============================================================================
# Generated: $(date -u +"%Y-%m-%d %H:%M:%S UTC")
# WARNING: Keep this file secure! Never commit unencrypted.
# =============================================================================

# Domain
DOMAIN=communechat.space

# =============================================================================
# DATABASE - PostgreSQL
# =============================================================================
POSTGRES_USER=commune
POSTGRES_PASSWORD=$(generate_secret 32)
POSTGRES_DB=commune

# =============================================================================
# CACHE - Redis
# =============================================================================
REDIS_PASSWORD=$(generate_secret 32)

# =============================================================================
# AUTHENTICATION - JWT
# =============================================================================
JWT_SECRET=$(generate_secret 64)
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# =============================================================================
# MEDIA - LiveKit
# =============================================================================
LIVEKIT_API_KEY=$(generate_api_key "API")
LIVEKIT_API_SECRET=$(generate_secret 32)

# =============================================================================
# STORAGE - SeaweedFS (S3-compatible)
# =============================================================================
S3_ACCESS_KEY=$(generate_api_key "AKIA")
S3_SECRET_KEY=$(generate_secret 40)
S3_BUCKET_FILES=commune-files
S3_BUCKET_AVATARS=commune-avatars

# =============================================================================
# INTERNAL - Service-to-Service
# =============================================================================
INTERNAL_API_KEY=$(generate_secret 32)

# =============================================================================
# BACKUP - Encryption
# =============================================================================
# Generate an age key pair for backup encryption:
#   age-keygen -o backup-key.txt
# Store the private key securely (password manager, not on server)
# BACKUP_AGE_RECIPIENT=age1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# =============================================================================
# OPTIONAL - External Services
# =============================================================================
# OPENAI_API_KEY=sk-...
# ANTHROPIC_API_KEY=sk-ant-...

# =============================================================================
# VERSION
# =============================================================================
VERSION=latest
EOF
