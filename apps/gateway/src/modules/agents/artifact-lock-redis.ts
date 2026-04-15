// F063: Artifact edit lock — Redis Lua CAS primitives.
//
// Lock state is ephemeral, held in Redis under `artifact:{id}:lock` with a 60s TTL.
// All mutations use atomic Lua scripts so the save path, extend (heartbeat), and
// release paths can trust their CAS outcome without a second round-trip.
//
// See ARCH-003 / ARCH-005 for the design rationale.

import { getRedis } from "@commune/utils/redis";
import { getLogger } from "@commune/utils/logger";
import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";

const log = getLogger(["commune", "gateway", "agents", "artifact-lock"]);

let lockEventsCounter: MetricsCounter | null = null;
/** Inject the `artifact_lock_events_total` counter (F059 pattern). */
export function setArtifactLockMetrics(c: MetricsCounter): void {
  lockEventsCounter = c;
}

let lockDurationHistogram: MetricsHistogram | null = null;
/**
 * F063 hardening (L-001): inject the `artifact_lock_duration_seconds`
 * histogram. Observed at release time with the elapsed wall-clock duration
 * between acquire and release, so operators can see how long interactive
 * edits typically last and notice anomalies.
 */
export function setArtifactLockDurationMetrics(h: MetricsHistogram): void {
  lockDurationHistogram = h;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const ARTIFACT_LOCK_TTL_SECONDS = 60;

/** Redis key for the lock hash of a given artifact. */
export function lockKey(artifactId: string): string {
  return `artifact:${artifactId}:lock`;
}

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export interface ArtifactLockState {
  artifactId: string;
  editorId: string;
  acquiredAt: string; // ISO
  expiresAt: string; // ISO
}

export type LockAcquireOutcome =
  | { status: "acquired"; lock: ArtifactLockState }
  | { status: "refreshed"; lock: ArtifactLockState }
  | { status: "held"; holder: { editorId: string; expiresAt: string } };

export type LockReleaseOutcome =
  | { status: "released" }
  | { status: "not_held" } // no lock currently exists for this artifact
  | { status: "not_holder" }; // lock exists but belongs to someone else

export type LockExtendOutcome =
  | { status: "extended"; expiresAt: string }
  | { status: "not_held" }
  | { status: "not_holder" };

// ---------------------------------------------------------------------------
// Lua scripts
// ---------------------------------------------------------------------------

// Acquire (or refresh) a lock.
//
// KEYS[1] = lock hash key
// ARGV[1] = userId (caller)
// ARGV[2] = acquiredAt ISO (used only if we insert a fresh row)
// ARGV[3] = ttlSeconds
//
// Returns an array: [status, editorId, acquiredAt, expiresAtEpochMs]
//   status = "acquired" | "refreshed" | "held"
//
// Notes:
//   - If no lock exists, a fresh HSET is written with caller as holder.
//   - If the caller already holds the lock, TTL is refreshed but acquiredAt is preserved.
//   - If the lock is held by someone else, the existing holder is returned unchanged.
//
// We compute `expiresAt` in Lua using server TIME so the clock source is the
// Redis server (shared across gateway instances), not the caller's clock.
const ACQUIRE_LUA = `
local key = KEYS[1]
local callerId = ARGV[1]
local freshAcquiredAt = ARGV[2]
local ttl = tonumber(ARGV[3])

local time = redis.call('TIME')
local nowMs = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local expiresAtMs = nowMs + ttl * 1000

if redis.call('EXISTS', key) == 0 then
  redis.call('HSET', key, 'editorId', callerId, 'acquiredAt', freshAcquiredAt)
  redis.call('PEXPIRE', key, ttl * 1000)
  return {'acquired', callerId, freshAcquiredAt, tostring(expiresAtMs)}
end

local holder = redis.call('HGET', key, 'editorId')
if holder == callerId then
  redis.call('PEXPIRE', key, ttl * 1000)
  local acquiredAt = redis.call('HGET', key, 'acquiredAt') or freshAcquiredAt
  return {'refreshed', holder, acquiredAt, tostring(expiresAtMs)}
end

-- Held by someone else — compute their remaining expiry.
local pttl = redis.call('PTTL', key)
if pttl < 0 then pttl = 0 end
local heldExpiresMs = nowMs + pttl
local heldAcquiredAt = redis.call('HGET', key, 'acquiredAt') or ''
return {'held', holder, heldAcquiredAt, tostring(heldExpiresMs)}
`;

// Release the lock. Only the current holder may release.
//
// KEYS[1] = lock hash key
// ARGV[1] = callerId
//
// Returns an array: [status, acquiredAt]
//   status = "released" | "not_held" | "not_holder"
//   acquiredAt = ISO string when the lock was acquired (only meaningful on
//                "released"; empty string otherwise)
//
// Returning `acquiredAt` in the same call as DEL lets the caller compute the
// `artifact_lock_duration_seconds` histogram without a second Redis round
// trip (L-001 — F063 hardening).
const RELEASE_LUA = `
local key = KEYS[1]
local callerId = ARGV[1]

if redis.call('EXISTS', key) == 0 then
  return {'not_held', ''}
end

local holder = redis.call('HGET', key, 'editorId')
if holder ~= callerId then
  return {'not_holder', ''}
end

local acquiredAt = redis.call('HGET', key, 'acquiredAt') or ''
redis.call('DEL', key)
return {'released', acquiredAt}
`;

// Read-only lock inspection: holder + acquiredAt + remaining TTL in one
// round trip. Replaces three separate HGET/HGET/PTTL calls from the pre-
// F063-hardening implementation (boyscout: removes a hot-path latency tax
// on every save that peeks the lock).
//
// KEYS[1] = lock hash key
//
// Returns nil if no lock is held, else [editorId, acquiredAt, pttlMs].
const PEEK_LUA = `
local key = KEYS[1]
if redis.call('EXISTS', key) == 0 then
  return nil
end
local editorId = redis.call('HGET', key, 'editorId')
local acquiredAt = redis.call('HGET', key, 'acquiredAt') or ''
local pttl = redis.call('PTTL', key)
return {editorId, acquiredAt, tostring(pttl)}
`;

// Extend TTL on a lock. Only the current holder may extend. Used by the WS heartbeat
// path (and implicitly by the save path after the CAS — a successful save refreshes
// the lock so the editor doesn't lose it mid-save).
//
// KEYS[1] = lock hash key
// ARGV[1] = callerId
// ARGV[2] = ttlSeconds
//
// Returns: [status, expiresAtEpochMs]
//   status = "extended" | "not_held" | "not_holder"
const EXTEND_LUA = `
local key = KEYS[1]
local callerId = ARGV[1]
local ttl = tonumber(ARGV[2])

if redis.call('EXISTS', key) == 0 then
  return {'not_held', '0'}
end

local holder = redis.call('HGET', key, 'editorId')
if holder ~= callerId then
  return {'not_holder', '0'}
end

redis.call('PEXPIRE', key, ttl * 1000)
local time = redis.call('TIME')
local nowMs = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
return {'extended', tostring(nowMs + ttl * 1000)}
`;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Acquire (or refresh) the soft edit lock for an artifact.
 *
 * - If no one holds the lock → acquired, TTL set, returns the new lock state.
 * - If the caller already holds the lock → TTL refreshed, returns the refreshed state.
 * - If someone else holds the lock → returns `held` with the current holder's
 *   editorId and expiresAt.
 */
export async function acquireArtifactLock(
  artifactId: string,
  userId: string,
): Promise<LockAcquireOutcome> {
  const redis = getRedis();
  const key = lockKey(artifactId);
  const acquiredAtIso = new Date().toISOString();
  try {
    const result = (await redis.eval(
      ACQUIRE_LUA,
      1,
      key,
      userId,
      acquiredAtIso,
      String(ARTIFACT_LOCK_TTL_SECONDS),
    )) as [string, string, string, string];

    const status = result[0];
    const holderId = result[1];
    const acquiredAt = result[2];
    const expiresAtMs = Number(result[3]);
    const expiresAtIso = new Date(expiresAtMs).toISOString();

    if (status === "acquired" || status === "refreshed") {
      lockEventsCounter?.inc({ type: status });
      return {
        status: status as "acquired" | "refreshed",
        lock: {
          artifactId,
          editorId: holderId,
          acquiredAt,
          expiresAt: expiresAtIso,
        },
      };
    }

    lockEventsCounter?.inc({ type: "conflict" });
    return {
      status: "held",
      holder: {
        editorId: holderId,
        expiresAt: expiresAtIso,
      },
    };
  } catch (error) {
    log.error("Failed to acquire artifact lock", { error, artifactId, userId });
    throw error;
  }
}

/**
 * Release the soft edit lock. Only the current holder may release.
 * Non-holders receive `not_holder` — the route layer maps this to a generic 403
 * (H-003: do NOT leak the holder's identity).
 *
 * F063 hardening (L-001): on successful release, observes the lock hold
 * duration into the `artifact_lock_duration_seconds` histogram using the
 * `acquiredAt` returned by the Lua script.
 */
export async function releaseArtifactLock(
  artifactId: string,
  userId: string,
): Promise<LockReleaseOutcome> {
  const redis = getRedis();
  const key = lockKey(artifactId);
  try {
    const result = (await redis.eval(RELEASE_LUA, 1, key, userId)) as [
      string,
      string,
    ];
    const status = result[0];
    const acquiredAt = result[1];

    if (status === "released") {
      lockEventsCounter?.inc({ type: "released" });

      // Observe duration — computed from the Lua-returned acquiredAt so the
      // histogram uses the same clock source as the lock row itself (Redis
      // server TIME). A missing acquiredAt would skew the metric, so skip
      // the observe rather than emit a bogus value.
      if (acquiredAt) {
        const parsed = Date.parse(acquiredAt);
        if (!Number.isNaN(parsed)) {
          const durationSeconds = (Date.now() - parsed) / 1000;
          if (durationSeconds >= 0) {
            lockDurationHistogram?.observe(
              { type: "released" },
              durationSeconds,
            );
          }
        }
      }
      return { status: "released" };
    }
    if (status === "not_held") return { status: "not_held" };
    return { status: "not_holder" };
  } catch (error) {
    log.error("Failed to release artifact lock", { error, artifactId, userId });
    throw error;
  }
}

/**
 * Extend the TTL on a held lock. Used by the WS heartbeat path.
 * Only the current holder may extend.
 */
export async function extendArtifactLockTTL(
  artifactId: string,
  userId: string,
): Promise<LockExtendOutcome> {
  const redis = getRedis();
  const key = lockKey(artifactId);
  try {
    const result = (await redis.eval(
      EXTEND_LUA,
      1,
      key,
      userId,
      String(ARTIFACT_LOCK_TTL_SECONDS),
    )) as [string, string];

    if (result[0] === "extended") {
      lockEventsCounter?.inc({ type: "heartbeat_extended" });
      return {
        status: "extended",
        expiresAt: new Date(Number(result[1])).toISOString(),
      };
    }
    if (result[0] === "not_held") {
      lockEventsCounter?.inc({ type: "heartbeat_dropped" });
      return { status: "not_held" };
    }
    lockEventsCounter?.inc({ type: "heartbeat_dropped" });
    return { status: "not_holder" };
  } catch (error) {
    log.error("Failed to extend artifact lock", { error, artifactId, userId });
    throw error;
  }
}

/**
 * Peek at the current lock state (read-only, no TTL change).
 * Used by the save-path CAS to report a `LOCK_HELD` error with the holder's
 * identity without mutating Redis, and by the pre-tx `LOCK_EXPIRING` guard
 * in the save path to check remaining TTL. Returns `null` if no lock is held.
 *
 * F063 hardening: a single `PEEK_LUA` eval replaces the prior three-round-
 * trip implementation (2x HGET + PTTL). This cuts save-path Redis latency
 * on every edit that peeks the lock (which is every save).
 */
export async function peekArtifactLock(
  artifactId: string,
): Promise<ArtifactLockState | null> {
  const redis = getRedis();
  const key = lockKey(artifactId);
  try {
    const result = (await redis.eval(PEEK_LUA, 1, key)) as
      | [string, string, string]
      | null;
    if (!result) return null;

    const [editorId, acquiredAt, pttlStr] = result;
    const pttl = Number(pttlStr);
    const expiresAtMs = pttl > 0 ? Date.now() + pttl : Date.now();

    return {
      artifactId,
      editorId,
      acquiredAt: acquiredAt || new Date().toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  } catch (error) {
    log.error("Failed to peek artifact lock", { error, artifactId });
    return null;
  }
}
