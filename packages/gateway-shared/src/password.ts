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
import type { MetricsSimpleCounter } from "./metrics";

const log = getLogger(["commune", "password"]);

/**
 * Current Argon2id parameters (RFC 9106 SECOND RECOMMENDED).
 * Exact match for Section 4: t=3 iterations, p=4 lanes, m=2^16 (64 MiB).
 * When these are changed, existing hashes will be transparently re-hashed
 * on next successful login via `passwordNeedsRehash()`.
 */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB — RFC 9106 m=2^16
  timeCost: 3, // RFC 9106 t=3
  parallelism: 4, // RFC 9106 p=4
} as const;

/**
 * Concurrency semaphore for Argon2 operations.
 *
 * Each hash/verify allocates memoryCost bytes (64 MiB). Without a limit, a
 * traffic spike or retry storm would balloon peak RSS quickly. The semaphore
 * caps peak Argon2 memory at MAX_CONCURRENT_HASHES * 64 MiB.
 *
 * Sizing rationale: production gateway runs in a 1 GiB / 1 CPU container.
 * Bun runtime + application + DB/Redis pools baseline ~250 MiB. Holding the
 * Argon2 budget to 128 MiB (2 hashes) keeps ~600 MiB headroom for WS buffers,
 * file uploads, and GC overhead. Throughput ceiling is ~4-5 logins/sec, which
 * comfortably covers expected peak with the per-account rate limit in place.
 */
const MAX_CONCURRENT_HASHES = 2;

/**
 * Maximum queued waiters. Once the queue is full, new hash/verify calls
 * reject immediately with a saturated error. Prevents HTTP connections from
 * piling up when Argon2 is slow and protects the event loop from a flood of
 * abandoned Promises.
 */
const MAX_QUEUE_DEPTH = 50;

/**
 * Timeout (ms) each waiter will sit in the queue before rejecting. Without
 * this, a hung native argon2 operation would deadlock all subsequent auth
 * requests forever.
 */
const QUEUE_WAIT_TIMEOUT_MS = 10_000;

export class PasswordHashSaturatedError extends Error {
  readonly code = "PASSWORD_HASH_SATURATED" as const;
  constructor(reason: "queue_full" | "queue_timeout") {
    super(
      reason === "queue_full"
        ? "Password hashing capacity saturated"
        : "Password hashing queue wait timed out",
    );
    this.name = "PasswordHashSaturatedError";
  }
}

interface Waiter {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let activeHashes = 0;
const waiters: Waiter[] = [];

// Optional observability hooks; wired up by gateway metrics at startup.
let metrics: {
  saturated: MetricsSimpleCounter | null;
  timedOut: MetricsSimpleCounter | null;
} = { saturated: null, timedOut: null };

export function setPasswordMetricsCounters(c: {
  saturated: MetricsSimpleCounter;
  timedOut: MetricsSimpleCounter;
}): void {
  metrics = c;
}

async function acquireSlot(): Promise<void> {
  if (activeHashes < MAX_CONCURRENT_HASHES) {
    activeHashes++;
    return;
  }
  if (waiters.length >= MAX_QUEUE_DEPTH) {
    metrics.saturated?.inc();
    log.warn("Password hashing queue saturated", {
      active: activeHashes,
      queueDepth: waiters.length,
    });
    throw new PasswordHashSaturatedError("queue_full");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      const idx = waiters.findIndex((w) => w.timer === timer);
      if (idx >= 0) waiters.splice(idx, 1);
      metrics.timedOut?.inc();
      log.warn("Password hashing queue wait timed out", {
        active: activeHashes,
        queueDepth: waiters.length,
      });
      reject(new PasswordHashSaturatedError("queue_timeout"));
    }, QUEUE_WAIT_TIMEOUT_MS);
    // Prevent the timer from keeping the event loop alive (e.g., in tests).
    if (typeof timer === "object" && timer !== null && "unref" in timer) {
      (timer as { unref: () => void }).unref();
    }
    waiters.push({ resolve, reject, timer });
  });
  // acquireSlot resolves *after* releaseSlot has already incremented
  // activeHashes on our behalf, so we do not increment here.
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) {
    clearTimeout(next.timer);
    // Ownership of the slot transfers directly to the next waiter without
    // decrementing activeHashes — this keeps the count accurate across the
    // handoff and means acquireSlot does not need to re-increment.
    next.resolve();
  } else {
    activeHashes--;
  }
}

async function withHashLimit<T>(fn: () => Promise<T>): Promise<T> {
  await acquireSlot();
  try {
    return await fn();
  } finally {
    releaseSlot();
  }
}

/**
 * True when the semaphore has no free slots and at least one waiter is queued.
 * Callers (e.g. progressive rehash) can use this to skip opportunistic work
 * under load and avoid evicting foreground logins from the queue.
 */
export function isPasswordHashSaturated(): boolean {
  return activeHashes >= MAX_CONCURRENT_HASHES && waiters.length > 0;
}

/**
 * Hash a password (SHA-256 hash from client) using Argon2id.
 * Concurrency-limited to prevent memory exhaustion under load.
 *
 * @param password - The SHA-256 hash from client (64 hex characters)
 * @returns Promise<string> - Argon2id hash for database storage
 * @throws {PasswordHashSaturatedError} when the queue is full or wait times out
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
 * @throws {PasswordHashSaturatedError} when the queue is full or wait times out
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
  getQueueDepth: () => waiters.length,
  MAX_CONCURRENT_HASHES,
  MAX_QUEUE_DEPTH,
  QUEUE_WAIT_TIMEOUT_MS,
};
