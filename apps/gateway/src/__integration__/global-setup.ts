// Global setup for integration tests
// Verifies test database and services are ready

import {
  createTestDatabase,
  truncateAllTables,
  closeTestDatabase,
} from "@commune/test-utils";

const GATEWAY_PORT = 3333;
const CHAT_PORT = 3334;

/**
 * Wait for a server to be ready by polling a health endpoint
 */
async function waitForServer(
  url: string,
  name: string,
  maxAttempts = 5,
  delayMs = 500,
): Promise<boolean> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        console.log(`${name} is ready`);
        return true;
      }
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

// Vitest global setup function
export async function setup(): Promise<void> {
  console.log("Setting up integration tests...");

  try {
    // 1. Create test database if it doesn't exist
    console.log("Creating test database...");
    await createTestDatabase();

    // 2. Truncate all tables for a clean slate
    console.log("Cleaning test database...");
    await truncateAllTables();

    // 3. Check if chat service is running
    console.log("Checking chat service...");
    const chatReady = await waitForServer(
      `http://localhost:${CHAT_PORT}/health`,
      "Chat service",
    );
    if (!chatReady) {
      throw new Error(
        `Chat service not running on port ${CHAT_PORT}.\n` +
          "Please start it with: DATABASE_URL=postgresql://commune:commune@127.0.0.1:5433/commune_test PORT=3334 pnpm --filter @commune/chat start",
      );
    }

    // 4. Check if gateway is running
    console.log("Checking gateway...");
    const gatewayReady = await waitForServer(
      `http://localhost:${GATEWAY_PORT}/health`,
      "Gateway",
    );
    if (!gatewayReady) {
      throw new Error(
        `Gateway not running on port ${GATEWAY_PORT}.\n` +
          "Please start it with: DATABASE_URL=postgresql://commune:commune@127.0.0.1:5433/commune_test PORT=3333 CHAT_SERVICE_URL=http://localhost:3334 pnpm --filter @commune/gateway start",
      );
    }

    console.log("Integration test setup complete");
  } catch (error) {
    console.error("Setup failed:", error);
    throw error;
  }
}

// Vitest global teardown function
export async function teardown(): Promise<void> {
  console.log("Tearing down integration tests...");

  try {
    // Close database connections
    await closeTestDatabase();
    console.log("Integration test teardown complete");
  } catch (error) {
    console.error("Teardown error:", error);
    throw error;
  }
}

// Export server URL for tests
export const TEST_SERVER_URL = `http://localhost:${GATEWAY_PORT}`;
