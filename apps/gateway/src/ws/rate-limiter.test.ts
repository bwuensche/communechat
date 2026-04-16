// Per-user WebSocket rate limiter tests (F061 Task 7, WS-002 hardening)

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ServerWebSocket } from "bun";
import {
  checkRateLimit,
  applyRateLimit,
  isEphemeralMessageType,
  markConnectionClosed,
  sweepIdleRateLimiterState,
  startRateLimiterSweep,
  stopRateLimiterSweep,
  _resetRateLimiterStateForTests,
  SOFT_LIMIT_PER_SEC,
  HARD_LIMIT_PER_SEC,
  VIOLATION_CLOSE_THRESHOLD,
  POLICY_VIOLATION_CODE,
  IDLE_TTL_MS,
} from "./rate-limiter";

vi.mock("../platform/logger", () => ({
  wsLog: {
    debug: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

function makeFakeWs(): ServerWebSocket<unknown> {
  return {
    send: vi.fn(),
    close: vi.fn(),
  } as unknown as ServerWebSocket<unknown>;
}

beforeEach(() => {
  _resetRateLimiterStateForTests();
});

describe("isEphemeralMessageType", () => {
  it.each([
    ["typing:start", true],
    ["typing:stop", true],
    ["presence:online", true],
    ["presence:offline", true],
    ["presence:update", true],
    // ping is a keepalive, must not consume hard-bucket slots
    ["ping", true],
    // dm:typing mirrors typing:* semantics — must be soft, not hard
    ["dm:typing", true],
    ["message:send", false],
    ["reaction:add", false],
    ["thread:create", false],
    ["voice:join", false],
    ["dm:send", false],
  ])("%s → %s", (type, expected) => {
    expect(isEphemeralMessageType(type)).toBe(expected);
  });
});

describe("checkRateLimit — soft bucket", () => {
  it("allows messages under SOFT_LIMIT_PER_SEC", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      const decision = checkRateLimit(ws, "user-1", "typing:start", 1_000 + i);
      expect(decision.kind).toBe("allow");
    }
  });

  it("drops silently when SOFT_LIMIT_PER_SEC is exceeded in the window", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "typing:start", 1_000);
    }
    const decision = checkRateLimit(ws, "user-1", "typing:start", 1_000);
    expect(decision.kind).toBe("drop-silent");
  });

  it("recovers after the window passes", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "typing:start", 1_000);
    }
    // 2 seconds later — all prior timestamps should be cleaned up
    const decision = checkRateLimit(ws, "user-1", "typing:start", 3_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("checkRateLimit — hard bucket", () => {
  it("allows messages under HARD_LIMIT_PER_SEC", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      const decision = checkRateLimit(ws, "user-1", "message:send", 1_000 + i);
      expect(decision.kind).toBe("allow");
    }
  });

  it("rejects-with-error when the hard bucket is exceeded", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "message:send", 1_000);
    }
    const decision = checkRateLimit(ws, "user-1", "message:send", 1_000);
    expect(decision.kind).toBe("reject-with-error");
    if (decision.kind === "reject-with-error") {
      expect(decision.code).toBe("RATE_LIMITED");
    }
  });

  it("closes the connection after VIOLATION_CLOSE_THRESHOLD violations", () => {
    const ws = makeFakeWs();

    // Saturate the hard bucket first
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "message:send", 1_000);
    }

    // VIOLATION_CLOSE_THRESHOLD - 1 violations should still be reject-with-error
    let lastDecision;
    for (let i = 0; i < VIOLATION_CLOSE_THRESHOLD - 1; i++) {
      lastDecision = checkRateLimit(ws, "user-1", "message:send", 1_000);
      expect(lastDecision.kind).toBe("reject-with-error");
    }

    // The next (threshold-th) violation triggers close
    lastDecision = checkRateLimit(ws, "user-1", "message:send", 1_000);
    expect(lastDecision.kind).toBe("close");
    if (lastDecision.kind === "close") {
      expect(lastDecision.code).toBe(POLICY_VIOLATION_CODE);
    }
  });

  it("violation counter forgets violations outside the 30s window", () => {
    const ws = makeFakeWs();

    // Saturate + violate once at t=1000
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "message:send", 1_000);
    }
    checkRateLimit(ws, "user-1", "message:send", 1_000); // violation 1

    // 31 seconds later — that violation is forgotten
    // Need to saturate again though
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "message:send", 32_000);
    }
    const decision = checkRateLimit(ws, "user-1", "message:send", 32_000); // should only be violation 1
    expect(decision.kind).toBe("reject-with-error");
  });
});

