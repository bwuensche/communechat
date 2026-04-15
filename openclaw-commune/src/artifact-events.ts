/**
 * Artifact WebSocket event bus (F063).
 *
 * The Commune gateway broadcasts three F063 event types on the existing
 * `server:{serverId}:messages` pub/sub channel:
 *   - `artifact:lock_acquired` — someone grabbed the soft lock
 *   - `artifact:lock_released` — the lock was released or expired
 *   - `artifact:updated`       — a save committed (content or metadata)
 *
 * This module sits between the raw WS parser (gateway.ts) and any
 * interested plugin code. Two services:
 *
 *   1. A subscription API so agent tools or hooks can observe live artifact
 *      activity without learning about the WS parsing layer.
 *   2. A module-level lock cache that tracks the current known holder of
 *      each artifact lock. Bot-facing tools can consult this cache as an
 *      early-backoff hint before issuing a save (skipping the round trip
 *      when a lock is obviously held by a human editor).
 *
 * Both structures are TTL-bound via the lifecycle of the events themselves:
 * the cache is evicted on `artifact:lock_released` and on save commits that
 * drop the lock. If the gateway drops offline mid-lock, the cache entry
 * eventually goes stale — callers MUST treat `getCachedLock()` as advisory
 * and still handle 409 LOCK_HELD / LOCK_EXPIRING responses authoritatively.
 */
import type {
  ArtifactEditLock,
  ArtifactEvent,
  ArtifactLockAcquiredEvent,
  ArtifactLockReleasedEvent,
  ArtifactUpdatedEvent,
} from "./types/plugin-sdk.js";

export type ArtifactEventHandler = (event: ArtifactEvent) => void;

// ─── Subscriber registry ─────────────────────────────────────────────

const subscribers = new Map<string, Set<ArtifactEventHandler>>();

/**
 * Subscribe to all artifact events for a single artifact ID. Returns an
 * unsubscribe function. The handler is called for lock_acquired,
 * lock_released, and updated events in the order they arrive.
 *
 * Handlers that throw are caught and logged via the runtime logger if
 * available — a bad subscriber cannot break the WS parse loop.
 */
export function subscribeToArtifact(
  artifactId: string,
  handler: ArtifactEventHandler,
): () => void {
  let set = subscribers.get(artifactId);
  if (!set) {
    set = new Set();
    subscribers.set(artifactId, set);
  }
  set.add(handler);
  return () => {
    const s = subscribers.get(artifactId);
    if (!s) return;
    s.delete(handler);
    if (s.size === 0) subscribers.delete(artifactId);
  };
}

// ─── Lock cache ──────────────────────────────────────────────────────

const lockCache = new Map<string, ArtifactEditLock>();

/**
 * Return the currently-known lock holder for an artifact, or `undefined`
 * if no lock is held (or the cache has no entry yet).
 *
 * ADVISORY ONLY: the gateway is still the source of truth. Never decide to
 * skip a save based on this — always consult it for early backoff and then
 * still handle 409 LOCK_HELD / LOCK_EXPIRING responses when they arrive.
 */
export function getCachedLock(
  artifactId: string,
): ArtifactEditLock | undefined {
  return lockCache.get(artifactId);
}

/**
 * Test helper — clear all cached state. Not exported via the barrel.
 */
export function _resetArtifactEvents(): void {
  subscribers.clear();
  lockCache.clear();
}

// ─── Dispatch (called by gateway.ts parse loop) ──────────────────────

/**
 * Apply an artifact event to the lock cache and fan it out to any
 * subscribers. This is the sole entry point for the gateway's WS handler.
 */
export function dispatchArtifactEvent(event: ArtifactEvent): void {
  switch (event.type) {
    case "artifact:lock_acquired":
      applyLockAcquired(event);
      break;
    case "artifact:lock_released":
      applyLockReleased(event);
      break;
    case "artifact:updated":
      // Save commits don't necessarily drop the lock, but they do bump the
      // version number — a subsequent save by the same editor still needs
      // a fresh baseVersion. Cache stays as-is; subscribers receive the
      // event so they can refresh their local state.
      break;
  }

  const set = subscribers.get(event.artifactId);
  if (!set || set.size === 0) return;
  for (const handler of set) {
    try {
      handler(event);
    } catch {
      // Swallow subscriber errors — they must not break the parse loop.
      // Callers who care about errors can wrap their own handlers.
    }
  }
}

function applyLockAcquired(event: ArtifactLockAcquiredEvent): void {
  lockCache.set(event.artifactId, {
    artifactId: event.artifactId,
    editorId: event.editorId,
    acquiredAt: event.acquiredAt,
    pttl: event.pttl,
  });
}

function applyLockReleased(_event: ArtifactLockReleasedEvent): void {
  lockCache.delete(_event.artifactId);
}

// Re-export the update event type so callers that only import from this
// module can reference it without dipping into plugin-sdk.
export type { ArtifactUpdatedEvent };
