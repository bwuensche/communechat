#!/bin/bash
# =============================================================================
# Restore Database After Failed PostgreSQL Upgrade
# =============================================================================
# Restores the database from a pg_dump backup into a running PostgreSQL
# instance. Use this after a failed upgrade where the data wasn't restored
# (e.g., the upgrade-postgres.sh restore step failed due to PG not being
# fully initialized).
#
# This script is SAFE to run multiple times — it drops and recreates the
# public schema before restoring, so it won't create duplicates.
#
# Usage:
#   ./restore-after-upgrade.sh                         # Auto-find latest backup
#   ./restore-after-upgrade.sh /path/to/backup.sql.gz  # Use specific backup
#   ./restore-after-upgrade.sh --check                 # Only check DB state
#   ./restore-after-upgrade.sh --dry-run               # Show what would happen
#
# Run on communechat.space via VPN:
#   ssh commune@10.253.47.1 -p 2222
#   cd /opt/commune
#   ./infrastructure/scripts/restore-after-upgrade.sh --check
#   ./infrastructure/scripts/restore-after-upgrade.sh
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
BACKUP_DIR="$SCRIPT_DIR/backups"
CONTAINER_NAME="commune-postgres"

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
# HELPERS
# =============================================================================

load_env() {
    if [[ ! -f "$ENV_FILE" ]]; then
        log_error "Environment file not found: $ENV_FILE"
        log_error "Expected at: $ENV_FILE"
        exit 1
    fi
    PG_USER=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d'=' -f2)
    PG_DB=$(grep '^POSTGRES_DB=' "$ENV_FILE" | cut -d'=' -f2)

    if [[ -z "$PG_USER" || -z "$PG_DB" ]]; then
        log_error "Could not read POSTGRES_USER or POSTGRES_DB from $ENV_FILE"
        exit 1
    fi
}

# Run a query via docker compose exec (uses compose networking + env)
pg_exec() {
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres psql -U "$PG_USER" -d "$PG_DB" -tAc "$1" 2>/dev/null
}

# Run a query that returns a number, default to 0 on any failure
pg_count() {
    local result
    result=$(pg_exec "$1" 2>/dev/null) || true
    result="${result//[^0-9]/}"
    echo "${result:-0}"
}

wait_for_postgres() {
    local max_wait="${1:-60}"
    local waited=0
    while true; do
        local check
        check=$(pg_exec "SELECT 1;" 2>/dev/null) || true
        check="${check//[^0-9]/}"
        if [[ "$check" == "1" ]]; then
            return 0
        fi
        waited=$((waited + 1))
        if [[ $waited -ge $max_wait ]]; then
            return 1
        fi
        sleep 1
    done
}

find_latest_backup() {
    # Look for upgrade backups first, then pre-migrate backups
    local backup
    backup=$(ls -t "$BACKUP_DIR"/commune_pg_upgrade_*.sql.gz 2>/dev/null | head -1) || true
    if [[ -z "$backup" ]]; then
        backup=$(ls -t "$BACKUP_DIR"/commune_pre_migrate_*.sql.gz 2>/dev/null | head -1) || true
    fi
    echo "$backup"
}

# =============================================================================
# CHECK: Show current database state
# =============================================================================

