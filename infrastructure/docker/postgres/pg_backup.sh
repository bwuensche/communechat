#!/bin/bash
# =============================================================================
# PostgreSQL Backup Script
# =============================================================================
# Creates encrypted backups of the PostgreSQL database.
#
# Features:
#   - Compressed SQL dump (gzip)
#   - Encrypted with age (if BACKUP_AGE_RECIPIENT set)
#   - Local retention management
#   - Optional upload to S3-compatible storage
#
# Usage:
#   ./pg_backup.sh                    # Run backup
#   ./pg_backup.sh --list             # List backups
#   ./pg_backup.sh --restore <file>   # Restore from backup
#
# Environment variables (set in .env.prod):
#   POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB
#   BACKUP_AGE_RECIPIENT (optional, for encryption)
#   S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY (optional, for S3 upload)
# =============================================================================

set -euo pipefail

# Configuration
BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_NAME="commune_${TIMESTAMP}"

# Ensure backup directory exists
mkdir -p "$BACKUP_DIR"

# =============================================================================
# FUNCTIONS
# =============================================================================

log_info() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] INFO: $1"; }
log_error() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] ERROR: $1" >&2; }

create_backup() {
    log_info "Starting backup: $BACKUP_NAME"

    local backup_file="${BACKUP_DIR}/${BACKUP_NAME}.sql.gz"
    local final_file="$backup_file"

    # Create compressed SQL dump
    log_info "Creating database dump..."
    PGPASSWORD="$POSTGRES_PASSWORD" pg_dump \
        -h "${PGHOST:-postgres}" \
        -U "$POSTGRES_USER" \
        -d "$POSTGRES_DB" \
        --format=plain \
        --no-owner \
        --no-privileges \
        | gzip > "$backup_file"

    local size=$(du -h "$backup_file" | cut -f1)
    log_info "Dump created: $size"

    # Encrypt if age recipient is configured
    if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
        log_info "Encrypting backup with age..."
        if command -v age &> /dev/null; then
            age -r "$BACKUP_AGE_RECIPIENT" -o "${backup_file}.age" "$backup_file"
            rm "$backup_file"
            final_file="${backup_file}.age"
            log_info "Backup encrypted"
        else
            log_error "age not found, skipping encryption"
        fi
    fi

    # Upload to S3 if configured
    if [[ -n "${S3_ENDPOINT:-}" ]] && [[ -n "${S3_ACCESS_KEY:-}" ]]; then
        upload_to_s3 "$final_file"
    fi

    log_info "Backup complete: $final_file"
}

upload_to_s3() {
    local file="$1"
    local bucket="${S3_BACKUP_BUCKET:-commune-backups}"

    log_info "Uploading to S3: $bucket"

    if command -v mc &> /dev/null; then
        # Configure S3-compatible client (mc)
        mc alias set backup "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" --api S3v4

        # Create bucket if not exists
        mc mb --ignore-existing "backup/$bucket"

        # Upload
        mc cp "$file" "backup/$bucket/postgres/"

        log_info "Uploaded to S3"
    else
        log_error "mc (S3 client) not found, skipping S3 upload"
    fi
}

cleanup_old_backups() {
    log_info "Cleaning up backups older than $RETENTION_DAYS days..."

    # Local cleanup
    find "$BACKUP_DIR" -name "commune_*.sql.gz*" -mtime "+$RETENTION_DAYS" -delete 2>/dev/null || true

    local count=$(find "$BACKUP_DIR" -name "commune_*.sql.gz*" | wc -l)
    log_info "Remaining local backups: $count"

    # S3 cleanup if configured
    if [[ -n "${S3_ENDPOINT:-}" ]] && command -v mc &> /dev/null; then
        mc rm --older-than "${RETENTION_DAYS}d" --recursive "backup/${S3_BACKUP_BUCKET:-commune-backups}/postgres/" 2>/dev/null || true
    fi
}

list_backups() {
    echo "Local backups in $BACKUP_DIR:"
    ls -lh "$BACKUP_DIR"/commune_*.sql.gz* 2>/dev/null || echo "  No backups found"

    if [[ -n "${S3_ENDPOINT:-}" ]] && command -v mc &> /dev/null; then
        echo ""
        echo "S3 backups:"
        mc ls "backup/${S3_BACKUP_BUCKET:-commune-backups}/postgres/" 2>/dev/null || echo "  No S3 backups found"
    fi
}

restore_backup() {
    local file="$1"

    if [[ ! -f "$file" ]]; then
        log_error "Backup file not found: $file"
        exit 1
    fi

    log_info "Restoring from: $file"

    # Decrypt if encrypted
    local restore_file="$file"
    if [[ "$file" == *.age ]]; then
        if [[ -z "${AGE_IDENTITY:-}" ]]; then
            log_error "AGE_IDENTITY environment variable required for decryption"
            exit 1
        fi
        log_info "Decrypting backup..."
        age -d -i "$AGE_IDENTITY" -o "${file%.age}" "$file"
        restore_file="${file%.age}"
    fi

    # Restore
    log_info "Restoring database..."
    gunzip -c "$restore_file" | PGPASSWORD="$POSTGRES_PASSWORD" psql \
        -h "${PGHOST:-postgres}" \
        -U "$POSTGRES_USER" \
        -d "$POSTGRES_DB"

    # Cleanup decrypted file
    if [[ "$file" == *.age ]]; then
        rm "$restore_file"
    fi

    log_info "Restore complete"
}

# =============================================================================
# MAIN
# =============================================================================

case "${1:-}" in
    --list)
        list_backups
        ;;
    --restore)
        if [[ -z "${2:-}" ]]; then
            log_error "Usage: $0 --restore <backup_file>"
            exit 1
        fi
        restore_backup "$2"
        ;;
    --cleanup)
        cleanup_old_backups
        ;;
    --help)
        echo "Usage: $0 [OPTION]"
        echo ""
        echo "Options:"
        echo "  (none)              Create backup"
        echo "  --list              List available backups"
        echo "  --restore <file>    Restore from backup file"
        echo "  --cleanup           Remove old backups"
        echo "  --help              Show this help"
        ;;
    *)
        create_backup
        cleanup_old_backups
        ;;
esac
