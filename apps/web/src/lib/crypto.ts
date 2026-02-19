/**
 * Cryptographic utilities for client-side password security
 *
 * SECURITY: This module implements the CLIENT-SIDE component of double-hash password security.
 *
 * Flow:
 * 1. Client hashes password with SHA-256 → sends hash to server
 * 2. Server hashes the client hash with Argon2id → stores result
 *
 * This ensures:
 * - Passwords never transmitted in plaintext (even with SSL offloading)
 * - Client hash alone cannot be used for authentication without server-side Argon2id layer
 * - Defense-in-depth security with two independent hashing layers
 */

/**
 * Hash a password using SHA-256 via Web Crypto API
 *
 * @param password - The plaintext password to hash
 * @returns Promise<string> - Hex-encoded SHA-256 hash (64 characters)
 *
 * @example
 * const hash = await hashPassword('mySecurePassword123');
 * // Returns: "2c26b46b68ffc68ff99b453c1d30413413422d706..." (64 hex chars)
 */
export async function hashPassword(password: string): Promise<string> {
  // Encode password string to UTF-8 bytes
  const encoder = new TextEncoder();
  const data = encoder.encode(password);

  // Hash with SHA-256 using Web Crypto API
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);

  // Convert ArrayBuffer to hex string
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return hashHex;
}

/**
 * Check if Web Crypto API is available in the current environment
 *
 * @returns boolean - True if crypto.subtle.digest is available
 *
 * @note
 * Web Crypto API requires a secure context (HTTPS or localhost).
 * Supported in all modern browsers since 2015.
 */
export function isCryptoAvailable(): boolean {
  return (
    typeof crypto !== "undefined" &&
    typeof crypto.subtle !== "undefined" &&
    typeof crypto.subtle.digest === "function"
  );
}