do_check() {
    log_step "Database Health Check"
    load_env

    # Is postgres running?
    if ! docker container inspect -f '{{.State.Running}}' "$CONTAINER_NAME" 2>/dev/null | grep -q "true"; then
        log_error "PostgreSQL container ($CONTAINER_NAME) is not running"
        exit 1
    fi

    # Can we query it?
    if ! wait_for_postgres 10; then
        log_error "PostgreSQL is running but not accepting queries"
        exit 1
    fi

    local pg_version
    pg_version=$(pg_exec "SHOW server_version;" 2>/dev/null | sed 's/^[[:space:]]*//;s/[[:space:]]*$//') || true
    log_info "PostgreSQL version: ${pg_version:-unknown}"

    # Core table row counts
    echo ""
    log_info "Core table row counts:"

    local tables=(
        "actors"
        "user_credentials"
        "servers"
        "members"
        "channels"
        "messages"
        "roles"
        "categories"
        "dm_conversations"
        "dm_participants"
        "dm_messages"
        "files"
        "__drizzle_migrations"
    )

    local total=0
    local empty_critical=0
    for table in "${tables[@]}"; do
        local count
        count=$(pg_count "SELECT count(*) FROM \"$table\";" 2>/dev/null)
        local label
        if [[ "$count" -eq 0 ]]; then
            label="${RED}${count}${NC}"
            # Flag critical empty tables
            if [[ "$table" == "actors" || "$table" == "user_credentials" || "$table" == "__drizzle_migrations" ]]; then
                label="${RED}${count} ← EMPTY (critical)${NC}"
                empty_critical=$((empty_critical + 1))
            fi
        else
            label="${GREEN}${count}${NC}"
        fi
        printf "  %-30s %b\n" "$table" "$label"
        total=$((total + count))
    done

    echo ""
    log_info "Total rows across checked tables: $total"

    # Show available backups
    echo ""
    log_info "Available backups in $BACKUP_DIR:"
    if ls "$BACKUP_DIR"/commune_*.sql.gz 1>/dev/null 2>&1; then
        ls -lh "$BACKUP_DIR"/commune_*.sql.gz | awk '{print "  " $NF " (" $5 ")"}'
    else
        echo "  (none found)"
    fi

    # Diagnosis
    echo ""
    if [[ $empty_critical -gt 0 ]]; then
        log_error "Critical tables are empty — database needs to be restored"
        log_info "Run: $0  (to auto-find and restore latest backup)"
        log_info "  or: $0 /path/to/backup.sql.gz"
    elif [[ $total -eq 0 ]]; then
        log_warn "Database appears completely empty"
    else
        log_info "Database looks healthy"
    fi
}

# =============================================================================
# RESTORE
# =============================================================================

