/**
 * Per-user WebSocket rate limiter (F061 Task 7, hardened for WS-002).
 *
 * Defends against runaway agents / buggy clients that flood the WS with
 * messages. Two sliding-window buckets:
 *
 *   - **Soft** (ephemeral: `typing:*`, `presence:*`): 20/s. On breach the
 *     message is dropped silently and a debug log is emitted.
 *
 *   - **Hard** (everything else: message/reaction/pin/thread/voice/dm writes):
 *     10/s. On breach, an error frame is sent back to the client and the
 *     connection's violation counter is incremented. After 5 violations
 *     within 30 seconds the connection is closed with code 1008.
 *
 * State is keyed on **userId** (not the socket). This means the budget
 * survives reconnects — an attacker can't reset their counters by closing
 * and re-opening — and would aggregate across multiple sockets if the
 * single-connection-per-user policy in connection-manager is ever relaxed.
 *
 * Closed-socket tracking is separate: a `WeakSet<ServerWebSocket>` records
 * which specific socket(s) have had `markConnectionClosed` called, so any
 * messages buffered before the TCP FIN landed are dropped silently without
 * polluting the user's per-userId counters. The WeakSet auto-GCs when the
 * socket is collected.
 *
 * Thresholds live as exported constants near the top of this file.
 */

import type { ServerWebSocket } from "bun";
import { wsLog } from "../platform/logger";

// ─── Tunable thresholds ──────────────────────────────────────────────────

/** Soft bucket: ephemeral messages (typing/presence). Per user. */
export const SOFT_LIMIT_PER_SEC = 20;

/** Hard bucket: writes (message/reaction/pin/thread/voice/dm). Per user. */
export const HARD_LIMIT_PER_SEC = 10;

/** Rolling window size in milliseconds. */
export const WINDOW_MS = 1_000;

/** Number of hard-bucket violations within VIOLATION_WINDOW_MS that trigger a close. */
export const VIOLATION_CLOSE_THRESHOLD = 5;

/** Rolling window in which violations are counted for the close threshold. */
export const VIOLATION_WINDOW_MS = 30_000;

/** WebSocket close code for policy violation (IANA reserved — 1008). */
export const POLICY_VIOLATION_CODE = 1008;

/**
 * Idle TTL: per-user state is evicted if no events have arrived in this window.
 * Ensures the Map doesn't grow unbounded — at any moment it holds at most
 * `active users + recently-active users` entries.
 */
export const IDLE_TTL_MS = 5 * 60_000;

/** Sweep cadence for evicting idle state. */
export const SWEEP_INTERVAL_MS = 60_000;

// ─── Per-user state ──────────────────────────────────────────────────────

interface RateLimiterState {
  softTimestamps: number[];
  hardTimestamps: number[];
  violationTimestamps: number[];
  /** Last time any event was observed for this userId; drives idle eviction. */
  lastEventAt: number;
}

const state = new Map<string, RateLimiterState>();

/**
 * Sockets that have had `markConnectionClosed` called. Used to silently
 * drop messages that Bun delivers between `ws.close()` and the actual
 * socket teardown, without touching the user's persistent counters.
 *
 * WeakSet auto-GCs entries when the socket is collected.
 */
const closedSockets = new WeakSet<ServerWebSocket<unknown>>();

function getState(userId: string, now: number): RateLimiterState {
  let s = state.get(userId);
  if (!s) {
    s = {
      softTimestamps: [],
      hardTimestamps: [],
      violationTimestamps: [],
      lastEventAt: now,
    };
    state.set(userId, s);
  }
  s.lastEventAt = now;
  // Opportunistic cleanup of entries outside their respective windows.
  pruneBefore(s.softTimestamps, now - WINDOW_MS);
  pruneBefore(s.hardTimestamps, now - WINDOW_MS);
  pruneBefore(s.violationTimestamps, now - VIOLATION_WINDOW_MS);
  return s;
}

function pruneBefore(timestamps: number[], cutoff: number): void {
  while (timestamps.length > 0) {
    const first = timestamps[0];
    if (first === undefined || first >= cutoff) return;
    timestamps.shift();
  }
}

// ─── Bucket classification ───────────────────────────────────────────────

const EPHEMERAL_TYPE_PREFIXES = ["typing:", "presence:"] as const;

/**
 * Message types that are ephemeral by exact match (not prefix).
 * `ping` is a transport-level keepalive; `dm:typing` mirrors typing:* semantics
 * but lacks the "typing:" prefix.
 */
// F066: whiteboard awareness (cursors / selection) is best-effort and ought
// to be soft-bucketed alongside typing/presence. Whiteboard ops (`wb_op`)
// stay in the hard bucket — they carry CRDT updates that change persistent
// state. Operators who need a per-user-per-artifact wb_ops sub-bucket can
// add one in a follow-up; for v1 the hard bucket's 10/s cap throttles
// large-volume mutations and the violation-escalation path closes the
// connection on sustained abuse.
const EPHEMERAL_EXACT_TYPES = new Set([
  "ping",
  "dm:typing",
  "artifact:wb_awareness",
]);

/**
 * Returns true if the message type is considered "soft" (ephemeral).
 * Soft messages are rate-limited with a looser 20/s bucket and dropped
 * silently on breach instead of surfacing an error to the client.
 */
export function isEphemeralMessageType(type: string): boolean {
  if (EPHEMERAL_EXACT_TYPES.has(type)) return true;
  for (const prefix of EPHEMERAL_TYPE_PREFIXES) {
    if (type.startsWith(prefix)) return true;
  }
  return false;
}

// ─── Decision types ──────────────────────────────────────────────────────

