#!/bin/bash
# =============================================================================
# Commune Deployment Script
# =============================================================================
# Deploys the Commune application stack to production.
#
# Prerequisites:
#   - Docker and docker-compose installed
#   - .env.prod file with production secrets
#   - Network access to container registry (or local images)
#
# Usage:
#   ./deploy.sh              # Full deployment
#   ./deploy.sh --pull-only  # Only pull images
#   ./deploy.sh --migrate    # Only run migrations
#   ./deploy.sh --restart    # Restart all services
# =============================================================================

set -euo pipefail

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Docker directory is sibling to scripts/, or same level if script is at root
if [[ -d "$SCRIPT_DIR/../docker" ]]; then
    DOCKER_DIR="$(cd "$SCRIPT_DIR/../docker" && pwd)"
elif [[ -d "$SCRIPT_DIR/docker" ]]; then
    DOCKER_DIR="$(cd "$SCRIPT_DIR/docker" && pwd)"
else
    echo "Error: Cannot find docker directory"
    echo "Expected at: $SCRIPT_DIR/../docker or $SCRIPT_DIR/docker"
    exit 1
fi
COMPOSE_FILE="$DOCKER_DIR/docker-compose.prod.yml"
ENV_FILE="$DOCKER_DIR/.env.prod"
IMAGES_DIR="/opt/commune/images"

# Resolve IMAGE_TAG early so all code paths (--restart, --migrate, etc.) use the correct tag
if [[ -f "$IMAGES_DIR/CURRENT_TAG" ]]; then
    export IMAGE_TAG="$(cat "$IMAGES_DIR/CURRENT_TAG")"
else
    export IMAGE_TAG="${IMAGE_TAG:-latest}"
fi

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# =============================================================================
# FUNCTIONS
# =============================================================================

check_prerequisites() {
    log_info "Checking prerequisites..."

    if ! command -v docker &> /dev/null; then
        log_error "Docker not found. Please install Docker."
        exit 1
    fi

    if ! docker compose version &> /dev/null; then
        log_error "Docker Compose not found. Please install Docker Compose plugin."
        exit 1
    fi

    if [[ ! -f "$ENV_FILE" ]]; then
        log_error "Environment file not found: $ENV_FILE"
        log_info "Create it by running: ./secrets-init.sh > $ENV_FILE"
        exit 1
    fi

    if [[ ! -f "$COMPOSE_FILE" ]]; then
        log_error "Compose file not found: $COMPOSE_FILE"
        exit 1
    fi

    log_info "Prerequisites OK"
}

validate_env_vars() {
    log_info "Validating environment variables..."

    # Source the env file to check values (in a subshell to avoid polluting current env)
    (
        set -a
        # shellcheck source=/dev/null
        source "$ENV_FILE"
        set +a

        # Check for placeholder values
        local has_placeholders=false

        # Critical secrets that must not contain placeholder values
        if [[ "$LIVEKIT_API_SECRET" == *"<"* ]] || [[ "$LIVEKIT_API_SECRET" == *"GENERATE"* ]]; then
            log_error "LIVEKIT_API_SECRET contains placeholder value: $LIVEKIT_API_SECRET"
            has_placeholders=true
        fi

        if [[ "$JWT_SECRET" == *"<"* ]] || [[ "$JWT_SECRET" == *"GENERATE"* ]]; then
            log_error "JWT_SECRET contains placeholder value"
            has_placeholders=true
        fi

        if [[ "$POSTGRES_PASSWORD" == *"<"* ]] || [[ "$POSTGRES_PASSWORD" == *"GENERATE"* ]]; then
            log_error "POSTGRES_PASSWORD contains placeholder value"
            has_placeholders=true
        fi

        if [[ "$REDIS_PASSWORD" == *"<"* ]] || [[ "$REDIS_PASSWORD" == *"GENERATE"* ]]; then
            log_error "REDIS_PASSWORD contains placeholder value"
            has_placeholders=true
        fi

        if [[ "$S3_ACCESS_KEY" == *"<"* ]] || [[ "$S3_ACCESS_KEY" == *"GENERATE"* ]]; then
            log_error "S3_ACCESS_KEY contains placeholder value"
            has_placeholders=true
        fi

        if [[ "$S3_SECRET_KEY" == *"<"* ]] || [[ "$S3_SECRET_KEY" == *"GENERATE"* ]]; then
            log_error "S3_SECRET_KEY contains placeholder value"
            has_placeholders=true
        fi

        if [[ "$INTERNAL_API_KEY" == *"<"* ]] || [[ "$INTERNAL_API_KEY" == *"GENERATE"* ]]; then
            log_error "INTERNAL_API_KEY contains placeholder value"
            has_placeholders=true
        fi

        if [[ "$has_placeholders" == "true" ]]; then
            log_error "Environment file contains placeholder values!"
            log_error "Please update $ENV_FILE with actual secrets."
            log_info "Generate secrets using: $SCRIPT_DIR/secrets-init.sh"
            exit 1
        fi
    )

    log_info "Environment validation passed"
}

