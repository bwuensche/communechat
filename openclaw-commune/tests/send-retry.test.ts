import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  sendWithRetry,
  isRetryable,
  DEFAULT_RETRY_OPTIONS,
} from "../src/send-retry.js";
import { HttpStatusError, parseRetryAfter, httpError } from "../src/runtime.js";

// ─── isRetryable classification ─────────────────────────────────────

describe("isRetryable", () => {
  it("returns true for HttpStatusError with 5xx", () => {
    expect(isRetryable(new HttpStatusError("send", 500, "server error"))).toBe(
      true,
    );
    expect(isRetryable(new HttpStatusError("send", 502, "bad gateway"))).toBe(
      true,
    );
    expect(
      isRetryable(new HttpStatusError("send", 503, "service unavailable")),
    ).toBe(true);
    expect(
      isRetryable(new HttpStatusError("send", 504, "gateway timeout")),
    ).toBe(true);
  });

  it("returns true for HttpStatusError with 429 (rate limited)", () => {
    expect(isRetryable(new HttpStatusError("send", 429, "too many"))).toBe(
      true,
    );
  });

  it("returns false for HttpStatusError with 4xx (except 429)", () => {
    expect(isRetryable(new HttpStatusError("send", 400, "bad"))).toBe(false);
    expect(isRetryable(new HttpStatusError("send", 401, "unauth"))).toBe(false);
    expect(isRetryable(new HttpStatusError("send", 403, "forbidden"))).toBe(
      false,
    );
    expect(isRetryable(new HttpStatusError("send", 404, "not found"))).toBe(
      false,
    );
    expect(isRetryable(new HttpStatusError("send", 409, "conflict"))).toBe(
      false,
    );
    expect(isRetryable(new HttpStatusError("send", 422, "unprocessable"))).toBe(
      false,
    );
  });

  it("returns false for HttpStatusError with 2xx/3xx (shouldn't happen but be defensive)", () => {
    expect(isRetryable(new HttpStatusError("send", 200, "ok"))).toBe(false);
    expect(isRetryable(new HttpStatusError("send", 301, "moved"))).toBe(false);
  });

  it("returns true for AbortError (timeout)", () => {
    const abortErr = Object.assign(new Error("The operation was aborted"), {
      name: "AbortError",
    });
    expect(isRetryable(abortErr)).toBe(true);
  });

  it("returns true for TypeError (fetch network failures)", () => {
    // Bun/Node fetch throws TypeError on DNS/connection failures.
    const netErr = new TypeError("fetch failed");
    expect(isRetryable(netErr)).toBe(true);
  });

  it("returns true for errors with ECONNREFUSED / ETIMEDOUT / ENOTFOUND codes", () => {
    expect(
      isRetryable(
        Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
      ),
    ).toBe(true);
    expect(
      isRetryable(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })),
    ).toBe(true);
    expect(
      isRetryable(Object.assign(new Error("dns"), { code: "ENOTFOUND" })),
    ).toBe(true);
    expect(
      isRetryable(Object.assign(new Error("reset"), { code: "ECONNRESET" })),
    ).toBe(true);
  });

  it("returns false for a plain Error with no classification signal", () => {
    // Conservative: unknown errors are treated as non-retryable to avoid
    // masking real bugs.
    expect(isRetryable(new Error("weird application error"))).toBe(false);
  });

  it("returns false for null / undefined / non-Error values", () => {
    expect(isRetryable(null)).toBe(false);
    expect(isRetryable(undefined)).toBe(false);
    expect(isRetryable("string error")).toBe(false);
    expect(isRetryable(42)).toBe(false);
  });
});

// ─── sendWithRetry orchestration ────────────────────────────────────

