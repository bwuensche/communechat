import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  sendWithRetry,
  isRetryable,
  DEFAULT_RETRY_OPTIONS,
} from "../src/send-retry.js";
import { HttpStatusError } from "../src/runtime.js";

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
