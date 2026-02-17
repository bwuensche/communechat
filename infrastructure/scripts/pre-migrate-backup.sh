#!/bin/bash
# =============================================================================
# Pre-Migration Database Backup
# =============================================================================
# Creates a database backup before running deploy.sh --build.
# Run this on the communechat server before deploying.
#
# Usage:
#   ./pre-migrate-backup.sh              # Backup to ./backups/
#   ./pre-migrate-backup.sh /path/to/dir # Backup to custom directory
#
# Then deploy:
#   ./deploy.sh --build
#
# To restore if something goes wrong:
#   ./pre-migrate-backup.sh --restore <backup_file>
# =============================================================================

set -euo pipefail

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -d "$SCRIPT_DIR/../docker" ]]; then
    DOCKER_DIR="$(cd "$SCRIPT_DIR/../docker" && pwd)"
elif [[ -d "$SCRIPT_DIR/docker" ]]; then
    DOCKER_DIR="$(cd "$SCRIPT_DIR/docker" && pwd)"
else
    echo "Error: Cannot find docker directory"
    exit 1
fi
COMPOSE_FILE="$DOCKER_DIR/docker-compose.prod.yml"
ENV_FILE="$DOCKER_DIR/.env.prod"
BACKUP_DIR="${1:-$SCRIPT_DIR/backups}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="commune_pre_migrate_${TIMESTAMP}.sql.gz"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# =============================================================================
# FUNCTIONS
# =============================================================================

check_prerequisites() {
    if [[ ! -f "$ENV_FILE" ]]; then
        log_error "Environment file not found: $ENV_FILE"
        exit 1
    fi

    if ! docker container inspect -f '{{.State.Running}}' commune-postgres 2>/dev/null | grep -q "true"; then
        log_error "PostgreSQL container (commune-postgres) is not running."
        log_info "Start it with: docker compose -f $COMPOSE_FILE --env-file $ENV_FILE up -d postgres"
        exit 1
    fi
}

create_backup() {
    check_prerequisites

    mkdir -p "$BACKUP_DIR"

    # Load DB credentials from env file
    local pg_user pg_db
    pg_user=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d'=' -f2)
    pg_db=$(grep '^POSTGRES_DB=' "$ENV_FILE" | cut -d'=' -f2)

    log_info "Creating pre-migration backup..."
    log_info "  Container: commune-postgres"
    log_info "  Database:  $pg_db"
    log_info "  Output:    $BACKUP_DIR/$BACKUP_FILE"

    # Run pg_dump inside the postgres container
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres pg_dump \
        -U "$pg_user" \
        -d "$pg_db" \
        --format=plain \
        --no-owner \
        --no-privileges \
        | gzip > "$BACKUP_DIR/$BACKUP_FILE"

    local size
    size=$(du -h "$BACKUP_DIR/$BACKUP_FILE" | cut -f1)

    log_info "Backup complete: $BACKUP_DIR/$BACKUP_FILE ($size)"
    echo ""
    log_info "You can now run: ./deploy.sh --build"
    echo ""
    log_info "To restore if needed:"
    log_info "  $0 --restore $BACKUP_DIR/$BACKUP_FILE"
}

restore_backup() {
    local file="$1"

    if [[ ! -f "$file" ]]; then
        log_error "Backup file not found: $file"
        exit 1
    fi

    check_prerequisites

    local pg_user pg_db
    pg_user=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d'=' -f2)
    pg_db=$(grep '^POSTGRES_DB=' "$ENV_FILE" | cut -d'=' -f2)

    log_warn "This will restore the database from: $file"
    log_warn "All current data in '$pg_db' will be OVERWRITTEN."
    echo ""
    read -r -p "Are you sure? (type 'yes' to confirm): " confirm
    if [[ "$confirm" != "yes" ]]; then
        log_info "Restore cancelled."
        exit 0
    fi

    log_info "Restoring database from: $file"

    gunzip -c "$file" | docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres psql \
        -U "$pg_user" \
        -d "$pg_db"

    log_info "Restore complete."
    log_warn "You may need to restart services: ./deploy.sh --restart"
}

# =============================================================================
# MAIN
# =============================================================================

case "${1:-}" in
    --restore)
        if [[ -z "${2:-}" ]]; then
            log_error "Usage: $0 --restore <backup_file>"
            exit 1
        fi
        restore_backup "$2"
        ;;
    --help)
        echo "Usage: $0 [OPTION]"
        echo ""
        echo "Options:"
        echo "  (none)              Create pre-migration backup"
        echo "  /path/to/dir        Create backup in specified directory"
        echo "  --restore <file>    Restore from backup file"
        echo "  --help              Show this help"
        ;;
    *)
        create_backup
        ;;
esac