describe("sendWithRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("returns the value on first-attempt success", async () => {
    const op = vi.fn().mockResolvedValue("ok");
    const promise = sendWithRetry(op);
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBe("ok");
    expect(op).toHaveBeenCalledTimes(1);
  });

  it("retries on a retryable error and returns the eventual success", async () => {
    let calls = 0;
    const op = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls < 3)
        throw new HttpStatusError("send", 503, "transient failure");
      return "done";
    });

    const promise = sendWithRetry(op);
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBe("done");
    expect(op).toHaveBeenCalledTimes(3);
  });

  it("throws immediately on a non-retryable error", async () => {
    const notRetryable = new HttpStatusError("send", 400, "bad request");
    const op = vi.fn().mockRejectedValue(notRetryable);

    const promise = sendWithRetry(op);
    // Register the rejection handler BEFORE runAllTimersAsync so vitest's
    // fake-timer machinery doesn't see an unhandled rejection.
    await Promise.all([
      expect(promise).rejects.toBe(notRetryable),
      vi.runAllTimersAsync(),
    ]);
    expect(op).toHaveBeenCalledTimes(1);
  });

  it("throws the last error after exhausting maxAttempts", async () => {
    const op = vi
      .fn()
      .mockRejectedValue(new HttpStatusError("send", 500, "always fails"));

    const promise = sendWithRetry(op, { maxAttempts: 3, baseDelayMs: 10 });
    await Promise.all([
      expect(promise).rejects.toBeInstanceOf(HttpStatusError),
      vi.runAllTimersAsync(),
    ]);
    expect(op).toHaveBeenCalledTimes(3);
  });

  it("honors a custom maxAttempts", async () => {
    const op = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
      );

    const promise = sendWithRetry(op, { maxAttempts: 5, baseDelayMs: 10 });
    await Promise.all([
      expect(promise).rejects.toThrow("refused"),
      vi.runAllTimersAsync(),
    ]);
    expect(op).toHaveBeenCalledTimes(5);
  });

  it("applies exponential backoff between attempts", async () => {
    const op = vi
      .fn()
      .mockRejectedValue(new HttpStatusError("send", 500, "fail"));

    const promise = sendWithRetry(op, {
      maxAttempts: 4,
      baseDelayMs: 100,
      maxDelayMs: 10000,
    });
    // Attach the rejection handler synchronously so the final rejection
    // (after all 4 attempts) doesn't become an unhandled rejection.
    const assertion = expect(promise).rejects.toThrow();

    // First attempt fires immediately.
    await Promise.resolve();
    expect(op).toHaveBeenCalledTimes(1);

    // Second attempt after ~100ms.
    await vi.advanceTimersByTimeAsync(99);
    expect(op).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(2);

    // Third attempt after ~200ms.
    await vi.advanceTimersByTimeAsync(199);
    expect(op).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(3);

    // Fourth attempt after ~400ms.
    await vi.advanceTimersByTimeAsync(399);
    expect(op).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(4);

    await vi.runAllTimersAsync();
    await assertion;
  });

  it("caps the backoff at maxDelayMs", async () => {
    const op = vi
      .fn()
      .mockRejectedValue(new HttpStatusError("send", 500, "fail"));

    const promise = sendWithRetry(op, {
      maxAttempts: 5,
      baseDelayMs: 1000,
      maxDelayMs: 1500,
    });
    const assertion = expect(promise).rejects.toThrow();

    // attempt 1 fires immediately
    await Promise.resolve();
    // delay 1: 1000ms (under cap)
    // delay 2: 2000ms → capped at 1500ms
    // delay 3: 4000ms → capped at 1500ms
    // delay 4: 8000ms → capped at 1500ms
    // total worst-case wall clock: 1000 + 1500 + 1500 + 1500 = 5500ms
    await vi.advanceTimersByTimeAsync(10000);
    expect(op).toHaveBeenCalledTimes(5);

    await assertion;
  });

  it("exposes DEFAULT_RETRY_OPTIONS with sane values", () => {
    expect(DEFAULT_RETRY_OPTIONS.maxAttempts).toBe(3);
    expect(DEFAULT_RETRY_OPTIONS.baseDelayMs).toBeGreaterThan(0);
    expect(DEFAULT_RETRY_OPTIONS.maxDelayMs).toBeGreaterThanOrEqual(
      DEFAULT_RETRY_OPTIONS.baseDelayMs,
    );
    expect(DEFAULT_RETRY_OPTIONS.maxRetryAfterMs).toBeGreaterThanOrEqual(
      DEFAULT_RETRY_OPTIONS.maxDelayMs,
    );
  });

  it("never re-invokes the operation after a non-retryable failure", async () => {
    const op = vi
      .fn()
      .mockRejectedValueOnce(new HttpStatusError("send", 401, "unauth"))
      .mockResolvedValueOnce("should-not-be-reached");

    const promise = sendWithRetry(op);
    await Promise.all([
      expect(promise).rejects.toBeInstanceOf(HttpStatusError),
      vi.runAllTimersAsync(),
    ]);
    expect(op).toHaveBeenCalledTimes(1);
  });
});

// ─── parseRetryAfter — RFC 7231 §7.1.3 ─────────────────────────────

describe("parseRetryAfter", () => {
  it("parses a non-negative integer as delta seconds", () => {
    expect(parseRetryAfter("0")).toBe(0);
    expect(parseRetryAfter("1")).toBe(1000);
    expect(parseRetryAfter("30")).toBe(30_000);
    expect(parseRetryAfter("120")).toBe(120_000);
  });

  it("trims surrounding whitespace", () => {
    expect(parseRetryAfter("  5  ")).toBe(5000);
  });

  it("parses an HTTP-date as an absolute instant", () => {
    const now = Date.parse("Fri, 31 Dec 1999 23:59:58 GMT");
    // Header says retry at 23:59:59, i.e. 1 second in the future.
    expect(parseRetryAfter("Fri, 31 Dec 1999 23:59:59 GMT", now)).toBe(1000);
  });

  it("returns null for a malformed header", () => {
    expect(parseRetryAfter("not-a-date-or-int")).toBeNull();
    expect(parseRetryAfter("")).toBeNull();
    expect(parseRetryAfter("  ")).toBeNull();
  });

  it("returns null when the header is missing", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter(undefined)).toBeNull();
  });

  it("returns null for HTTP-dates that are already in the past", () => {
    const now = Date.parse("Sat, 01 Jan 2000 00:00:00 GMT");
    expect(parseRetryAfter("Fri, 31 Dec 1999 23:59:00 GMT", now)).toBeNull();
  });
});

