#!/bin/bash
# =============================================================================
# Commune Build & Push Script
# =============================================================================
# Builds Docker images locally, saves as tarballs, and transfers to server.
#
# This replaces the old workflow of syncing source code and building on server.
# Images are built locally (typically faster) and transferred as compressed tarballs.
#
# Prerequisites:
#   - Docker installed locally
#   - SSH access to the server (via WireGuard VPN)
#   - rsync installed locally
#
# Usage:
#   ./build-push.sh              # Build and push with git short hash as tag
#   ./build-push.sh v1.0.0       # Build and push with specific tag
#   ./build-push.sh --dry-run    # Preview what would be synced
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Configuration
DEFAULT_TARGET="commune"
SSH_PORT="2222"
REMOTE_PATH="/opt/commune"
REMOTE_IMAGES_PATH="$REMOTE_PATH/images"
LOCAL_IMAGES_DIR="$PROJECT_ROOT/infrastructure/docker/images"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }
log_step() { echo -e "${BLUE}[STEP]${NC} $1"; }

# Parse arguments
DRY_RUN=""
TAG=""
TARGET="$DEFAULT_TARGET"

for arg in "$@"; do
    case $arg in
        --dry-run)
            DRY_RUN="--dry-run"
            ;;
        -*)
            log_error "Unknown option: $arg"
            echo "Usage: $0 [TAG] [--dry-run]"
            exit 1
            ;;
        *)
            if [[ -z "$TAG" ]]; then
                TAG="$arg"
            else
                TARGET="$arg"
            fi
            ;;
    esac
done

# Default tag to git short hash
if [[ -z "$TAG" ]]; then
    TAG="$(git -C "$PROJECT_ROOT" rev-parse --short HEAD)"
fi

# Services to build (name:dockerfile path relative to project root)
SERVICES=(
    "gateway:apps/gateway/Dockerfile"
    "chat:services/chat/Dockerfile"
    "media:services/media/Dockerfile"
    "plugins:services/plugins/Dockerfile"
    "bots:services/bots/Dockerfile"
    "bomberman:services/bomberman/Dockerfile"
    "settlers:services/settlers/Dockerfile"
    "migrate:packages/db/Dockerfile.migrate"
    "web:apps/web/Dockerfile"
)

echo "=============================================="
echo "  Commune Build & Push"
echo "=============================================="
echo "Tag:         $TAG"
echo "Target:      $TARGET:$REMOTE_PATH (port $SSH_PORT)"
echo "Images:      ${#SERVICES[@]} services"
echo "Dry run:     ${DRY_RUN:-no}"
echo "=============================================="
echo ""

# Check prerequisites
if ! command -v docker &> /dev/null; then
    log_error "Docker not found. Please install Docker."
    exit 1
fi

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

# Create local images directory
mkdir -p "$LOCAL_IMAGES_DIR"

# Build and save each service
log_step "Building Docker images..."
echo ""

for entry in "${SERVICES[@]}"; do
    name="${entry%%:*}"
    dockerfile="${entry##*:}"
    image="commune-$name:$TAG"
    tarball="$LOCAL_IMAGES_DIR/commune-$name.tar.gz"

    echo "----------------------------------------"
    log_info "Building $image..."

    if [[ -n "$DRY_RUN" ]]; then
        log_warn "[DRY-RUN] Would build: docker build -f $PROJECT_ROOT/$dockerfile -t $image $PROJECT_ROOT"
        log_warn "[DRY-RUN] Would save to: $tarball"
    else
        docker build -f "$PROJECT_ROOT/$dockerfile" -t "$image" "$PROJECT_ROOT"

        log_info "Saving $image to tarball..."
        docker save "$image" | gzip > "$tarball"

        size=$(du -h "$tarball" | cut -f1)
        log_info "Created $tarball ($size)"
    fi
    echo ""
done

# Ensure remote directories exist
log_step "Preparing remote directories..."
if [[ -n "$DRY_RUN" ]]; then
    log_warn "[DRY-RUN] Would create: $TARGET:$REMOTE_IMAGES_PATH"
else
    ssh -p "$SSH_PORT" "$TARGET" "mkdir -p $REMOTE_IMAGES_PATH"
fi

# Transfer images to server
log_step "Transferring images to server..."
if [[ -n "$DRY_RUN" ]]; then
    rsync -avz --progress $DRY_RUN \
        -e "ssh -p $SSH_PORT" \
        "$LOCAL_IMAGES_DIR/" "$TARGET:$REMOTE_IMAGES_PATH/"
else
    rsync -avz --progress \
        -e "ssh -p $SSH_PORT" \
        "$LOCAL_IMAGES_DIR/" "$TARGET:$REMOTE_IMAGES_PATH/"
fi

# Write current tag to server
log_step "Writing current tag ($TAG)..."
if [[ -n "$DRY_RUN" ]]; then
    log_warn "[DRY-RUN] Would write tag: $TAG"
else
    echo "$TAG" | ssh -p "$SSH_PORT" "$TARGET" "cat > $REMOTE_IMAGES_PATH/CURRENT_TAG"
fi

# Sync infrastructure directory (docker-compose, configs, scripts)
log_step "Syncing infrastructure configuration..."
rsync -avz --progress $DRY_RUN \
    -e "ssh -p $SSH_PORT" \
    --exclude='images/' \
    --exclude='.env.prod' \
    --exclude='.env.production' \
    "$PROJECT_ROOT/infrastructure/" "$TARGET:$REMOTE_PATH/infrastructure/"

# Summary
echo ""
echo "=============================================="
if [[ -n "$DRY_RUN" ]]; then
    log_warn "Dry run complete. No files were transferred."
    log_info "Remove --dry-run to perform actual build and push."
else
    log_info "Build and push complete!"
    echo ""
    echo "Images transferred:"
    for entry in "${SERVICES[@]}"; do
        name="${entry%%:*}"
        echo "  - commune-$name:$TAG"
    done
    echo ""
    echo "Next steps:"
    echo "  1. SSH to server: ssh -p $SSH_PORT $TARGET"
    echo "  2. Navigate to scripts: cd $REMOTE_PATH/infrastructure/scripts"
    echo "  3. Run deployment: ./deploy.sh"
fi
echo "=============================================="
