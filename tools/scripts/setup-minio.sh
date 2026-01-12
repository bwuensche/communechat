#!/bin/bash
set -e

# MinIO Bucket Setup Script
# Creates required S3 buckets for Commune platform

echo "🪣 Setting up MinIO buckets..."

# Configuration from environment or defaults
MINIO_ENDPOINT="${S3_ENDPOINT:-http://localhost:9000}"
MINIO_ACCESS_KEY="${S3_ACCESS_KEY:-commune}"
MINIO_SECRET_KEY="${S3_SECRET_KEY:-commune123}"
BUCKET_FILES="${S3_BUCKET_FILES:-commune-files}"
BUCKET_AVATARS="${S3_BUCKET_AVATARS:-commune-avatars}"

# Check if MinIO container is running
if ! docker ps | grep -q commune-minio; then
  echo "❌ Error: MinIO container (commune-minio) is not running"
  echo "   Please start it with: docker-compose up -d minio"
  exit 1
fi

echo "✓ MinIO container is running"

# Configure MinIO client alias
echo "Configuring MinIO client..."
docker exec commune-minio mc alias set local "$MINIO_ENDPOINT" "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY" > /dev/null

# Create buckets
echo "Creating bucket: $BUCKET_FILES"
docker exec commune-minio mc mb "local/$BUCKET_FILES" --ignore-existing

echo "Creating bucket: $BUCKET_AVATARS"
docker exec commune-minio mc mb "local/$BUCKET_AVATARS" --ignore-existing

# Set public read access
echo "Setting public read access on $BUCKET_FILES"
docker exec commune-minio mc anonymous set public "local/$BUCKET_FILES"

echo "Setting public read access on $BUCKET_AVATARS"
docker exec commune-minio mc anonymous set public "local/$BUCKET_AVATARS"

echo ""
echo "✅ MinIO setup complete!"
echo ""
echo "Buckets created:"
echo "  - $BUCKET_FILES (for file uploads)"
echo "  - $BUCKET_AVATARS (for server icons)"
echo ""
echo "Access MinIO console at: http://localhost:9001"
echo "  Username: $MINIO_ACCESS_KEY"
echo "  Password: $MINIO_SECRET_KEY"
