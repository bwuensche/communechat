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

/**
 * Hash a password (SHA-256 hash from client) using Argon2id
 *
 * @param password - The SHA-256 hash from client (64 hex characters)
 * @returns Promise<string> - Argon2id hash for database storage
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 4,
  });
}

/**
 * Verify a password (SHA-256 hash from client) against stored Argon2id hash
 *
 * @param hash - The stored Argon2id hash from database
 * @param password - The SHA-256 hash from client (64 hex characters)
 * @returns Promise<boolean> - True if password matches, false otherwise
 */
export async function verifyPassword(
  hash: string,
  password: string,
): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
