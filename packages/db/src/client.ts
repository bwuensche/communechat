// Database client using Drizzle ORM with postgres.js

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// Re-export commonly used drizzle-orm operators
export {
  eq,
  and,
  or,
  not,
  gt,
  gte,
  lt,
  lte,
  ne,
  desc,
  asc,
  inArray,
  notInArray,
  isNull,
  isNotNull,
  sql,
} from "drizzle-orm";

const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://commune:commune@127.0.0.1:5433/commune";

// Create postgres.js client
const queryClient = postgres(connectionString);

// Create Drizzle client with schema
export const db = drizzle(queryClient, { schema });

// Result type for operations that can fail
export type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };

// Helper to create success result
export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

// Helper to create error result
export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
