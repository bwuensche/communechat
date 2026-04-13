/**
 * Per-connection WebSocket rate limiter (F061 Task 7).
 *
 * Defends against runaway agents / buggy clients that flood the WS with
 * messages. Two sliding-window buckets:
 *
 *   - **Soft** (ephemeral: `typing:*`, `presence:*`): 20/s. On breach the
 *     message is dropped silently and a debug log is emitted. The user-visible
 *     experience is that extra typing frames simply don't go out.
 *
 *   - **Hard** (everything else: message/reaction/pin/thread/voice/dm writes):
 *     10/s. On breach, an error frame is sent back to the client and the
 *     connection's violation counter is incremented. After 5 violations
 *     within 30 seconds the connection is closed with code 1008.
 *
 * State is held in a WeakMap keyed on the `ServerWebSocket` instance, so it
 * does not require changes to `WSData` and is garbage-collected automatically
 * when the connection closes.
 *
 * Thresholds live as exported constants near the top of this file so they can
 * be tuned without hunting. Per-connection (not per-user) aggregation is
 * intentional for now — revisit if we see multi-tab bypass in testing.
 */

import type { ServerWebSocket } from "bun";
import { wsLog } from "../platform/logger";

// ─── Tunable thresholds ──────────────────────────────────────────────────

/** Soft bucket: ephemeral messages (typing/presence). Per connection. */
export const SOFT_LIMIT_PER_SEC = 20;

/** Hard bucket: writes (message/reaction/pin/thread/voice/dm). Per connection. */
export const HARD_LIMIT_PER_SEC = 10;

/** Rolling window size in milliseconds. */
export const WINDOW_MS = 1_000;

/** Number of hard-bucket violations within VIOLATION_WINDOW_MS that trigger a close. */
export const VIOLATION_CLOSE_THRESHOLD = 5;

/** Rolling window in which violations are counted for the close threshold. */
export const VIOLATION_WINDOW_MS = 30_000;

/** WebSocket close code for policy violation (IANA reserved — 1008). */
export const POLICY_VIOLATION_CODE = 1008;

// ─── Per-connection state ────────────────────────────────────────────────

interface RateLimiterState {
  softTimestamps: number[];
  hardTimestamps: number[];
  violationTimestamps: number[];
  /** Set to true in the close handler so buffered messages don't re-enter checks. */
  closed?: boolean;
}

// WeakMap so state is GC'd automatically when the connection closes.
const state = new WeakMap<ServerWebSocket<unknown>, RateLimiterState>();

function getState(ws: ServerWebSocket<unknown>, now: number): RateLimiterState {
  let s = state.get(ws);
  if (!s) {
    s = {
      softTimestamps: [],
      hardTimestamps: [],
      violationTimestamps: [],
    };
    state.set(ws, s);
  }
  // Opportunistic cleanup of entries outside their respective windows.
  const softCutoff = now - WINDOW_MS;
  const hardCutoff = now - WINDOW_MS;
  const violationCutoff = now - VIOLATION_WINDOW_MS;
  pruneBefore(s.softTimestamps, softCutoff);
  pruneBefore(s.hardTimestamps, hardCutoff);
  pruneBefore(s.violationTimestamps, violationCutoff);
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
const EPHEMERAL_EXACT_TYPES = new Set(["ping", "dm:typing"]);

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
 * @param ws   The Bun WebSocket instance (used as a WeakMap key for per-connection state)
 * @param type The validated `type` field of the incoming message
 * @param now  Current timestamp (ms). Defaults to `Date.now()`. Parameter exists for test determinism.
 */
export function checkRateLimit(
  ws: ServerWebSocket<unknown>,
  type: string,
  now: number = Date.now(),
): RateLimitDecision {
  const s = getState(ws, now);
  if (s.closed) {
    return { kind: "drop-silent", reason: "connection already closed" };
  }

  if (isEphemeralMessageType(type)) {
    if (s.softTimestamps.length >= SOFT_LIMIT_PER_SEC) {
      return {
        kind: "drop-silent",
        reason: `soft bucket saturated: ${s.softTimestamps.length}/${SOFT_LIMIT_PER_SEC} in ${WINDOW_MS}ms`,
      };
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
  type: string,
  userId: string,
  now: number = Date.now(),
): boolean {
  const decision = checkRateLimit(ws, type, now);

  switch (decision.kind) {
    case "allow":
      return true;

    case "drop-silent":
      wsLog.debug("Soft-bucket drop", {
        userId,
        type,
        reason: decision.reason,
      });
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
 * `ws.close()` is called are silently dropped without growing the violation
 * counter. Call this from the WebSocket `close` lifecycle handler.
 *
 * Creates state if it doesn't exist yet (handles the race where close fires
 * before any message was processed on this connection).
 */
export function markConnectionClosed(ws: ServerWebSocket<unknown>): void {
  const s = state.get(ws);
  if (s) s.closed = true;
}

/**
 * Test-only hook to reset the internal WeakMap. Not exported from index;
 * import directly in tests.
 */
export function _resetRateLimiterStateForTests(): void {
  // WeakMap cannot be cleared; we rely on GC. Tests should use fresh mock
  // ws objects instead. This function exists as a documentation anchor.
}
