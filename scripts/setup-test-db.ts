#!/usr/bin/env tsx

/**
 * Setup Test Database Script
 *
 * Creates the commune_test database and syncs the schema for integration tests.
 * This script should be run before running integration tests for the first time,
 * or after schema changes.
 *
 * Usage:
 *   pnpm db:test:setup
 *
 * What it does:
 *   1. Creates the commune_test database if it doesn't exist
 *   2. Runs drizzle-kit push to sync the schema to the test database
 *
 * Prerequisites:
 *   - PostgreSQL must be running (docker-compose up -d)
 *   - Default connection: postgresql://commune:commune@127.0.0.1:5433/commune_test
 */

import { execSync } from "child_process";
import postgres from "postgres";

const ADMIN_DATABASE_URL =
  "postgresql://commune:commune@127.0.0.1:5433/postgres";
const TEST_DATABASE_URL =
  "postgresql://commune:commune@127.0.0.1:5433/commune_test";

async function setupTestDatabase() {
  console.log("Setting up test database...\n");

  // 1. Create test database if it doesn't exist
  console.log("1. Creating commune_test database...");
  const adminClient = postgres(ADMIN_DATABASE_URL, { max: 1 });

  try {
    // Check if database exists
    const result = await adminClient`
      SELECT 1 FROM pg_database WHERE datname = 'commune_test'
    `;

    if (result.length === 0) {
      // Create the test database
      await adminClient.unsafe("CREATE DATABASE commune_test");
      console.log("   Created commune_test database");
    } else {
      console.log("   commune_test database already exists");
    }
  } catch (error) {
    console.error("Error creating test database:", error);
    throw error;
  } finally {
    await adminClient.end();
  }

  // 2. Push schema to test database using drizzle-kit
  console.log("\n2. Syncing schema with drizzle-kit push...");
  try {
    execSync(
      `DATABASE_URL="${TEST_DATABASE_URL}" pnpm --filter @commune/db push`,
      {
        stdio: "inherit",
        cwd: process.cwd(),
      },
    );
    console.log("   Schema synced successfully");
  } catch (error) {
    console.error("Error syncing schema:", error);
    throw error;
  }

  console.log("\n Test database setup complete!");
  console.log("You can now run integration tests with: pnpm test:integration");
}

setupTestDatabase()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Setup failed:", error);
    process.exit(1);
  });
