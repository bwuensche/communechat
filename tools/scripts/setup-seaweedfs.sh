#!/bin/bash
set -e

# SeaweedFS Bucket Setup Script
# Creates required S3 buckets for Commune platform

echo "Setting up SeaweedFS buckets..."

# Configuration from environment or defaults
S3_ENDPOINT="${S3_ENDPOINT:-http://localhost:8333}"
S3_ACCESS_KEY="${S3_ACCESS_KEY:-commune}"
S3_SECRET_KEY="${S3_SECRET_KEY:-commune123}"
BUCKET_FILES="${S3_BUCKET_FILES:-commune-files}"
BUCKET_AVATARS="${S3_BUCKET_AVATARS:-commune-avatars}"

# Check if SeaweedFS container is running
if ! docker ps | grep -q commune-seaweedfs; then
  echo "Error: SeaweedFS container (commune-seaweedfs) is not running"
  echo "  Please start it with: docker-compose up -d seaweedfs"
  exit 1
fi

echo "SeaweedFS container is running"

# Check if aws CLI is available
if ! command -v aws &> /dev/null; then
  echo "Error: AWS CLI is required but not installed"
  echo "  Install with: brew install awscli (macOS) or pip install awscli"
  exit 1
fi

# Create buckets using AWS CLI against SeaweedFS S3 endpoint
echo "Creating bucket: $BUCKET_FILES"
aws --endpoint-url "$S3_ENDPOINT" s3 mb "s3://$BUCKET_FILES" \
  --no-sign-request 2>/dev/null || \
aws --endpoint-url "$S3_ENDPOINT" s3 mb "s3://$BUCKET_FILES" 2>/dev/null || \
echo "  Bucket $BUCKET_FILES may already exist (OK)"

echo "Creating bucket: $BUCKET_AVATARS"
aws --endpoint-url "$S3_ENDPOINT" s3 mb "s3://$BUCKET_AVATARS" \
  --no-sign-request 2>/dev/null || \
aws --endpoint-url "$S3_ENDPOINT" s3 mb "s3://$BUCKET_AVATARS" 2>/dev/null || \
echo "  Bucket $BUCKET_AVATARS may already exist (OK)"

echo ""
echo "SeaweedFS setup complete!"
echo ""
echo "Buckets created:"
echo "  - $BUCKET_FILES (for file uploads)"
echo "  - $BUCKET_AVATARS (for server icons and user avatars)"
echo ""
echo "S3 API endpoint: $S3_ENDPOINT"
