#!/bin/bash
# =============================================================================
# PostgreSQL Major Version Upgrade (16 → 18)
# =============================================================================
# Upgrades PostgreSQL from 16-alpine to 18-alpine using pg_dump/pg_restore.
# Run this on the communechat.space server via VPN.
#
# Strategy: dump from PG 16, swap container image, restore into PG 18.
# This is the safest approach — works across any version gap and produces
# a clean database without bloat.
#
# Prerequisites:
#   - SSH access to communechat.space (via WireGuard VPN)
#   - commune-postgres container running PG 16
#   - Enough disk space for the dump (~2x database size)
#   - Application should be stopped to prevent writes during upgrade
#
# Usage:
#   ./upgrade-postgres.sh                # Full upgrade (interactive)
#   ./upgrade-postgres.sh --dry-run      # Check prerequisites only
#   ./upgrade-postgres.sh --rollback     # Restore PG 16 from backup
#
# Duration estimate: < 5 minutes for databases under 1GB
# =============================================================================

set -euo pipefail

# =============================================================================
# CONFIGURATION
# =============================================================================
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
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
BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR/backups}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="commune_pg_upgrade_${TIMESTAMP}.sql.gz"

OLD_IMAGE="postgres:16-alpine"
NEW_IMAGE="postgres:18-alpine"
CONTAINER_NAME="commune-postgres"
VOLUME_NAME="commune-postgres-data"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $1"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1" >&2; }
log_step()  { echo -e "\n${CYAN}${BOLD}── $1${NC}"; }

# =============================================================================
# HELPER FUNCTIONS
# =============================================================================

load_env() {
    if [[ ! -f "$ENV_FILE" ]]; then
        log_error "Environment file not found: $ENV_FILE"
        exit 1
    fi
    PG_USER=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d'=' -f2)
    PG_DB=$(grep '^POSTGRES_DB=' "$ENV_FILE" | cut -d'=' -f2)
}

pg_query() {
    # Run a psql query inside the postgres container, trimming leading/trailing whitespace
    local query="$1"
    local result
    result=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres psql -U "$PG_USER" -d "$PG_DB" -tAc "$query" 2>/dev/null) || true
    # Trim leading/trailing whitespace only (preserve internal spaces for e.g. "7848 kB")
    echo "${result}" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'
}

get_current_pg_version() {
    pg_query "SHOW server_version;" || echo "unknown"
}

get_db_size() {
    pg_query "SELECT pg_size_pretty(pg_database_size('$PG_DB'));" || echo "unknown"
}

get_table_count() {
    local count
    count=$(pg_query "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
    count="${count//[^0-9]/}"  # strip everything non-numeric
    echo "${count:-0}"
}

get_row_counts() {
    local count
    count=$(pg_query "SELECT coalesce(sum(n_live_tup), 0) FROM pg_stat_user_tables;")
    count="${count//[^0-9]/}"
    echo "${count:-0}"
}

# Wait for PostgreSQL to be fully ready (not just pg_isready, but actually accepting queries).
# Fresh containers do initdb which briefly accepts connections then restarts.
wait_for_postgres_ready() {
    local max_retries="${1:-60}"
    local retries=0
    log_info "Waiting for PostgreSQL to accept queries..."
    while true; do
        # Try an actual query, not just pg_isready
        local result
        result=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
            exec -T postgres psql -U "$PG_USER" -d "$PG_DB" -tAc "SELECT 1;" 2>/dev/null) || true
        if [[ "$(echo "$result" | tr -d '[:space:]')" == "1" ]]; then
            return 0
        fi
        retries=$((retries + 1))
        if [[ $retries -ge $max_retries ]]; then
            return 1
        fi
        sleep 1
    done
}

check_postgres_running() {
    if ! docker container inspect -f '{{.State.Running}}' "$CONTAINER_NAME" 2>/dev/null | grep -q "true"; then
        return 1
    fi
    return 0
}

check_postgres_image() {
    docker container inspect -f '{{.Config.Image}}' "$CONTAINER_NAME" 2>/dev/null || echo "unknown"
}

check_disk_space() {
    local available_mb
    available_mb=$(df -m "$BACKUP_DIR" 2>/dev/null | awk 'NR==2 {print $4}')
    echo "${available_mb:-0}"
}

stop_app_services() {
    log_info "Stopping application services (gateway, media, web, migrate)..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        stop gateway media web 2>/dev/null || true
    log_info "Application services stopped"
}

start_app_services() {
    log_info "Starting application services..."

    # Resolve IMAGE_TAG (same logic as deploy.sh)
    local images_dir="/opt/commune/images"
    if [[ -f "$images_dir/CURRENT_TAG" ]]; then
        export IMAGE_TAG="$(cat "$images_dir/CURRENT_TAG")"
    else
        export IMAGE_TAG="${IMAGE_TAG:-latest}"
    fi

    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        up -d gateway media web
    log_info "Application services started"
}

