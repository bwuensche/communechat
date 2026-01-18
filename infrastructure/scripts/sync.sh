#!/bin/bash
# =============================================================================
# DEPRECATED: Commune Server Sync Script
# =============================================================================
#
# THIS SCRIPT IS DEPRECATED. Use build-push.sh instead.
#
# The new workflow builds Docker images locally, saves them as tarballs,
# and transfers only the images to the server (much faster than syncing
# the entire source tree).
#
# New workflow:
#   1. Local:  ./build-push.sh           # Build, save, transfer images
#   2. Server: ./deploy.sh               # Load images and deploy
#
# This script is kept for backwards compatibility but may be removed.
#
# =============================================================================
# Old description (deprecated):
# Syncs the project files to the production server for deployment.
#
# Prerequisites:
#   - SSH access to the server (via WireGuard VPN)
#   - rsync installed locally and on server
#
# Usage:
#   ./sync.sh                    # Sync to default server
#   ./sync.sh user@hostname      # Sync to specific server
#   ./sync.sh --dry-run          # Preview what would be synced
# =============================================================================

set -euo pipefail

# Note: There's a newer workflow using build-push.sh
# See build-push.sh for the tarball-based deployment approach

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
DEFAULT_TARGET="commune"
REMOTE_PATH="/opt/commune"
SSH_PORT="2222"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Parse arguments
DRY_RUN=""
TARGET="$DEFAULT_TARGET"

for arg in "$@"; do
    case $arg in
        --dry-run)
            DRY_RUN="--dry-run"
            ;;
        -*)
            log_error "Unknown option: $arg"
            exit 1
            ;;
        *)
            TARGET="$arg"
            ;;
    esac
done

# Excludes - files/directories that should not be synced
EXCLUDES=(
    # Dependencies and build artifacts
    "node_modules"
    "dist"
    "build"
    ".turbo"
    "target"           # Rust build directory

    # Git and IDE
    ".git"
    ".idea"
    ".vscode"
    "*.swp"
    "*.swo"

    # Environment files (exclude ALL env files - secrets stay on server only)
    ".env"
    ".env.local"
    ".env.development"
    ".env.prod"
    ".env.production"
    "infrastructure/docker/.env.prod"
    "infrastructure/docker/.env.production"

    # OS files
    ".DS_Store"
    "Thumbs.db"

    # Test and coverage
    "coverage"
    ".nyc_output"

    # Logs
    "*.log"
    "logs"

    # Temporary files
    "tmp"
    ".tmp"
    "*.tmp"
)

# Build rsync exclude arguments
EXCLUDE_ARGS=""
for exclude in "${EXCLUDES[@]}"; do
    EXCLUDE_ARGS="$EXCLUDE_ARGS --exclude=$exclude"
done

echo "=============================================="
echo "  Commune Server Sync"
echo "=============================================="
echo "Source:      $PROJECT_ROOT"
echo "Target:      $TARGET:$REMOTE_PATH (port $SSH_PORT)"
echo "Dry run:     ${DRY_RUN:-no}"
echo "=============================================="
echo ""

# Check if rsync is available
if ! command -v rsync &> /dev/null; then
    log_error "rsync not found. Please install rsync."
    exit 1
fi

# Test SSH connection
log_info "Testing SSH connection on port $SSH_PORT..."
if ! ssh -p "$SSH_PORT" -o ConnectTimeout=5 -o BatchMode=yes "$TARGET" "echo 'SSH OK'" &>/dev/null; then
    log_error "Cannot connect to $TARGET:$SSH_PORT"
    log_info "Make sure:"
    log_info "  1. WireGuard VPN is connected: sudo wg-quick up commune"
    log_info "  2. SSH key is configured for the server"
    exit 1
fi
log_info "SSH connection OK"

# Ensure remote directory exists
log_info "Ensuring remote directory exists..."
ssh -p "$SSH_PORT" "$TARGET" "mkdir -p $REMOTE_PATH"

# Sync project files
log_info "Syncing project files..."
rsync -avz --progress $DRY_RUN \
    -e "ssh -p $SSH_PORT" \
    $EXCLUDE_ARGS \
    --delete \
    "$PROJECT_ROOT/" \
    "$TARGET:$REMOTE_PATH/"

if [[ -n "$DRY_RUN" ]]; then
    echo ""
    log_warn "Dry run complete. No files were transferred."
    log_info "Remove --dry-run to perform actual sync."
else
    echo ""
    log_info "Sync complete!"
    echo ""
    echo "Next steps:"
    echo "  1. SSH to server: ssh -p $SSH_PORT $TARGET"
    echo "  2. Navigate to scripts: cd $REMOTE_PATH/infrastructure/scripts"
    echo "  3. Run deployment: ./deploy.sh"
    echo ""
fi
