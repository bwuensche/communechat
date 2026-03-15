import { describe, it, expect, vi } from "vitest";
import { withRequestCache, getCachedOrFetch } from "./request-cache";

describe("request-cache", () => {
  it("cache hit: same key calls fetcher once", async () => {
    const fetcher = vi.fn().mockResolvedValue("result");

    await withRequestCache(async () => {
      const a = await getCachedOrFetch("key1", fetcher);
      const b = await getCachedOrFetch("key1", fetcher);
      expect(a).toBe("result");
      expect(b).toBe("result");
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
  });

  it("cache miss: different keys call fetcher for each", async () => {
    const fetcher1 = vi.fn().mockResolvedValue("a");
    const fetcher2 = vi.fn().mockResolvedValue("b");

    await withRequestCache(async () => {
      const a = await getCachedOrFetch("key1", fetcher1);
      const b = await getCachedOrFetch("key2", fetcher2);
      expect(a).toBe("a");
      expect(b).toBe("b");
      expect(fetcher1).toHaveBeenCalledTimes(1);
      expect(fetcher2).toHaveBeenCalledTimes(1);
    });
  });

  it("isolation: separate withRequestCache calls have independent caches", async () => {
    const fetcher = vi.fn().mockResolvedValue("result");

    await withRequestCache(async () => {
      await getCachedOrFetch("key1", fetcher);
    });

    await withRequestCache(async () => {
      await getCachedOrFetch("key1", fetcher);
    });

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("no-store fallback: outside withRequestCache, fetcher always runs", async () => {
    const fetcher = vi.fn().mockResolvedValue("result");

    const a = await getCachedOrFetch("key1", fetcher);
    const b = await getCachedOrFetch("key1", fetcher);

    expect(a).toBe("result");
    expect(b).toBe("result");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("promise dedup: concurrent calls share one Promise", async () => {
    let resolvePromise: (v: string) => void;
    const fetcher = vi.fn().mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolvePromise = resolve;
        }),
    );

    await withRequestCache(async () => {
      const p1 = getCachedOrFetch("key1", fetcher);
      const p2 = getCachedOrFetch("key1", fetcher);

      // Same promise instance
      expect(p1).toBe(p2);

      resolvePromise!("done");
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toBe("done");
      expect(r2).toBe("done");
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
  });

  it("error caching: rejected Promise is cached within request", async () => {
    const error = new Error("fail");
    const fetcher = vi.fn().mockRejectedValue(error);

    await withRequestCache(async () => {
      await expect(getCachedOrFetch("key1", fetcher)).rejects.toThrow("fail");
      await expect(getCachedOrFetch("key1", fetcher)).rejects.toThrow("fail");
      expect(fetcher).toHaveBeenCalledTimes(1);
    });
  });
});