# =============================================================================
# PRE-FLIGHT CHECKS
# =============================================================================

preflight_checks() {
    log_step "Pre-flight checks"

    load_env

    # Check postgres is running
    if ! check_postgres_running; then
        log_error "PostgreSQL container ($CONTAINER_NAME) is not running"
        log_info "Start it: docker compose -f $COMPOSE_FILE --env-file $ENV_FILE up -d postgres"
        exit 1
    fi

    # Check current version
    local current_version
    current_version=$(get_current_pg_version)
    local current_image
    current_image=$(check_postgres_image)
    log_info "Current PostgreSQL version: $current_version"
    log_info "Current image: $current_image"

    if [[ "$current_version" == 18* ]]; then
        log_info "Already running PostgreSQL 18 — no upgrade needed"
        exit 0
    fi

    if [[ "$current_version" != 16* ]]; then
        log_warn "Expected PostgreSQL 16.x, found $current_version"
        log_warn "This script is designed for 16 → 18 upgrades"
        read -r -p "Continue anyway? (y/N): " confirm
        if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
            exit 0
        fi
    fi

    # Check database size
    local db_size
    db_size=$(get_db_size)
    log_info "Database size: $db_size"

    local table_count
    table_count=$(get_table_count)
    log_info "Tables: $table_count"

    local total_rows
    total_rows=$(get_row_counts)
    log_info "Total rows (approx): $total_rows"

    # Check disk space
    mkdir -p "$BACKUP_DIR"
    local available_mb
    available_mb=$(check_disk_space)
    log_info "Available disk space: ${available_mb}MB"

    if [[ "$available_mb" -lt 500 ]]; then
        log_error "Less than 500MB available — need space for the dump"
        exit 1
    fi

    # Pull new image
    log_info "Pulling $NEW_IMAGE..."
    docker pull "$NEW_IMAGE" >/dev/null 2>&1
    log_info "Image ready: $NEW_IMAGE"

    # Check docker-compose.prod.yml has been updated
    if grep -q "postgres:16" "$COMPOSE_FILE"; then
        log_warn "docker-compose.prod.yml still references postgres:16"
        log_warn "Make sure to update it to postgres:18-alpine before running this script"
        log_warn "(The script will handle the actual container swap)"
    fi

    echo ""
    log_info "Pre-flight checks passed"
}

# =============================================================================
# MAIN UPGRADE PROCEDURE
# =============================================================================

