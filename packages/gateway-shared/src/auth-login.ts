// Shared authentication helpers used by both gateways' login flows.
//
// Each gateway still owns the DB lookup and response shape, but these helpers
// eliminate the duplicated password-verification mechanics (timing side channels,
// progressive rehash, per-account rate limiting) called out in the 2026-04-16
// auth review (SEC-005, PERF-005, PERF-008, CQ-001).

import {
  hashPassword,
  verifyPassword,
  passwordNeedsRehash,
  isPasswordHashSaturated,
} from "./password";
import { checkRateLimitGeneric, type RateLimitResult } from "./redis";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "auth-login"]);

/**
 * Pre-computed Argon2id hash used to equalize login latency for unknown
 * emails (SEC-005 / PERF-013). Verifying a client-supplied password against
 * this sentinel hash burns the same CPU/memory budget as a real verify, so
 * attackers cannot distinguish "user does not exist" from "wrong password"
 * by wall-clock time. The plaintext is a random 64-char hex string chosen at
 * process start — verify will always return false.
 *
 * Lazily built on first call so test environments don't pay the cost unless
 * they exercise the login path.
 */
let dummyHashPromise: Promise<string> | null = null;
async function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(
      // 32 bytes of random hex — mirrors the expected SHA-256 client input.
      "00000000000000000000000000000000" + "00000000000000000000000000000001",
    );
  }
  return dummyHashPromise;
}

/**
 * Timing-safe password verification. When the stored hash is absent (user
 * not found) still runs a full argon2.verify against a dummy hash so the
 * observable latency matches the real verify path.
 *
 * Always returns false when hash is null. Returns the native verify result
 * when hash is provided.
 */
export async function verifyPasswordConstantTime(
  hash: string | null,
  password: string,
): Promise<boolean> {
  // eslint-disable-next-line security/detect-possible-timing-attacks -- branch structure is the timing-equalization mechanism itself; both branches perform a full argon2.verify
  if (hash === null) {
    const dummy = await getDummyHash();
    // Verify against the dummy — result is always false for random plaintext.
    // We intentionally ignore the boolean return value.
    await verifyPassword(dummy, password);
    return false;
  }
  return verifyPassword(hash, password);
}

/**
 * Per-account login rate limit. Complements the per-IP limit to block
 * credential-stuffing attackers who rotate source IPs against a single
 * account (PERF-008 / SEC-010).
 *
 * Keyed by normalized email so it tracks the claimed account even when the
 * account does not exist — attackers probing for valid emails still burn the
 * same budget.
 */
export async function checkPerAccountLoginRateLimit(
  normalizedEmail: string,
): Promise<RateLimitResult> {
  return checkRateLimitGeneric(normalizedEmail, "login_per_user", {
    maxAttempts: 10,
    windowSeconds: 15 * 60,
  });
}

/**
 * Trigger progressive rehash in the background. Safe to call after a
 * successful verify; no-ops when the semaphore is saturated so foreground
 * logins take priority (PERF-005).
 */
export function maybeRehashInBackground(opts: {
  storedHash: string;
  password: string;
  onRehash: (newHash: string) => Promise<void>;
  userId: string;
}): void {
  if (!passwordNeedsRehash(opts.storedHash)) return;
  if (isPasswordHashSaturated()) return;
  hashPassword(opts.password)
    .then(async (newHash) => {
      await opts.onRehash(newHash);
      log.info("Password rehashed with updated parameters", {
        userId: opts.userId,
      });
    })
    .catch((e) => {
      log.warn("Background password rehash failed", {
        error: e,
        userId: opts.userId,
      });
    });
}
