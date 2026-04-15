// Client-side password hashing helper.
//
// The app uses a double-hash scheme for password handling:
//   1. The client (browser, test harness, CLI, ...) applies SHA-256 to the
//      plaintext before sending it over the wire. This keeps the raw plaintext
//      out of server logs and request mirroring.
//   2. The gateway applies Argon2id on top of that hash for storage.
//
// This file is the single source of truth for step (1) so that every caller
// (test-utils, commune-cli, future callers) agrees on the exact serialization
// the server's `/auth/register` and `/auth/login` routes expect.
//
// NOTE: this is NOT a security boundary — it is an interop contract. Anyone
// who can read the wire can observe the SHA-256 digest. The real password
// protection is the server-side Argon2id hash over this digest.

import { createHash } from "crypto";

/**
 * Compute the SHA-256 hex digest of a plaintext password, exactly as the
 * gateway's `/auth/register`, `/auth/login`, and `/dev/users` routes expect
 * it on the wire.
 *
 * @param plaintext - Raw user-entered password.
 * @returns 64-character lowercase hex string.
 */
export function getClientPasswordHash(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}
