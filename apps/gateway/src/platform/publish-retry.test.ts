// publishWithRetry unit tests (F061)

import { describe, it, expect, vi, beforeEach } from "vitest";
import { publishWithRetry } from "./pubsub";

describe("publishWithRetry (F061)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("returns value on first-attempt success", async () => {
    const publish = vi.fn().mockResolvedValue("ok");
    const promise = publishWithRetry(publish, { label: "test:happy" });
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBe("ok");
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("retries on transient failure and returns eventual success", async () => {
    let calls = 0;
    const publish = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls < 3) throw new Error(`transient-${calls}`);
      return "done";
    });

    const promise = publishWithRetry(publish, { label: "test:retry" });
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toBe("done");
    expect(publish).toHaveBeenCalledTimes(3);
  });

  it("returns null after exhausting maxAttempts", async () => {
    const publish = vi.fn().mockRejectedValue(new Error("always fails"));

    const promise = publishWithRetry(publish, { label: "test:giveup" });
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toBeNull();
    expect(publish).toHaveBeenCalledTimes(3);
  });

  it("honors custom maxAttempts", async () => {
    const publish = vi.fn().mockRejectedValue(new Error("nope"));

    const promise = publishWithRetry(publish, {
      label: "test:custom",
      maxAttempts: 5,
    });
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toBeNull();
    expect(publish).toHaveBeenCalledTimes(5);
  });

  it("applies exponential backoff between attempts", async () => {
    const publish = vi.fn().mockRejectedValue(new Error("fail"));

    const promise = publishWithRetry(publish, {
      label: "test:backoff",
      baseDelayMs: 100,
      maxAttempts: 3,
    });

    // After the first failure, 100ms delay is scheduled
    expect(publish).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(99);
    expect(publish).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(publish).toHaveBeenCalledTimes(2);

    // Second failure: 200ms delay
    await vi.advanceTimersByTimeAsync(199);
    expect(publish).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(publish).toHaveBeenCalledTimes(3);

    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeNull();
  });
});
