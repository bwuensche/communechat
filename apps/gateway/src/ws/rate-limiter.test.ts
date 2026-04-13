// Per-connection WebSocket rate limiter tests (F061 Task 7)

import { describe, it, expect, vi } from "vitest";
import type { ServerWebSocket } from "bun";
import {
  checkRateLimit,
  applyRateLimit,
  isEphemeralMessageType,
  markConnectionClosed,
  SOFT_LIMIT_PER_SEC,
  HARD_LIMIT_PER_SEC,
  VIOLATION_CLOSE_THRESHOLD,
  POLICY_VIOLATION_CODE,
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
      const decision = checkRateLimit(ws, "typing:start", 1_000 + i);
      expect(decision.kind).toBe("allow");
    }
  });

  it("drops silently when SOFT_LIMIT_PER_SEC is exceeded in the window", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "typing:start", 1_000);
    }
    const decision = checkRateLimit(ws, "typing:start", 1_000);
    expect(decision.kind).toBe("drop-silent");
  });

  it("recovers after the window passes", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "typing:start", 1_000);
    }
    // 2 seconds later — all prior timestamps should be cleaned up
    const decision = checkRateLimit(ws, "typing:start", 3_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("checkRateLimit — hard bucket", () => {
  it("allows messages under HARD_LIMIT_PER_SEC", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      const decision = checkRateLimit(ws, "message:send", 1_000 + i);
      expect(decision.kind).toBe("allow");
    }
  });

  it("rejects-with-error when the hard bucket is exceeded", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "message:send", 1_000);
    }
    const decision = checkRateLimit(ws, "message:send", 1_000);
    expect(decision.kind).toBe("reject-with-error");
    if (decision.kind === "reject-with-error") {
      expect(decision.code).toBe("RATE_LIMITED");
    }
  });

  it("closes the connection after VIOLATION_CLOSE_THRESHOLD violations", () => {
    const ws = makeFakeWs();

    // Saturate the hard bucket first
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "message:send", 1_000);
    }

    // VIOLATION_CLOSE_THRESHOLD - 1 violations should still be reject-with-error
    let lastDecision;
    for (let i = 0; i < VIOLATION_CLOSE_THRESHOLD - 1; i++) {
      lastDecision = checkRateLimit(ws, "message:send", 1_000);
      expect(lastDecision.kind).toBe("reject-with-error");
    }

    // The next (threshold-th) violation triggers close
    lastDecision = checkRateLimit(ws, "message:send", 1_000);
    expect(lastDecision.kind).toBe("close");
    if (lastDecision.kind === "close") {
      expect(lastDecision.code).toBe(POLICY_VIOLATION_CODE);
    }
  });

  it("violation counter forgets violations outside the 30s window", () => {
    const ws = makeFakeWs();

    // Saturate + violate once at t=1000
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "message:send", 1_000);
    }
    checkRateLimit(ws, "message:send", 1_000); // violation 1

    // 31 seconds later — that violation is forgotten
    // Need to saturate again though
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "message:send", 32_000);
    }
    const decision = checkRateLimit(ws, "message:send", 32_000); // should only be violation 1
    expect(decision.kind).toBe("reject-with-error");
  });
});

describe("applyRateLimit", () => {
  it("returns true on allow", () => {
    const ws = makeFakeWs();
    const result = applyRateLimit(ws, "message:send", "user-1", 1_000);
    expect(result).toBe(true);
    expect(ws.send).not.toHaveBeenCalled();
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("returns false and does NOT send on silent drop", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      applyRateLimit(ws, "typing:start", "user-1", 1_000);
    }
    const result = applyRateLimit(ws, "typing:start", "user-1", 1_000);
    expect(result).toBe(false);
    expect(ws.send).not.toHaveBeenCalled();
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("returns false and sends an error frame on hard-bucket breach", () => {
    const ws = makeFakeWs();
    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      applyRateLimit(ws, "message:send", "user-1", 1_000);
    }
    const result = applyRateLimit(ws, "message:send", "user-1", 1_000);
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
      applyRateLimit(ws, "message:send", "user-1", 1_000);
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
      checkRateLimit(ws, "dm:typing", 1_000);
    }
    const decision = checkRateLimit(ws, "dm:typing", 1_000);
    expect(decision.kind).toBe("drop-silent");
  });

  it("dm:typing saturation does not increment violation counter", () => {
    const ws = makeFakeWs();
    // Exhaust soft bucket many times — violation counter must stay at zero
    for (let i = 0; i < SOFT_LIMIT_PER_SEC + 10; i++) {
      checkRateLimit(ws, "dm:typing", 1_000);
    }
    // Hard bucket should still allow a write
    const decision = checkRateLimit(ws, "message:send", 1_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("markConnectionClosed", () => {
  it("drops all subsequent messages silently after close", () => {
    const ws = makeFakeWs();
    // Seed state via a normal check first, then close.
    checkRateLimit(ws, "message:send", 1_000);
    markConnectionClosed(ws);
    const decision = checkRateLimit(ws, "message:send", 1_500);
    expect(decision.kind).toBe("drop-silent");
  });

  it("is a no-op for a connection with no prior rate-limit state", () => {
    const ws = makeFakeWs();
    // Should not throw even if ws has no state in the WeakMap yet.
    // After the no-op, a subsequent check still runs normally (not closed).
    expect(() => markConnectionClosed(ws)).not.toThrow();
    const decision = checkRateLimit(ws, "message:send", 1_000);
    expect(decision.kind).toBe("allow");
  });
});

describe("per-connection isolation", () => {
  it("one connection's saturation does not affect another", () => {
    const wsA = makeFakeWs();
    const wsB = makeFakeWs();

    for (let i = 0; i < HARD_LIMIT_PER_SEC; i++) {
      checkRateLimit(wsA, "message:send", 1_000);
    }
    const onA = checkRateLimit(wsA, "message:send", 1_000);
    const onB = checkRateLimit(wsB, "message:send", 1_000);

    expect(onA.kind).toBe("reject-with-error");
    expect(onB.kind).toBe("allow");
  });

  it("soft and hard buckets are independent on the same connection", () => {
    const ws = makeFakeWs();
    // Saturate soft bucket
    for (let i = 0; i < SOFT_LIMIT_PER_SEC; i++) {
      checkRateLimit(ws, "typing:start", 1_000);
    }
    // Hard bucket still has headroom
    const decision = checkRateLimit(ws, "message:send", 1_000);
    expect(decision.kind).toBe("allow");
  });
});
