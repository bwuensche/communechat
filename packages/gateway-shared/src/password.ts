/**
 * Password hashing utilities using Argon2
 *
 * SECURITY: This module implements the SERVER-SIDE component of double-hash password security.
 *
 * Double-Hash Architecture (ADR-006):
 * ──────────────────────────────────
 * 1. Client hashes password with SHA-256 → sends 64-char hex hash to server
 * 2. Server hashes the SHA-256 hash with Argon2id → stores result in database
 *
 * Security Benefits:
 * ─────────────────
 * • Passwords never transmitted in plaintext (even with SSL offloading)
 * • Client hash alone cannot be used for authentication without Argon2id layer
 * • Rainbow table attacks ineffective against Argon2id
 * • Defense-in-depth: Two independent security layers
 *
 * IMPORTANT: The "password" parameter in these functions refers to the SHA-256 hash
 * from the client (64 hex characters), NOT the original plaintext password.
 *
 * @see docs/adr/006-client-side-password-hashing.md for full security architecture
 */

import argon2 from "argon2";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "password"]);

/**
 * Current Argon2id parameters (RFC 9106 SECOND RECOMMENDED).
 * When these are changed, existing hashes will be transparently re-hashed
 * on next successful login via `passwordNeedsRehash()`.
 */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MB
  timeCost: 3,
  parallelism: 4,
} as const;

/**
 * Concurrency semaphore for Argon2 operations.
 * Each hash/verify allocates memoryCost bytes (64 MB). Without a limit,
 * concurrent logins can exhaust server memory (e.g., 20 concurrent = 1.28 GB).
 * The semaphore caps peak memory at MAX_CONCURRENT_HASHES * 64 MB.
 */
const MAX_CONCURRENT_HASHES = 4;
let activeHashes = 0;
const waiters: Array<() => void> = [];

async function withHashLimit<T>(fn: () => Promise<T>): Promise<T> {
  if (activeHashes >= MAX_CONCURRENT_HASHES) {
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  }
  activeHashes++;
  try {
    return await fn();
  } finally {
    activeHashes--;
    const next = waiters.shift();
    if (next) next();
  }
}

/**
 * Hash a password (SHA-256 hash from client) using Argon2id.
 * Concurrency-limited to prevent memory exhaustion under load.
 *
 * @param password - The SHA-256 hash from client (64 hex characters)
 * @returns Promise<string> - Argon2id hash for database storage
 */
export async function hashPassword(password: string): Promise<string> {
  return withHashLimit(() => argon2.hash(password, ARGON2_OPTIONS));
}

/**
 * Check whether a stored hash was produced with outdated parameters.
 * Used for progressive rehashing: if this returns true, the caller should
 * re-hash the password with the current ARGON2_OPTIONS after a successful verify.
 *
 * @param hash - The stored Argon2id hash from database
 * @returns boolean - True if the hash needs to be re-hashed
 */
export function passwordNeedsRehash(hash: string): boolean {
  return argon2.needsRehash(hash, ARGON2_OPTIONS);
}

/**
 * Verify a password (SHA-256 hash from client) against stored Argon2id hash.
 * Concurrency-limited to prevent memory exhaustion under load.
 *
 * Returns false (fail-closed) on any error, but logs the error for observability.
 *
 * @param hash - The stored Argon2id hash from database
 * @param password - The SHA-256 hash from client (64 hex characters)
 * @returns Promise<boolean> - True if password matches, false otherwise
 */
export async function verifyPassword(
  hash: string,
  password: string,
): Promise<boolean> {
  return withHashLimit(async () => {
    try {
      return await argon2.verify(hash, password);
    } catch (error) {
      log.warn("Password verification threw an exception", {
        errorName: error instanceof Error ? error.name : "unknown",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  });
}

// Exported for testing only
export const _testing = {
  getActiveHashes: () => activeHashes,
  MAX_CONCURRENT_HASHES,
};