do_restore() {
    local backup_file="$1"
    local dry_run="$2"

    load_env

    # ── Find backup file ───────────────────────────────────────────────────
    if [[ -z "$backup_file" ]]; then
        backup_file=$(find_latest_backup)
        if [[ -z "$backup_file" ]]; then
            log_error "No backup file found in $BACKUP_DIR"
            log_error "Specify one explicitly: $0 /path/to/backup.sql.gz"
            exit 1
        fi
        log_info "Auto-selected backup: $backup_file"
    fi

    if [[ ! -f "$backup_file" ]]; then
        log_error "Backup file not found: $backup_file"
        exit 1
    fi

    # Verify it's a gzip file
    if ! file "$backup_file" | grep -qi "gzip"; then
        log_error "File does not appear to be gzip-compressed: $backup_file"
        exit 1
    fi

    local file_size
    file_size=$(ls -lh "$backup_file" | awk '{print $5}')
    local file_bytes
    file_bytes=$(stat -c%s "$backup_file" 2>/dev/null || stat -f%z "$backup_file" 2>/dev/null || echo "0")

    if [[ "$file_bytes" -lt 1000 ]]; then
        log_error "Backup file is suspiciously small (${file_bytes} bytes)"
        log_error "Inspect it: gunzip -c '$backup_file' | head -50"
        exit 1
    fi

    log_info "Backup file: $backup_file ($file_size)"

    # Peek inside to verify it's a valid SQL dump
    local first_line
    first_line=$(gunzip -c "$backup_file" 2>/dev/null | head -1) || true
    if [[ ! "$first_line" == *"PostgreSQL"* && ! "$first_line" == "--"* && ! "$first_line" == "SET"* ]]; then
        log_error "Backup does not look like a PostgreSQL dump"
        log_error "First line: $first_line"
        exit 1
    fi
    log_info "Backup format verified (valid SQL dump)"

    # ── Check postgres is ready ────────────────────────────────────────────
    log_step "Checking PostgreSQL"

    if ! docker container inspect -f '{{.State.Running}}' "$CONTAINER_NAME" 2>/dev/null | grep -q "true"; then
        log_error "PostgreSQL container ($CONTAINER_NAME) is not running"
        log_error "Start it: docker compose -f $COMPOSE_FILE --env-file $ENV_FILE up -d postgres"
        exit 1
    fi

    if ! wait_for_postgres 30; then
        log_error "PostgreSQL is not accepting queries"
        log_error "Check logs: docker logs $CONTAINER_NAME --tail 30"
        exit 1
    fi

    local pg_version
    pg_version=$(pg_exec "SHOW server_version;" 2>/dev/null | sed 's/^[[:space:]]*//;s/[[:space:]]*$//') || true
    log_info "PostgreSQL version: ${pg_version:-unknown}"

    # ── Show current state ─────────────────────────────────────────────────
    local current_actors current_creds current_messages current_migrations
    current_actors=$(pg_count "SELECT count(*) FROM actors;")
    current_creds=$(pg_count "SELECT count(*) FROM user_credentials;")
    current_messages=$(pg_count "SELECT count(*) FROM messages;")
    current_migrations=$(pg_count "SELECT count(*) FROM __drizzle_migrations;")

    echo ""
    log_info "Current database state:"
    log_info "  actors:              $current_actors"
    log_info "  user_credentials:    $current_creds"
    log_info "  messages:            $current_messages"
    log_info "  __drizzle_migrations: $current_migrations"

    # Count what's in the backup for comparison
    local backup_tables
    backup_tables=$(gunzip -c "$backup_file" 2>/dev/null | grep -c "^CREATE TABLE" || echo "0")
    local backup_copy_lines
    backup_copy_lines=$(gunzip -c "$backup_file" 2>/dev/null | grep -c "^COPY " || echo "0")
    log_info "Backup contains: ~${backup_tables} tables, ~${backup_copy_lines} COPY statements"

    # ── Dry run stops here ─────────────────────────────────────────────────
    if [[ "$dry_run" == "true" ]]; then
        echo ""
        log_info "Dry run — no changes made"
        log_info "Run without --dry-run to perform the restore"
        return 0
    fi

    # ── Confirm ────────────────────────────────────────────────────────────
    echo ""
    log_warn "This will:"
    echo "  1. Stop application services (gateway, media, web)"
    echo "  2. Drop and recreate the public schema (DELETE ALL DATA)"
    echo "  3. Restore from: $(basename "$backup_file")"
    echo "  4. Verify the restored data"
    echo "  5. Restart application services"
    echo ""

    if [[ $current_actors -gt 0 || $current_messages -gt 0 ]]; then
        log_warn "THE DATABASE IS NOT EMPTY — this will overwrite existing data"
        echo ""
    fi

    read -r -p "Type 'restore' to confirm: " confirm
    if [[ "$confirm" != "restore" ]]; then
        log_info "Restore cancelled"
        exit 0
    fi

    # ── Step 1: Stop app services ──────────────────────────────────────────
    log_step "Step 1/4: Stopping application services"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        stop gateway media web 2>/dev/null || true
    sleep 2
    log_info "Application services stopped"

    # ── Step 2: Drop and recreate public schema ────────────────────────────
    log_step "Step 2/4: Preparing clean database"

    # Drop all tables in public schema. Using DROP SCHEMA CASCADE is the
    # cleanest way — it removes all objects (tables, views, functions, etc.)
    # then we recreate the empty schema.
    log_info "Dropping public schema..."
    pg_exec "DROP SCHEMA public CASCADE;" >/dev/null 2>&1 || true
    pg_exec "CREATE SCHEMA public;" >/dev/null 2>&1 || true
    pg_exec "GRANT ALL ON SCHEMA public TO $PG_USER;" >/dev/null 2>&1 || true

    # Verify it's empty
    local tables_after_drop
    tables_after_drop=$(pg_count "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
    if [[ "$tables_after_drop" -ne 0 ]]; then
        log_error "Schema drop failed — $tables_after_drop tables remain"
        log_error "You may need to disconnect all clients first"
        exit 1
    fi
    log_info "Schema cleaned — 0 tables"

    # ── Step 3: Restore from backup ────────────────────────────────────────
    log_step "Step 3/4: Restoring database"
    log_info "Restoring from: $(basename "$backup_file")"
    log_info "This may take a moment for large databases..."

    # Restore with error output captured but not halting on individual errors
    # (some benign errors like "role already exists" are expected)
    local restore_errors
    restore_errors=$(gunzip -c "$backup_file" | docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
        exec -T postgres psql \
        -U "$PG_USER" \
        -d "$PG_DB" \
        --quiet \
        --single-transaction \
        2>&1) || true

    # Filter for real errors (ignore NOTICEs and benign messages)
    local real_errors
    real_errors=$(echo "$restore_errors" | grep -i "^ERROR:" | grep -vi "already exists\|duplicate key\|does not exist, skipping" || true)

    if [[ -n "$real_errors" ]]; then
        log_warn "Restore produced errors (may be benign):"
        echo "$real_errors" | head -10 | while IFS= read -r line; do
            echo "  $line"
        done
    fi

    # ── Step 4: Verify ─────────────────────────────────────────────────────
    log_step "Step 4/4: Verifying restore"

    # Wait a moment for any async operations
    sleep 1

    local post_actors post_creds post_messages post_servers post_migrations
    post_actors=$(pg_count "SELECT count(*) FROM actors;")
    post_creds=$(pg_count "SELECT count(*) FROM user_credentials;")
    post_messages=$(pg_count "SELECT count(*) FROM messages;")
    post_servers=$(pg_count "SELECT count(*) FROM servers;")
    post_migrations=$(pg_count "SELECT count(*) FROM __drizzle_migrations;")

    echo ""
    log_info "Restored data:"
    log_info "  actors:              $post_actors"
    log_info "  user_credentials:    $post_creds"
    log_info "  messages:            $post_messages"
    log_info "  servers:             $post_servers"
    log_info "  __drizzle_migrations: $post_migrations"

    # Critical verification
    local failed=0

    if [[ "$post_creds" -eq 0 ]]; then
        log_error "CRITICAL: user_credentials is empty — users cannot log in"
        failed=1
    fi

    if [[ "$post_actors" -eq 0 ]]; then
        log_error "CRITICAL: actors table is empty"
        failed=1
    fi

    if [[ "$post_migrations" -eq 0 ]]; then
        log_error "CRITICAL: __drizzle_migrations is empty — migrations will re-run and may corrupt data"
        failed=1
    fi

    if [[ $failed -eq 1 ]]; then
        echo ""
        log_error "Restore verification FAILED — critical tables are empty"
        log_error "Do NOT start the application in this state"
        log_error ""
        log_error "Debugging steps:"
        log_error "  1. Check the backup: gunzip -c '$backup_file' | head -100"
        log_error "  2. Check for errors: gunzip -c '$backup_file' | docker exec -i $CONTAINER_NAME psql -U $PG_USER -d $PG_DB 2>&1 | head -50"
        log_error "  3. Check PG logs: docker logs $CONTAINER_NAME --tail 30"
        exit 1
    fi

    # ── Restart services ───────────────────────────────────────────────────
    echo ""
    log_info "Restore verified successfully"
    log_info "Starting application services..."

    # Resolve IMAGE_TAG (same logic as deploy.sh)
    local images_dir="/opt/commune/images"
    if [[ -f "$images_dir/CURRENT_TAG" ]]; then
        export IMAGE_TAG="$(cat "$images_dir/CURRENT_TAG")"
    else
        export IMAGE_TAG="${IMAGE_TAG:-latest}"
    fi

    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d redis 2>/dev/null || true
    sleep 2
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d gateway media web

    log_info "Waiting for gateway health check..."
    sleep 5

    local gw_health
    gw_health=$(docker exec commune-gateway wget -q --spider http://localhost:3000/health 2>&1 && echo "ok" || echo "fail")

    echo ""
    log_step "Restore Complete"
    echo ""
    log_info "Gateway health: $gw_health"
    log_info "Users:    $post_actors"
    log_info "Messages: $post_messages"
    log_info "Servers:  $post_servers"
    echo ""
    log_info "Next steps:"
    echo "  [ ] Test login at https://communechat.space"
    echo "  [ ] Check gateway logs: docker logs commune-gateway --tail 20"
    echo "  [ ] Run ANALYZE for query planner: docker exec $CONTAINER_NAME psql -U $PG_USER -d $PG_DB -c 'ANALYZE;'"
}

# =============================================================================
# MAIN
# =============================================================================

case "${1:-}" in
    --check)
        do_check
        ;;
    --dry-run)
        do_restore "" "true"
        ;;
    --help|-h)
        echo "Usage: $0 [OPTION | BACKUP_FILE]"
        echo ""
        echo "Restore the database from a pg_dump backup after a failed upgrade."
        echo ""
        echo "Options:"
        echo "  (none)              Auto-find latest backup and restore (interactive)"
        echo "  /path/to/file.gz    Restore from a specific backup file"
        echo "  --check             Show current database state without changes"
        echo "  --dry-run           Show what would happen without restoring"
        echo "  --help              Show this help"
        echo ""
        echo "Examples:"
        echo "  $0 --check"
        echo "  $0"
        echo "  $0 ./backups/commune_pg_upgrade_20260315_190000.sql.gz"
        ;;
    -*)
        log_error "Unknown option: $1"
        echo "Run $0 --help for usage"
        exit 1
        ;;
    *)
        do_restore "${1:-}" "false"
        ;;
esac
