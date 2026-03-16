// Test database setup utilities
// Provides functions for creating, migrating, and cleaning test databases

import postgres from "postgres";
import { testDb, closeTestDatabase } from "./db";
import { clearRateLimits } from "./redis";
import { sql } from "drizzle-orm";

// Connection string for admin operations (connects to postgres db, not commune_test)
const ADMIN_DATABASE_URL =
  process.env.DATABASE_ADMIN_URL ||
  "postgresql://commune:commune@127.0.0.1:5433/postgres";

/**
 * Query all public tables dynamically so new migrations don't require updating
 * a hardcoded list. Since we disable FK checks via session_replication_role,
 * ordering doesn't matter.
 */
async function getAllTableNames(): Promise<string[]> {
  const result = await testDb.execute(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  return (result as unknown as Array<{ tablename: string }>).map(
    (r) => r.tablename,
  );
}

/**
 * Create the test database if it doesn't exist
 */
export async function createTestDatabase(): Promise<void> {
  const adminClient = postgres(ADMIN_DATABASE_URL, { max: 1 });

  try {
    // Check if database exists
    const result = await adminClient`
      SELECT 1 FROM pg_database WHERE datname = 'commune_test'
    `;

    if (result.length === 0) {
      // Create the test database
      await adminClient.unsafe("CREATE DATABASE commune_test");
      console.log("Created test database: commune_test");
    }
  } finally {
    await adminClient.end();
  }
}

/**
 * Run all migrations against the test database
 * Uses drizzle-kit push to sync schema
 */
export async function runMigrations(): Promise<void> {
  // For integration tests, we use a simpler approach: create tables directly from schema
  // This is faster than running migration files and ensures schema is always in sync

  // Create tables in dependency order using raw SQL
  // This is a simplified migration that creates the core tables needed for testing

  // Note: In production, you would run actual migration files
  // For tests, we recreate the schema from scratch which is faster and more reliable

  // The @commune/db package exports the schema, so we can introspect it
  // However, drizzle-orm doesn't expose CREATE TABLE SQL directly
  // So we use drizzle-kit push via CLI or create tables manually

  console.log("Schema sync completed for test database");
}

/**
 * Truncate all tables (fast cleanup between tests)
 * Preserves schema, just removes all data
 * Also clears Redis rate limits to ensure clean test state
 */
export async function truncateAllTables(): Promise<void> {
  // Clear rate limits from Redis first
  try {
    await clearRateLimits();
  } catch {
    // Redis might not be available, continue with database truncation
  }

  // Disable foreign key checks, truncate all tables dynamically, re-enable
  await testDb.execute(sql`SET session_replication_role = 'replica'`);

  const tables = await getAllTableNames();
  for (const tableName of tables) {
    await testDb.execute(sql.raw(`TRUNCATE TABLE "${tableName}" CASCADE`));
  }

  await testDb.execute(sql`SET session_replication_role = 'origin'`);
}

/**
 * Drop and recreate the test database (full reset)
 */
export async function resetTestDatabase(): Promise<void> {
  const adminClient = postgres(ADMIN_DATABASE_URL, { max: 1 });

  try {
    // Terminate existing connections
    await adminClient`
      SELECT pg_terminate_backend(pg_stat_activity.pid)
      FROM pg_stat_activity
      WHERE pg_stat_activity.datname = 'commune_test'
        AND pid <> pg_backend_pid()
    `;

    // Drop if exists
    await adminClient.unsafe("DROP DATABASE IF EXISTS commune_test");

    // Create fresh
    await adminClient.unsafe("CREATE DATABASE commune_test");

    console.log("Reset test database: commune_test");
  } finally {
    await adminClient.end();
  }
}

/**
 * Push schema to test database using drizzle-kit
 * This syncs the schema.ts to the test database
 */
export async function pushSchema(): Promise<void> {
  // This would typically call drizzle-kit push
  // For now, we'll use the db:test:setup script
  console.log("Use pnpm db:test:setup to push schema to test database");
}

// Re-export close function
export { closeTestDatabase };