load_images() {
    log_info "Loading Docker images from tarballs (tag: $IMAGE_TAG)..."

    if [[ ! -d "$IMAGES_DIR" ]]; then
        log_error "Images directory not found: $IMAGES_DIR"
        log_info "Run build-push.sh locally first to build and transfer images"
        exit 1
    fi

    # Load each tarball
    local loaded=0
    for tarball in "$IMAGES_DIR"/*.tar.gz; do
        if [[ -f "$tarball" ]]; then
            log_info "Loading $(basename "$tarball")..."
            gunzip -c "$tarball" | docker load
            ((loaded++))
        fi
    done

    if [[ $loaded -eq 0 ]]; then
        log_error "No image tarballs found in $IMAGES_DIR"
        log_info "Run build-push.sh locally first"
        exit 1
    fi

    log_info "Loaded $loaded images"
}

pull_images() {
    log_info "Pulling latest images..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" pull
}

build_images() {
    log_info "Building application images..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" --profile migrate build
}

run_migrations() {
    log_info "Running database migrations..."

    # Wait for database to be ready
    log_info "Waiting for database..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d postgres redis
    sleep 5

    # Run migrations via dedicated migrate service
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" --profile migrate run --rm migrate

    log_info "Migrations complete"
}

setup_seaweedfs() {
    log_info "Setting up SeaweedFS..."

    # Sync s3.json credentials with .env.prod
    # SeaweedFS reads s3.json for S3 API auth; these MUST match the gateway's S3_ACCESS_KEY/S3_SECRET_KEY
    (
        set -a
        source "$ENV_FILE"
        set +a

        local S3_CONFIG="$DOCKER_DIR/seaweedfs/s3.json"
        log_info "Syncing SeaweedFS S3 credentials from .env.prod to s3.json..."
        cat > "$S3_CONFIG" <<EOFJSON
{
  "identities": [
    {
      "name": "commune",
      "credentials": [
        {
          "accessKey": "${S3_ACCESS_KEY}",
          "secretKey": "${S3_SECRET_KEY}"
        }
      ],
      "actions": ["Admin", "Read", "Write", "List", "Tagging"]
    }
  ]
}
EOFJSON
    )

    # Start SeaweedFS
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d seaweedfs

    # Wait for S3 API to be ready (master → raft → volume → filer → S3 takes ~30-45s)
    log_info "Waiting for SeaweedFS S3 API (this takes ~30-45 seconds)..."
    local retries=20
    local wait=3
    for i in $(seq 1 $retries); do
        if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T seaweedfs \
            wget -q -O /dev/null -T 2 http://127.0.0.1:9333 2>/dev/null; then
            log_info "SeaweedFS: ready"
            break
        fi
        if [[ $i -eq $retries ]]; then
            log_warn "SeaweedFS S3 API not ready after $((retries * wait))s — check logs: docker logs commune-seaweedfs"
            return 0  # Don't fail deployment; SeaweedFS is non-critical for initial boot
        fi
        sleep $wait
    done

    # Create buckets via filer API (port 8888, no S3 auth required)
    log_info "Creating S3 buckets..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T seaweedfs sh -c '
        wget -q --method=PUT -O /dev/null "http://127.0.0.1:8888/buckets/commune-files/" 2>/dev/null || true
        wget -q --method=PUT -O /dev/null "http://127.0.0.1:8888/buckets/commune-avatars/" 2>/dev/null || true
    '

    log_info "SeaweedFS configured"
}

deploy_stack() {
    log_info "Deploying application stack..."

    # Start infrastructure first
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d \
        traefik postgres redis seaweedfs livekit ollama

    log_info "Waiting for infrastructure services..."
    sleep 10

    # Pull embedding model if vector search is enabled
    # Ollama runs on the internal network (no internet), so temporarily
    # connect it to the web network for the pull, then disconnect.
    (
        set -a
        source "$ENV_FILE"
        set +a
        if [[ "${VECTOR_SEARCH_ENABLED:-false}" == "true" ]]; then
            log_info "Pulling embedding model (${EMBEDDING_MODEL:-nomic-embed-text})..."
            docker network connect commune_web commune-ollama 2>/dev/null || true
            if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T ollama \
                ollama pull "${EMBEDDING_MODEL:-nomic-embed-text}"; then
                log_info "Embedding model pulled successfully"
            else
                log_warn "Failed to pull embedding model — vector search may not work"
            fi
            docker network disconnect commune_web commune-ollama 2>/dev/null || true
        fi
    )

    # Then start application services
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d \
        gateway web

    log_info "Stack deployed"
}

health_check() {
    log_info "Running health checks..."

    local retries=30
    local wait=2

    # Check gateway health
    for i in $(seq 1 $retries); do
        if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T gateway wget -q --spider http://localhost:3000/health 2>/dev/null; then
            log_info "Gateway: healthy"
            break
        fi
        if [[ $i -eq $retries ]]; then
            log_warn "Gateway: not responding after ${retries} attempts"
        else
            sleep $wait
        fi
    done

    # Check SeaweedFS S3 API health
    for i in $(seq 1 $retries); do
        if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T seaweedfs wget -q -O /dev/null -T 2 http://127.0.0.1:9333 2>/dev/null; then
            log_info "SeaweedFS: healthy"
            break
        fi
        if [[ $i -eq $retries ]]; then
            log_warn "SeaweedFS S3: not responding after ${retries} attempts"
        else
            sleep $wait
        fi
    done

    # Check Ollama health (non-critical, just informational)
    if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T ollama ollama list &>/dev/null; then
        log_info "Ollama: healthy"
    else
        log_warn "Ollama: not responding (vector search may be unavailable)"
    fi

    # Show status
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps
}

cleanup() {
    log_info "Cleaning up old images..."
    docker image prune -f
}

show_endpoints() {
    # Load domain from env file
    source "$ENV_FILE"

    echo ""
    log_info "Deployment complete!"
    echo ""
    echo "Endpoints:"
    echo "  Web App:    https://${DOMAIN}"
    echo "  API:        https://api.${DOMAIN}"
    echo "  LiveKit:    wss://livekit.${DOMAIN}"
    echo "  S3 (SeaweedFS): https://s3.${DOMAIN}"
    echo ""
}

full_deploy() {
    check_prerequisites
    validate_env_vars
    load_images
    run_migrations
    setup_seaweedfs
    deploy_stack
    health_check
    cleanup
    show_endpoints
}

full_deploy_build() {
    log_info "Using legacy build mode (building images on server)..."
    check_prerequisites
    validate_env_vars
    build_images
    run_migrations
    setup_seaweedfs
    deploy_stack
    health_check
    cleanup
    show_endpoints
}

# =============================================================================
# MAIN
# =============================================================================

case "${1:-}" in
    --build)
        full_deploy_build
        ;;
    --pull-only)
        check_prerequisites
        pull_images
        ;;
    --migrate)
        check_prerequisites
        validate_env_vars
        run_migrations
        ;;
    --restart)
        check_prerequisites
        validate_env_vars
        docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" restart
        health_check
        ;;
    --status)
        docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps
        ;;
    --logs)
        docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs -f "${2:-}"
        ;;
    --down)
        docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" down
        ;;
    --help)
        echo "Usage: $0 [OPTION]"
        echo ""
        echo "Options:"
        echo "  (none)       Full deployment (loads pre-built images from tarballs)"
        echo "  --build      Legacy mode: build images on server from source"
        echo "  --pull-only  Only pull images"
        echo "  --migrate    Only run database migrations"
        echo "  --restart    Restart all services"
        echo "  --status     Show service status"
        echo "  --logs [svc] Show logs (optionally for specific service)"
        echo "  --down       Stop all services"
        echo "  --help       Show this help"
        ;;
    *)
        full_deploy
        ;;
esac
