// User factory for creating test users
// Creates users with properly hashed passwords for authentication testing

import { testDb } from "../db";
import { actors, userCredentials, type UserRecord } from "@commune/db";
import argon2 from "argon2";
import { createHash } from "crypto";

// Default test password (plaintext)
export const DEFAULT_TEST_PASSWORD = "TestPassword123!";

// Counter for unique usernames/emails
let userCounter = 0;

/**
 * Hash a password using the same double-hash scheme as the app:
 * 1. Client hashes with SHA-256 (simulated here)
 * 2. Server hashes with Argon2id
 */
export async function hashTestPassword(plaintext: string): Promise<string> {
  // Simulate client-side SHA-256 hash
  const sha256Hash = createHash("sha256").update(plaintext).digest("hex");

  // Server-side Argon2id hash (same as apps/gateway/src/lib/password.ts)
  return argon2.hash(sha256Hash, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 4,
  });
}

/**
 * Get the SHA-256 hash of a password (what the client sends to the server)
 */
export function getClientPasswordHash(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

export interface CreateTestUserOptions {
  email?: string;
  username?: string;
  displayName?: string;
  password?: string;
  emailVerified?: boolean;
  avatarUrl?: string | null;
  status?: string;
  customStatus?: string | null;
  actorType?: string;
}

/**
 * Create a test user in the database.
 * Inserts into `actors` and `userCredentials` separately.
 * Returns the created user record, email, and the plaintext password for login testing.
 */
export async function createTestUser(
  options: CreateTestUserOptions = {},
): Promise<{ user: UserRecord; email: string; password: string }> {
  userCounter++;

  const password = options.password ?? DEFAULT_TEST_PASSWORD;
  const passwordHash = await hashTestPassword(password);

  const email = (
    options.email ?? `testuser${userCounter}@test.commune.local`
  ).toLowerCase();
  const username = (options.username ?? `testuser${userCounter}`).toLowerCase();

  // 1. Insert actor record
  const [user] = await testDb
    .insert(actors)
    .values({
      username,
      displayName: options.displayName ?? username,
      avatarUrl: options.avatarUrl ?? null,
      status: options.status ?? "offline",
      customStatus: options.customStatus ?? null,
      actorType: options.actorType ?? "human",
    })
    .returning();

  if (!user) {
    throw new Error("Failed to create test user");
  }

  // 2. Insert credentials record
  await testDb.insert(userCredentials).values({
    actorId: user.id,
    email,
    passwordHash,
    emailVerified: options.emailVerified ?? true, // Default to verified for easier testing
  });

  return { user, email, password };
}

/**
 * Create multiple test users
 */
export async function createTestUsers(
  count: number,
  options: Omit<CreateTestUserOptions, "email" | "username"> = {},
): Promise<Array<{ user: UserRecord; email: string; password: string }>> {
  const results: Array<{ user: UserRecord; email: string; password: string }> =
    [];

  for (let i = 0; i < count; i++) {
    const result = await createTestUser(options);
    results.push(result);
  }

  return results;
}

/**
 * Reset the user counter (call between test suites if needed)
 */
export function resetUserCounter(): void {
  userCounter = 0;
}
