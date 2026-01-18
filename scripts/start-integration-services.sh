#!/bin/bash
# Start services for integration testing
# Run this script before running pnpm test:integration

set -e

# Test database configuration
export DATABASE_URL="postgresql://commune:commune@127.0.0.1:5433/commune_test"
export JWT_SECRET="test-jwt-secret-for-integration-tests"
export EMAIL_ENABLED="false"

echo "Starting services for integration tests..."
echo "Database: commune_test"
echo ""

# Start chat service in background
echo "Starting chat service on port 3334..."
PORT=3334 pnpm --filter @commune/chat start &
CHAT_PID=$!

# Wait for chat service to be ready
sleep 2

# Start gateway service in background
echo "Starting gateway on port 3333..."
PORT=3333 CHAT_SERVICE_URL="http://localhost:3334" ALLOWED_ORIGINS="http://localhost:3333" pnpm --filter @commune/gateway start &
GATEWAY_PID=$!

# Wait for gateway to be ready
sleep 2

echo ""
echo "Services started:"
echo "  - Chat service: http://localhost:3334 (PID: $CHAT_PID)"
echo "  - Gateway: http://localhost:3333 (PID: $GATEWAY_PID)"
echo ""
echo "Run integration tests with: pnpm test:integration"
echo "Press Ctrl+C to stop services"

# Wait for user to stop
wait