export type RateLimitDecision =
  /** Message is allowed through. */
  | { kind: "allow" }
  /** Soft bucket exceeded: drop the message silently, no client feedback. */
  | { kind: "drop-silent"; reason: string }
  /** Hard bucket exceeded: send error frame, increment violations. */
  | { kind: "reject-with-error"; code: "RATE_LIMITED"; message: string }
  /** Hard bucket violations exceeded the close threshold: close connection. */
  | { kind: "close"; code: number; reason: string };

/**
 * Run the rate-limit check for an incoming WebSocket message. Does NOT send
 * anything on the socket — returns a decision the caller must act on.
 *
 * @param ws     The Bun WebSocket instance (only consulted for closed-socket bookkeeping)
 * @param userId The authenticated user's id — primary state key, persists across reconnects
 * @param type   The validated `type` field of the incoming message
 * @param now    Current timestamp (ms). Defaults to `Date.now()`. Parameter exists for test determinism.
 */
export function checkRateLimit(
  ws: ServerWebSocket<unknown>,
  userId: string,
  type: string,
  now: number = Date.now(),
): RateLimitDecision {
  if (closedSockets.has(ws)) {
    return { kind: "drop-silent", reason: "connection already closed" };
  }

  const s = getState(userId, now);

  if (isEphemeralMessageType(type)) {
    if (s.softTimestamps.length >= SOFT_LIMIT_PER_SEC) {
      return { kind: "drop-silent", reason: "soft" };
    }
    s.softTimestamps.push(now);
    return { kind: "allow" };
  }

  // Hard bucket
  if (s.hardTimestamps.length >= HARD_LIMIT_PER_SEC) {
    s.violationTimestamps.push(now);
    if (s.violationTimestamps.length >= VIOLATION_CLOSE_THRESHOLD) {
      return {
        kind: "close",
        code: POLICY_VIOLATION_CODE,
        reason: `rate-limit violations exceeded: ${s.violationTimestamps.length} in ${VIOLATION_WINDOW_MS}ms`,
      };
    }
    return {
      kind: "reject-with-error",
      code: "RATE_LIMITED",
      message: `Rate limit exceeded (${HARD_LIMIT_PER_SEC} msg/s). Slow down.`,
    };
  }
  s.hardTimestamps.push(now);
  return { kind: "allow" };
}

/**
 * Apply a rate-limit decision to the given WebSocket. Returns `true` if the
 * caller should proceed with dispatching the message, `false` if it should
 * return early.
 *
 * Kept as a thin wrapper around `checkRateLimit` so tests can assert on the
 * decision directly without needing to mock the WebSocket send/close methods.
 */
export function applyRateLimit(
  ws: ServerWebSocket<unknown>,
  userId: string,
  type: string,
  now: number = Date.now(),
): boolean {
  const decision = checkRateLimit(ws, userId, type, now);

  switch (decision.kind) {
    case "allow":
      return true;

    case "drop-silent":
      wsLog.debug("Soft-bucket drop", { userId, type });
      return false;

    case "reject-with-error":
      ws.send(
        JSON.stringify({
          type: "error",
          code: decision.code,
          message: decision.message,
          originalType: type,
        }),
      );
      wsLog.warn("WebSocket rate limit violation", {
        userId,
        type,
        limit: HARD_LIMIT_PER_SEC,
      });
      return false;

    case "close":
      wsLog.warn("Closing WebSocket due to sustained rate-limit violations", {
        userId,
        type,
        reason: decision.reason,
      });
      ws.close(decision.code, "Rate limit policy violation");
      return false;
  }
}

/**
 * Mark a connection as closed so any buffered messages that arrive after
 * `ws.close()` is called are silently dropped. Tracked separately from the
 * per-userId counters so a reconnect can resume cleanly while the old
 * socket's tail-end traffic is ignored.
 *
 * Call this from the WebSocket `close` lifecycle handler.
 */
export function markConnectionClosed(ws: ServerWebSocket<unknown>): void {
  closedSockets.add(ws);
}

// ─── Idle-state eviction ─────────────────────────────────────────────────

/**
 * Sweep the state map and drop entries whose last event is older than
 * IDLE_TTL_MS. Bounded work — iterates at most `state.size` entries.
 *
 * Exported for tests; the production sweep runs on a setInterval started by
 * `startRateLimiterSweep()`.
 */
export function sweepIdleRateLimiterState(now: number = Date.now()): number {
  const cutoff = now - IDLE_TTL_MS;
  let evicted = 0;
  for (const [userId, s] of state) {
    if (s.lastEventAt < cutoff) {
      state.delete(userId);
      evicted++;
    }
  }
  return evicted;
}

let sweepTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the periodic sweep that evicts idle per-user state. Idempotent:
 * safe to call multiple times. Returns the timer for explicit lifecycle
 * management (e.g., gateway shutdown).
 */
export function startRateLimiterSweep(): ReturnType<typeof setInterval> {
  if (sweepTimer) return sweepTimer;
  sweepTimer = setInterval(() => {
    const evicted = sweepIdleRateLimiterState();
    if (evicted > 0) {
      wsLog.debug("Rate-limiter idle sweep evicted entries", { evicted });
    }
  }, SWEEP_INTERVAL_MS);
  // Don't keep the event loop alive just for this sweep.
  if (typeof sweepTimer.unref === "function") sweepTimer.unref();
  return sweepTimer;
}

/**
 * Stop the periodic sweep. Used by tests and graceful shutdown.
 */
export function stopRateLimiterSweep(): void {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
}

/**
 * Test-only hook to reset all rate-limiter state between cases.
 */
export function _resetRateLimiterStateForTests(): void {
  state.clear();
  stopRateLimiterSweep();
}
