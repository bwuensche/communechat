// Test database client using Drizzle ORM with postgres.js
// Uses a separate test database (commune_test) to avoid affecting dev data

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@commune/db";

// Test database connection string - uses commune_test database
const TEST_DATABASE_URL =
  process.env.DATABASE_TEST_URL ||
  "postgresql://commune:commune@127.0.0.1:5433/commune_test";

// Create postgres.js client for test database
const testQueryClient = postgres(TEST_DATABASE_URL);

// Create Drizzle client with schema for test database
export const testDb = drizzle(testQueryClient, { schema });

// Export the raw postgres client for migrations and raw queries
export const testPostgresClient = testQueryClient;

// Get the test database URL
export function getTestDatabaseUrl(): string {
  return TEST_DATABASE_URL;
}

// Close the test database connection
export async function closeTestDatabase(): Promise<void> {
  await testQueryClient.end();
}