do_upgrade() {
    log_step "PostgreSQL 16 → 18 Upgrade"
    echo ""
    echo -e "${BOLD}This will:${NC}"
    echo "  1. Stop application services (gateway, media, web)"
    echo "  2. Dump the database from PostgreSQL 16"
    echo "  3. Stop and remove the PostgreSQL 16 container"
    echo "  4. Remove the old data volume"
    echo "  5. Start PostgreSQL 18 with a fresh volume"
    echo "  6. Restore the database dump"
    echo "  7. Run application migrations"
    echo "  8. Restart application services"
    echo ""
    echo -e "${YELLOW}Estimated downtime: 2–5 minutes${NC}"
    echo ""
    read -r -p "Proceed with upgrade? (type 'yes' to confirm): " confirm
    if [[ "$confirm" != "yes" ]]; then
        log_info "Upgrade cancelled"
        exit 0
    fi

    # Record pre-upgrade stats for verification
    local pre_tables pre_rows
    pre_tables=$(get_table_count)
    pre_rows=$(get_row_counts)

    # ── Step 1: Stop app services ──────────────────────────────────────────
    log_step "Step 1/7: Stopping application services"
    stop_app_services

    # Brief pause to let connections drain
    sleep 2

    # ── Step 2: Dump database ──────────────────────────────────────────────
    log_step "Step 2/7: Dumping database from PostgreSQL 16"
    mkdir -p "$BACKUP_DIR"

    log_info "Running pg_dump..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres pg_dump \
        -U "$PG_USER" \
        -d "$PG_DB" \
        --format=plain \
        --no-owner \
        --no-privileges \
        --verbose \
        2>/dev/null \
        | gzip > "$BACKUP_DIR/$BACKUP_FILE"

    local dump_size
    dump_size=$(du -h "$BACKUP_DIR/$BACKUP_FILE" | cut -f1)
    log_info "Dump created: $BACKUP_DIR/$BACKUP_FILE ($dump_size)"

    # Verify dump is not empty
    local dump_bytes
    dump_bytes=$(stat -c%s "$BACKUP_DIR/$BACKUP_FILE" 2>/dev/null || stat -f%z "$BACKUP_DIR/$BACKUP_FILE" 2>/dev/null || echo "0")
    if [[ "$dump_bytes" -lt 1000 ]]; then
        log_error "Dump file is suspiciously small (${dump_bytes} bytes) — aborting"
        log_error "Inspect the dump: gunzip -c $BACKUP_DIR/$BACKUP_FILE | head -50"
        start_app_services
        exit 1
    fi

    # ── Step 3: Stop PostgreSQL 16 ─────────────────────────────────────────
    log_step "Step 3/7: Stopping PostgreSQL 16"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" stop postgres
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" rm -f postgres
    log_info "PostgreSQL 16 container removed"

    # ── Step 4: Remove old data volume ─────────────────────────────────────
    log_step "Step 4/7: Removing old data volume"
    docker volume rm "$VOLUME_NAME" 2>/dev/null || true
    log_info "Volume $VOLUME_NAME removed"

    # ── Step 5: Start PostgreSQL 18 ────────────────────────────────────────
    log_step "Step 5/7: Starting PostgreSQL 18"

    # Update compose file if still on old image
    if grep -q "postgres:16" "$COMPOSE_FILE"; then
        log_info "Updating docker-compose.prod.yml: postgres:16-alpine → postgres:18-alpine"
        sed -i.bak 's|postgres:16-alpine|postgres:18-alpine|g' "$COMPOSE_FILE"
        # Also update the comment
        sed -i 's|PostgreSQL 16|PostgreSQL 18|g' "$COMPOSE_FILE"
        rm -f "${COMPOSE_FILE}.bak"
    fi

    # Update Redis too if still on old image
    if grep -q "redis:7-alpine" "$COMPOSE_FILE"; then
        log_info "Updating docker-compose.prod.yml: redis:7-alpine → redis:8-alpine"
        sed -i.bak 's|redis:7-alpine|redis:8-alpine|g' "$COMPOSE_FILE"
        sed -i 's|Redis 7|Redis 8|g' "$COMPOSE_FILE"
        rm -f "${COMPOSE_FILE}.bak"
    fi

    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d postgres

    if ! wait_for_postgres_ready 60; then
        log_error "PostgreSQL 18 failed to start after 60 seconds"
        log_error "Check logs: docker logs $CONTAINER_NAME"
        exit 1
    fi

    local new_version
    new_version=$(get_current_pg_version)
    log_info "PostgreSQL 18 running: v${new_version:-unknown}"

    # ── Step 6: Restore dump ───────────────────────────────────────────────
    log_step "Step 6/7: Restoring database into PostgreSQL 18"

    log_info "Restoring dump (this may take a moment)..."
    gunzip -c "$BACKUP_DIR/$BACKUP_FILE" | docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres psql \
        -U "$PG_USER" \
        -d "$PG_DB" \
        --quiet \
        -v ON_ERROR_STOP=0 \
        2>&1 | grep -i "error" || true

    # Verify restoration
    local post_tables post_rows
    post_tables=$(get_table_count)
    post_rows=$(get_row_counts)

    log_info "Verification:"
    log_info "  Tables: ${pre_tables} → ${post_tables}"
    log_info "  Rows:   ${pre_rows} → ${post_rows} (approx)"

    if [[ "$post_tables" -eq 0 && "$pre_tables" -gt 0 ]]; then
        log_error "No tables found after restore — restore may have failed"
        log_error "Dump is preserved at: $BACKUP_DIR/$BACKUP_FILE"
        log_error "To rollback: $0 --rollback"
        exit 1
    fi

    if [[ "$post_tables" -lt "$pre_tables" ]]; then
        log_warn "Table count decreased ($pre_tables → $post_tables) — verify manually"
    fi

    # ── Step 7: Run migrations and start app ───────────────────────────────
    log_step "Step 7/7: Running migrations and starting application"

    # Resolve IMAGE_TAG
    local images_dir="/opt/commune/images"
    if [[ -f "$images_dir/CURRENT_TAG" ]]; then
        export IMAGE_TAG="$(cat "$images_dir/CURRENT_TAG")"
    else
        export IMAGE_TAG="${IMAGE_TAG:-latest}"
    fi

    # Run migrations
    log_info "Running database migrations..."
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        run --rm migrate 2>&1 | tail -5 || true

    # Start Redis 8 (if it was also upgraded)
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d redis
    sleep 2

    # Start app services
    start_app_services

    # Wait for health
    log_info "Waiting for services to become healthy..."
    sleep 5

    local gw_health
    gw_health=$(docker exec commune-gateway wget -q --spider http://localhost:3000/health 2>&1 && echo "ok" || echo "fail")

    echo ""
    log_step "Upgrade Complete"
    echo ""
    log_info "PostgreSQL: 16 → $new_version"
    log_info "Gateway health: $gw_health"
    log_info "Backup preserved at: $BACKUP_DIR/$BACKUP_FILE"
    echo ""
    log_info "Post-upgrade checklist:"
    echo "  [ ] Verify the app works: https://communechat.space"
    echo "  [ ] Check logs: docker logs commune-gateway --tail 20"
    echo "  [ ] Run ANALYZE: docker exec $CONTAINER_NAME psql -U $PG_USER -d $PG_DB -c 'ANALYZE;'"
    echo "  [ ] After confirming everything works, you can delete the backup"
}

# =============================================================================
# ROLLBACK
# =============================================================================

do_rollback() {
    log_step "Rollback to PostgreSQL 16"
    load_env

    # Find most recent upgrade backup
    local latest_backup
    latest_backup=$(ls -t "$BACKUP_DIR"/commune_pg_upgrade_*.sql.gz 2>/dev/null | head -1)

    if [[ -z "$latest_backup" ]]; then
        log_error "No upgrade backup found in $BACKUP_DIR"
        log_info "If you have a backup elsewhere, use pre-migrate-backup.sh --restore <file>"
        exit 1
    fi

    log_warn "This will:"
    echo "  1. Stop all services"
    echo "  2. Remove the PostgreSQL 18 data volume"
    echo "  3. Revert docker-compose.prod.yml to postgres:16-alpine"
    echo "  4. Start PostgreSQL 16"
    echo "  5. Restore from: $latest_backup"
    echo "  6. Restart application services"
    echo ""
    read -r -p "Proceed with rollback? (type 'yes' to confirm): " confirm
    if [[ "$confirm" != "yes" ]]; then
        log_info "Rollback cancelled"
        exit 0
    fi

    # Stop everything
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        stop gateway media web postgres 2>/dev/null || true
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        rm -f postgres 2>/dev/null || true

    # Remove PG 18 volume
    docker volume rm "$VOLUME_NAME" 2>/dev/null || true

    # Revert compose file
    sed -i.bak 's|postgres:18-alpine|postgres:16-alpine|g' "$COMPOSE_FILE"
    sed -i 's|PostgreSQL 18|PostgreSQL 16|g' "$COMPOSE_FILE"
    sed -i 's|redis:8-alpine|redis:7-alpine|g' "$COMPOSE_FILE"
    sed -i 's|Redis 8|Redis 7|g' "$COMPOSE_FILE"
    rm -f "${COMPOSE_FILE}.bak"

    # Pull old image and start
    docker pull "$OLD_IMAGE" >/dev/null 2>&1
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d postgres

    # Wait for healthy
    if ! wait_for_postgres_ready 60; then
        log_error "PostgreSQL 16 failed to start after 60 seconds"
        exit 1
    fi
    log_info "PostgreSQL 16 is ready"

    # Restore
    log_info "Restoring from: $latest_backup"
    gunzip -c "$latest_backup" | docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres psql -U "$PG_USER" -d "$PG_DB" --quiet 2>&1 | grep -i "error" || true

    # Start app
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d redis
    sleep 2
    start_app_services

    log_info "Rollback complete — running PostgreSQL 16 with restored data"
}

# =============================================================================
# DRY RUN
# =============================================================================

do_dry_run() {
    preflight_checks
    echo ""
    log_info "Dry run complete — no changes made"
    log_info "Run without --dry-run to perform the upgrade"
}

# =============================================================================
# MAIN
# =============================================================================

case "${1:-}" in
    --dry-run)
        do_dry_run
        ;;
    --rollback)
        do_rollback
        ;;
    --help)
        echo "Usage: $0 [OPTION]"
        echo ""
        echo "Upgrades PostgreSQL from 16 to 18 using pg_dump/pg_restore."
        echo ""
        echo "Options:"
        echo "  (none)          Run the full upgrade (interactive, with confirmation)"
        echo "  --dry-run       Check prerequisites without making changes"
        echo "  --rollback      Revert to PostgreSQL 16 using the upgrade backup"
        echo "  --help          Show this help"
        echo ""
        echo "Environment variables:"
        echo "  BACKUP_DIR      Override backup directory (default: ./backups)"
        echo ""
        echo "Run on communechat.space via VPN:"
        echo "  ssh commune@10.253.47.1 -p 2222"
        echo "  cd /opt/commune"
        echo "  ./infrastructure/scripts/upgrade-postgres.sh --dry-run"
        echo "  ./infrastructure/scripts/upgrade-postgres.sh"
        ;;
    *)
        preflight_checks
        do_upgrade
        ;;
esac