describe("applyRateLimit", () => {
  it("returns true on allow", () => {
    const ws = makeFakeWs();
    const result = applyRateLimit(ws, "user-1", "message:send", 1_000);
    expect(result).toBe(true);
    expect(ws.send).not.toHaveBeenCalled();
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("returns false and does NOT send on silent drop", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      applyRateLimit(ws, "user-1", "typing:start", 1_000);
    }
    const result = applyRateLimit(ws, "user-1", "typing:start", 1_000);
    expect(result).toBe(false);
    expect(ws.send).not.toHaveBeenCalled();
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("returns false and sends an error frame on hard-bucket breach", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      applyRateLimit(ws, "user-1", "message:send", 1_000);
    }
    const result = applyRateLimit(ws, "user-1", "message:send", 1_000);
    expect(result).toBe(false);
    expect(ws.send).toHaveBeenCalledTimes(1);
    const sendMock = ws.send as ReturnType<typeof vi.fn>;
    const firstCall = sendMock.mock.calls[0];
    if (!firstCall) throw new Error("ws.send was not called");
    const sent = JSON.parse(firstCall[0] as string);
    expect(sent.type).toBe("error");
    expect(sent.code).toBe("RATE_LIMITED");
    expect(sent.originalType).toBe("message:send");
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("closes the connection with 1008 after sustained violations", () => {
    const ws = makeFakeWs();
    // Saturate + 5 violations
    for (let i = 0; i < HARD_LIMIT_PER_SEC + VIOLATION_CLOSE_THRESHOLD; i++) {
      applyRateLimit(ws, "user-1", "message:send", 1_000);
    }
    expect(ws.close).toHaveBeenCalledWith(
      POLICY_VIOLATION_CODE,
      "Rate limit policy violation",
    );
  });
});

describe("dm:typing soft-bucket behaviour", () => {
  it("dm:typing is dropped silently (soft bucket) not rejected with error", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "dm:typing", 1_000);
    }
    const decision = checkRateLimit(ws, "user-1", "dm:typing", 1_000);
    expect(decision.kind).toBe("drop-silent");
  });

  it("dm:typing saturation does not increment violation counter", () => {
    const ws = makeFakeWs();
    // Exhaust soft bucket many times — violation counter must stay at zero
    for (let i = 0; i < SOFT_LIMIT_PER_SEC + 10; i++) {
      checkRateLimit(ws, "user-1", "dm:typing", 1_000);
    }
    // Hard bucket should still allow a write
    const decision = checkRateLimit(ws, "user-1", "message:send", 1_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("markConnectionClosed", () => {
  it("drops all subsequent messages on the closed socket silently", () => {
    const ws = makeFakeWs();
    // Seed state via a normal check first, then close.
    checkRateLimit(ws, "user-1", "message:send", 1_000);
    markConnectionClosed(ws);
    const decision = checkRateLimit(ws, "user-1", "message:send", 1_500);
    expect(decision.kind).toBe("drop-silent");
  });

  it("marks a socket closed even with no prior rate-limit state", () => {
    const ws = makeFakeWs();
    expect(() => markConnectionClosed(ws)).not.toThrow();
    // Once closed, subsequent checks on that socket drop silently.
    const decision = checkRateLimit(ws, "user-1", "message:send", 1_000);
    expect(decision.kind).toBe("drop-silent");
  });

  it("does NOT affect a different (live) socket for the same user", () => {
    // Per-userId aggregation: closing one socket must not silence the user's
    // other live sockets — only the closed socket's tail-end traffic is
    // dropped. (Today there's only ever one socket per user, but this is
    // the contract relied on if/when single-connection-per-user is relaxed.)
    const wsA = makeFakeWs();
    const wsB = makeFakeWs();
    markConnectionClosed(wsA);
    const decision = checkRateLimit(wsB, "user-1", "message:send", 1_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("per-user isolation (was: per-connection isolation)", () => {
  it("one user's saturation does not affect another user", () => {
    const wsA = makeFakeWs();
    const wsB = makeFakeWs();

    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(wsA, "user-A", "message:send", 1_000);
    }
    const onA = checkRateLimit(wsA, "user-A", "message:send", 1_000);
    const onB = checkRateLimit(wsB, "user-B", "message:send", 1_000);

    expect(onA.kind).toBe("reject-with-error");
    expect(onB.kind).toBe("allow");
  });

  it("soft and hard buckets are independent for the same user", () => {
    const ws = makeFakeWs();
    // Saturate soft bucket
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "user-1", "typing:start", 1_000);
    }
    // Hard bucket still has headroom
    const decision = checkRateLimit(ws, "user-1", "message:send", 1_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("per-user aggregation across reconnects (WS-002)", () => {
  it("rate-limit budget persists across reconnects for the same userId", () => {
    // First connection — fill the hard bucket exactly.
    const wsA = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      const allowed = applyRateLimit(wsA, "user-X", "message:send", 1_000);
      expect(allowed).toBe(true);
    }

    // Connection drops.
    markConnectionClosed(wsA);

    // Same user reconnects with a brand-new socket inside the same window.
    // Pre-fix: per-socket WeakMap → wsB starts with a fresh budget → allowed.
    // Post-fix: per-userId Map → budget persists → rejected.
    const wsB = makeFakeWs();
    const result = applyRateLimit(wsB, "user-X", "message:send", 1_000);
    expect(result).toBe(false);
  });

  it("reconnect cannot reset the violation counter either", () => {
    // Saturate + accumulate VIOLATION_CLOSE_THRESHOLD - 1 violations on wsA.
    const wsA = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      applyRateLimit(wsA, "user-Y", "message:send", 1_000);
    }
    for (let i = 0; i < VIOLATION_CLOSE_THRESHOLD - 1; i++) {
      applyRateLimit(wsA, "user-Y", "message:send", 1_000);
    }
    markConnectionClosed(wsA);

    // Reconnect with wsB — the very next over-limit message should hit the
    // close threshold (violations carried over) instead of starting fresh.
    const wsB = makeFakeWs();
    // Fresh-budget assumption would let HARD_LIMIT_PER_SEC pass; here even
    // re-saturating does not matter because the violation counter is already
    // at threshold-1. Send one over-limit message.
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      // These are still within the 1s window of t=1000, so they're rejected.
      applyRateLimit(wsB, "user-Y", "message:send", 1_000);
    }
    // The next call should trip the close.
    applyRateLimit(wsB, "user-Y", "message:send", 1_000);
    expect(wsB.close).toHaveBeenCalledWith(
      POLICY_VIOLATION_CODE,
      "Rate limit policy violation",
    );
  });
});

describe("WS-002 regression: attack patterns", () => {
  it("sustained reconnect-loop does not bypass the per-user budget", () => {
    // Simulates an attacker who, instead of throttling, opens a fresh socket
    // every few messages to try to reset the bucket. Pre-fix: each socket
    // gets a fresh 10/s. Post-fix: budget is shared across the loop.
    const ATTEMPTS = 10; // 10 reconnects × 5 hits each = 50 attempted writes
    const HITS_PER_SOCKET = 5;
    let totalAllowed = 0;

    for (let r = 0; r < ATTEMPTS; r++) {
      const ws = makeFakeWs();
      for (let i = 0; i < HITS_PER_SOCKET; i++) {
        // All within the same 1-second window.
        if (applyRateLimit(ws, "attacker", "message:send", 1_000)) {
          totalAllowed++;
        }
      }
      markConnectionClosed(ws);
    }

    // Per-user budget caps acceptance at HARD_LIMIT_PER_SEC within the window,
    // regardless of how many sockets the attacker churned.
    expect(totalAllowed).toBe(HARD_LIMIT_PER_SEC);
  });

  it("two simultaneous sockets for the same userId share one budget (forward-compat)", () => {
    // Today the connection manager enforces single-connection-per-user, so
    // this scenario can't happen in production. But the rate-limiter is now
    // keyed on userId, so if/when multi-connection is ever enabled it must
    // aggregate across the user's sockets — not give each socket a fresh budget.
    const wsA = makeFakeWs();
    const wsB = makeFakeWs();

    // Half the budget on each socket, both within the same 1s window.
    const HALF = HARD_LIMIT_PER_SEC / 2;
    for (let i = 0; i < HALF; i++) {
      expect(applyRateLimit(wsA, "shared-user", "message:send", 1_000)).toBe(
        true,
      );
    }
    for (let i = 0; i < HALF; i++) {
      expect(applyRateLimit(wsB, "shared-user", "message:send", 1_000)).toBe(
        true,
      );
    }

    // The next message on EITHER socket exceeds the per-user budget.
    expect(applyRateLimit(wsA, "shared-user", "message:send", 1_000)).toBe(
      false,
    );
    expect(applyRateLimit(wsB, "shared-user", "message:send", 1_000)).toBe(
      false,
    );
  });

  it("a user who returns after TTL eviction starts with a fresh budget", () => {
    const ws1 = makeFakeWs();
    // Fill the bucket and abandon the connection at t=1000.
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws1, "returning-user", "message:send", 1_000);
    }
    expect(
      checkRateLimit(ws1, "returning-user", "message:send", 1_000).kind,
    ).toBe("reject-with-error");

    // No further events; sweep at t > IDLE_TTL_MS evicts the state.
    const sweepAt = 1_000 + IDLE_TTL_MS + 1;
    const evicted = sweepIdleRateLimiterState(sweepAt);
    expect(evicted).toBeGreaterThan(0);

    // User returns. First message gets a fresh allow.
    const ws2 = makeFakeWs();
    const decision = checkRateLimit(
      ws2,
      "returning-user",
      "message:send",
      sweepAt + 1,
    );
    expect(decision.kind).toBe("allow");
  });
});

describe("idle-state eviction (TTL sweep)", () => {
  it("evicts state for users whose last event is older than IDLE_TTL_MS", () => {
    const ws = makeFakeWs();
    // Seed state at t=1000 for two users.
    checkRateLimit(ws, "idle-user", "message:send", 1_000);
    checkRateLimit(ws, "active-user", "message:send", 1_000);

    // Bump active-user just before the cutoff.
    const sweepAt = 1_000 + IDLE_TTL_MS + 1;
    checkRateLimit(ws, "active-user", "message:send", sweepAt - 1);

    const evicted = sweepIdleRateLimiterState(sweepAt);
    expect(evicted).toBe(1);

    // active-user's counter is preserved (still has 2 hits in its window
    // — but they're outside the 1s window now, so a fresh check at sweepAt
    // is "allow"). The point of the test is the eviction count.
  });

  it("does not evict users with recent events", () => {
    const ws = makeFakeWs();
    checkRateLimit(ws, "user-1", "message:send", 1_000);
    const evicted = sweepIdleRateLimiterState(1_000 + IDLE_TTL_MS - 1);
    expect(evicted).toBe(0);
  });

  it("startRateLimiterSweep is idempotent and stopRateLimiterSweep clears the timer", () => {
    const t1 = startRateLimiterSweep();
    const t2 = startRateLimiterSweep();
    expect(t1).toBe(t2);
    stopRateLimiterSweep();
    // After stop, starting again gives a new timer.
    const t3 = startRateLimiterSweep();
    expect(t3).not.toBe(t1);
    stopRateLimiterSweep();
  });

  afterEach(() => {
    stopRateLimiterSweep();
  });
});