// ─── httpError — attaches retryAfterMs from Response ───────────────

describe("httpError", () => {
  it("attaches retryAfterMs for 429 with integer Retry-After", () => {
    const res = new Response("too many", {
      status: 429,
      headers: { "Retry-After": "3" },
    });
    const err = httpError("op", 429, "too many", res);
    expect(err.retryAfterMs).toBe(3000);
  });

  it("attaches retryAfterMs for 503 with integer Retry-After", () => {
    const res = new Response("down", {
      status: 503,
      headers: { "Retry-After": "5" },
    });
    const err = httpError("op", 503, "down", res);
    expect(err.retryAfterMs).toBe(5000);
  });

  it("does NOT attach retryAfterMs for 4xx other than 429", () => {
    const res = new Response("bad", {
      status: 400,
      headers: { "Retry-After": "1" },
    });
    const err = httpError("op", 400, "bad", res);
    expect(err.retryAfterMs).toBeUndefined();
  });

  it("leaves retryAfterMs undefined when header is absent", () => {
    const res = new Response("too many", { status: 429 });
    const err = httpError("op", 429, "too many", res);
    expect(err.retryAfterMs).toBeUndefined();
  });

  it("leaves retryAfterMs undefined when Response is omitted (legacy callers)", () => {
    const err = httpError("op", 429, "too many");
    expect(err.retryAfterMs).toBeUndefined();
  });
});

// ─── sendWithRetry — Retry-After honoring ──────────────────────────

describe("sendWithRetry with Retry-After", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("honors integer Retry-After larger than backoff (retry-after wins)", async () => {
    // baseDelayMs=100 → first backoff would be 100ms. Server asks for 1500ms.
    let calls = 0;
    const op = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        const err = new HttpStatusError("op", 429, "slow down", 1500);
        throw err;
      }
      return "done";
    });

    const promise = sendWithRetry(op, {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 200,
    });

    await Promise.resolve();
    expect(op).toHaveBeenCalledTimes(1);

    // After 100ms (backoff would have fired) — still waiting on retry-after.
    await vi.advanceTimersByTimeAsync(100);
    expect(op).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1399);
    expect(op).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toBe("done");
  });

  it("uses backoff when Retry-After is smaller (backoff wins as floor)", async () => {
    // baseDelayMs=1000 → first backoff is 1000ms. Server asks for 200ms.
    // max(backoff, retryAfter) = 1000ms should win.
    let calls = 0;
    const op = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        throw new HttpStatusError("op", 429, "slow", 200);
      }
      return "done";
    });

    const promise = sendWithRetry(op, {
      maxAttempts: 3,
      baseDelayMs: 1000,
      maxDelayMs: 5000,
    });

    await Promise.resolve();
    expect(op).toHaveBeenCalledTimes(1);

    // After retry-after alone (200ms) the call must NOT have fired yet.
    await vi.advanceTimersByTimeAsync(200);
    expect(op).toHaveBeenCalledTimes(1);
    // At the full backoff (1000ms) it fires.
    await vi.advanceTimersByTimeAsync(799);
    expect(op).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toBe("done");
  });

  it("caps Retry-After at maxRetryAfterMs", async () => {
    // Server asks for 10 minutes (600_000 ms). Cap at 5000ms.
    let calls = 0;
    const op = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        throw new HttpStatusError("op", 429, "slow", 600_000);
      }
      return "done";
    });

    const promise = sendWithRetry(op, {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 200,
      maxRetryAfterMs: 5000,
    });

    await Promise.resolve();
    expect(op).toHaveBeenCalledTimes(1);

    // After the cap, retry fires — even though the server asked for longer.
    await vi.advanceTimersByTimeAsync(4999);
    expect(op).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toBe("done");
  });

  it("falls back to exponential backoff when retryAfterMs is absent", async () => {
    // HttpStatusError without retryAfterMs — behaves as before the fix.
    let calls = 0;
    const op = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        throw new HttpStatusError("op", 429, "no hint");
      }
      return "done";
    });

    const promise = sendWithRetry(op, {
      maxAttempts: 3,
      baseDelayMs: 250,
      maxDelayMs: 2000,
    });

    await Promise.resolve();
    expect(op).toHaveBeenCalledTimes(1);

    // Exactly the original exponential-backoff value.
    await vi.advanceTimersByTimeAsync(249);
    expect(op).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(op).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toBe("done");
  });

  it("ignores retryAfterMs on non-HttpStatusError retryable failures", async () => {
    // A TypeError (network failure) carries no retryAfterMs. Must use
    // plain exponential backoff.
    let calls = 0;
    const op = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) throw new TypeError("fetch failed");
      return "done";
    });

    const promise = sendWithRetry(op, {
      maxAttempts: 3,
      baseDelayMs: 50,
      maxDelayMs: 100,
    });

    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(50);
    expect(op).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toBe("done");
  });
});
