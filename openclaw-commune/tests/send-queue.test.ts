import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  TokenBucket,
  OutboundQueueOverflowError,
  DEFAULT_BUCKET_OPTIONS,
  _resetBuckets,
} from "../src/send-queue.js";

describe("TokenBucket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _resetBuckets();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Helper: create a bucket using fake-timer-aware `now()`. Without this the
   * bucket would refill against wallclock time and fake-timer tests would race.
   */
  function makeBucket(
    accountId: string,
    overrides: Partial<typeof DEFAULT_BUCKET_OPTIONS> = {},
  ): TokenBucket {
    return new TokenBucket(
      accountId,
      { ...DEFAULT_BUCKET_OPTIONS, ...overrides },
      () => Date.now(),
    );
  }

  it("fires the burst (20) of sends immediately, then trickles", async () => {
    const bucket = makeBucket("acc-A");
    const calls: number[] = [];
    let n = 0;

    const promises: Promise<number>[] = [];
    for (let i = 0; i < 30; i++) {
      promises.push(
        bucket.enqueue(async () => {
          const id = ++n;
          calls.push(id);
          return id;
        }),
      );
    }

    // Let the synchronous drain dispatch the first 20 (the burst). The drain
    // schedules each item via Promise.resolve().then(), so two microtask
    // flushes are sufficient to run their (synchronous-ish) bodies.
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.length).toBe(20);

    // The remaining 10 are still queued. Drain at the configured 10/sec rate.
    // Advancing 1100ms should give us 11 tokens — more than enough to drain
    // the remaining 10. Flush microtasks generously after the timers fire.
    await vi.advanceTimersByTimeAsync(1100);

    await Promise.all(promises);
    expect(calls.length).toBe(30);
  });

  it("at sustained rate, each token takes ~100ms after the burst", async () => {
    const bucket = makeBucket("acc-rate");
    let n = 0;
    const promises: Promise<number>[] = [];

    // Fill burst + 1 extra. The 21st waits for a token (~100ms at 10/s).
    for (let i = 0; i < DEFAULT_BUCKET_OPTIONS.burst + 1; i++) {
      promises.push(bucket.enqueue(async () => ++n));
    }

    // Burst dispatched immediately.
    await Promise.resolve();
    await Promise.resolve();
    expect(n).toBe(DEFAULT_BUCKET_OPTIONS.burst);

    // Less than 100ms — 21st should still be waiting.
    await vi.advanceTimersByTimeAsync(50);
    expect(n).toBe(DEFAULT_BUCKET_OPTIONS.burst);

    // Cross the 100ms threshold — token refill should release the 21st.
    await vi.advanceTimersByTimeAsync(100);
    expect(n).toBe(DEFAULT_BUCKET_OPTIONS.burst + 1);

    await Promise.all(promises);
  });

  it("throws OutboundQueueOverflowError synchronously on the 101st enqueue", async () => {
    const bucket = makeBucket("acc-overflow");

    // Use a never-resolving inner work item so the bucket can't drain. The
    // first 20 (the burst) start executing but never finish, so the queue
    // fills up to maxQueue beyond them.
    const stuck = () => new Promise<number>(() => {}); // never resolves

    // Fire the burst — these begin executing but never resolve.
    for (let i = 0; i < DEFAULT_BUCKET_OPTIONS.burst; i++) {
      bucket.enqueue(stuck).catch(() => {});
    }
    // Now enqueue exactly maxQueue more — these all sit pending.
    for (let i = 0; i < DEFAULT_BUCKET_OPTIONS.maxQueue; i++) {
      bucket.enqueue(stuck).catch(() => {});
    }
    expect(bucket.pending).toBe(DEFAULT_BUCKET_OPTIONS.maxQueue);

    // The next enqueue must throw synchronously.
    expect(() => bucket.enqueue(stuck)).toThrow(OutboundQueueOverflowError);

    // And the error carries useful diagnostics.
    try {
      bucket.enqueue(stuck);
    } catch (err) {
      expect(err).toBeInstanceOf(OutboundQueueOverflowError);
      expect((err as OutboundQueueOverflowError).accountId).toBe(
        "acc-overflow",
      );
      expect((err as OutboundQueueOverflowError).maxQueue).toBe(
        DEFAULT_BUCKET_OPTIONS.maxQueue,
      );
      expect((err as OutboundQueueOverflowError).pending).toBe(
        DEFAULT_BUCKET_OPTIONS.maxQueue,
      );
    }
  });

  it("isolates buckets per account — overflow on A doesn't affect B", async () => {
    const bucketA = makeBucket("acc-A");
    const bucketB = makeBucket("acc-B");

    const stuck = () => new Promise<number>(() => {});

    // Fill A to exactly maxQueue pending (after burst is consumed).
    for (
      let i = 0;
      i < DEFAULT_BUCKET_OPTIONS.burst + DEFAULT_BUCKET_OPTIONS.maxQueue;
      i++
    ) {
      bucketA.enqueue(stuck).catch(() => {});
    }
    expect(() => bucketA.enqueue(stuck)).toThrow(OutboundQueueOverflowError);

    // B should still happily accept work — no shared state.
    let bRan = 0;
    const bResult = bucketB.enqueue(async () => {
      bRan++;
      return "ok";
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(bRan).toBe(1);
    await expect(bResult).resolves.toBe("ok");
  });

  it("returns the resolved value of the enqueued function", async () => {
    const bucket = makeBucket("acc-return");
    const result = await bucket.enqueue(async () => 42);
    expect(result).toBe(42);
  });

  it("rejects with the function's own error when the inner work throws", async () => {
    const bucket = makeBucket("acc-reject");
    const promise = bucket.enqueue(async () => {
      throw new Error("inner failure");
    });
    await expect(promise).rejects.toThrow("inner failure");
  });

  it("custom options override defaults", async () => {
    const bucket = makeBucket("acc-custom", { burst: 3, maxQueue: 2 });
    const stuck = () => new Promise<number>(() => {});

    // 3 burst slots + 2 queue slots = 5 total.
    for (let i = 0; i < 5; i++) {
      bucket.enqueue(stuck).catch(() => {});
    }
    expect(bucket.pending).toBe(2);
    expect(() => bucket.enqueue(stuck)).toThrow(OutboundQueueOverflowError);
  });
});

describe("ensureNonce (via sendText nonce contract)", () => {
  // The nonce contract is enforced inside outbound.ts. Tests for the live
  // generation path live in outbound.test.ts ("should preserve caller-supplied
  // nonce" and the auto-generated assertions). This describe block exists as
  // a hook for future contract tests if the helper is refactored out.
  it("smoke: crypto.randomUUID is available in test env", () => {
    expect(typeof crypto.randomUUID()).toBe("string");
  });
});
