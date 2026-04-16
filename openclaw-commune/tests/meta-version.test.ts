import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchMetaVersion,
  performMetaHandshake,
  _resetMetaVersionStateForTests,
  META_VERSION_PATH,
} from "../src/meta-version.js";
import type { CommuneRuntime } from "../src/runtime.js";
import type { PluginAPI } from "../src/types/plugin-sdk.js";

// ─── Fixtures ────────────────────────────────────────────────────────

function mockLogger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function mockApi(): PluginAPI {
  return {
    id: "commune",
    config: {},
    runtime: { channel: {} },
    registerChannel: vi.fn(),
    registerTool: vi.fn(),
    registerService: vi.fn(),
    logger: mockLogger(),
  };
}

function mockRuntime(api: PluginAPI): CommuneRuntime {
  return {
    api,
    http: {
      fetch: vi.fn() as unknown as CommuneRuntime["http"]["fetch"],
      upload: vi.fn() as unknown as CommuneRuntime["http"]["upload"],
    },
    ws: new Map(),
    cache: {
      selfInfo: new Map(),
      servers: new Map(),
    },
    forwardAuth: null,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getWarnCalls(api: PluginAPI): unknown[][] {
  return (api.logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls;
}

function getInfoCalls(api: PluginAPI): unknown[][] {
  return (api.logger.info as unknown as ReturnType<typeof vi.fn>).mock.calls;
}

// ─── Tests ────────────────────────────────────────────────────────────

describe("meta-version handshake", () => {
  let originalFetch: typeof globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    _resetMetaVersionStateForTests();
    originalFetch = globalThis.fetch;
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    _resetMetaVersionStateForTests();
  });

  describe("fetchMetaVersion", () => {
    it("returns ok for a valid 200 body", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          commune: "2026.4.16",
          routeHash: "abcdef0123456789",
          gitCommit: "deadbee",
        }),
      );

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("ok");
      if (result.kind === "ok") {
        expect(result.body.commune).toBe("2026.4.16");
        expect(result.body.routeHash).toBe("abcdef0123456789");
        expect(result.body.gitCommit).toBe("deadbee");
      }
    });

    it("returns not-found on HTTP 404", async () => {
      fetchMock.mockResolvedValue(new Response("not found", { status: 404 }));

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("not-found");
    });

    it("returns http-error on 5xx with body preview", async () => {
      fetchMock.mockResolvedValue(
        new Response("internal boom", { status: 500 }),
      );

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("http-error");
      if (result.kind === "http-error") {
        expect(result.status).toBe(500);
        expect(result.body).toContain("internal boom");
      }
    });

    it("returns http-error when 200 body is missing routeHash", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ commune: "2026.4.16" /* no routeHash */ }),
      );

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("http-error");
      if (result.kind === "http-error") {
        expect(result.body).toContain("missing required fields");
      }
    });

    it("returns http-error when 200 body has non-string routeHash", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ commune: "2026.4.16", routeHash: 12345 }),
      );

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("http-error");
    });

    it("returns http-error on malformed JSON", async () => {
      fetchMock.mockResolvedValue(
        new Response("not json at all", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("http-error");
      if (result.kind === "http-error") {
        expect(result.body).toContain("malformed JSON");
      }
    });

    it("returns network-error when fetch rejects", async () => {
      fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));

      const result = await fetchMetaVersion("https://gw.example.com");

      expect(result.kind).toBe("network-error");
      if (result.kind === "network-error") {
        expect(result.error).toContain("ECONNREFUSED");
      }
    });

    it("constructs the URL against META_VERSION_PATH and strips trailing slashes", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ commune: "d", routeHash: "h" }),
      );

      await fetchMetaVersion("https://gw.example.com///");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url] = fetchMock.mock.calls[0]!;
      expect(url).toBe(`https://gw.example.com${META_VERSION_PATH}`);
    });

    it("sends no Authorization or cookie headers to the public endpoint", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ commune: "d", routeHash: "h" }),
      );

      await fetchMetaVersion("https://gw.example.com");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0]!;
      const headers = (init as RequestInit | undefined)?.headers as
        | Record<string, string>
        | undefined;
      const keys = Object.keys(headers ?? {}).map((k) => k.toLowerCase());
      expect(keys).not.toContain("authorization");
      expect(keys).not.toContain("cookie");
    });

    it("aborts and returns network-error if fetch hangs past 5s timeout", async () => {
      vi.useFakeTimers();
      try {
        // Fetch never resolves on its own — it only resolves when the
        // signal fires "abort", which our test-observes via signal.aborted.
        fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) return;
            signal.addEventListener("abort", () => {
              const err = new Error("The operation was aborted");
              err.name = "AbortError";
              reject(err);
            });
          });
        });

        const promise = fetchMetaVersion("https://gw.example.com");

        // Before the 5s timeout, nothing has resolved.
        await vi.advanceTimersByTimeAsync(4999);
        // Now cross the boundary.
        await vi.advanceTimersByTimeAsync(2);

        const result = await promise;
        expect(result.kind).toBe("network-error");
        if (result.kind === "network-error") {
          expect(result.error.toLowerCase()).toMatch(/abort/);
        }
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("performMetaHandshake", () => {
    it("200 with valid body: emits info and stores hash", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);
      fetchMock.mockResolvedValue(
        jsonResponse({
          commune: "2026.4.16",
          routeHash: "hash-one",
          gitCommit: "sha1",
        }),
      );

      await performMetaHandshake(runtime, "https://gw.example.com");

      const infos = getInfoCalls(api);
      expect(
        infos.some(
          (c) =>
            String(c[0]).includes("Gateway meta/version observed") &&
            typeof c[1] === "object" &&
            (c[1] as Record<string, unknown>).routeHash === "hash-one" &&
            (c[1] as Record<string, unknown>).commune === "2026.4.16" &&
            (c[1] as Record<string, unknown>).gitCommit === "sha1",
        ),
      ).toBe(true);
      // No warns on first observation.
      expect(getWarnCalls(api)).toHaveLength(0);
    });

    it("same hash across two calls: no warn on the second", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);
      // Use mockImplementation so each call gets a fresh Response. Reusing
      // a single Response object fails on the second `.json()` — the body
      // stream is already consumed.
      fetchMock.mockImplementation(() =>
        Promise.resolve(
          jsonResponse({ commune: "2026.4.16", routeHash: "hash-same" }),
        ),
      );

      await performMetaHandshake(runtime, "https://gw.example.com");
      await performMetaHandshake(runtime, "https://gw.example.com");

      expect(getWarnCalls(api)).toHaveLength(0);
      // One info for the first observation, and a debug for the second.
      const infos = getInfoCalls(api).filter((c) =>
        String(c[0]).includes("Gateway meta/version observed"),
      );
      expect(infos).toHaveLength(1);

      const debugs = (
        api.logger.debug as unknown as ReturnType<typeof vi.fn>
      ).mock.calls.filter((c) =>
        String(c[0]).includes("Gateway meta/version unchanged"),
      );
      expect(debugs).toHaveLength(1);
    });

    it("different hash across two calls: warns on the second with previous + current", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      fetchMock
        .mockResolvedValueOnce(
          jsonResponse({ commune: "2026.4.16", routeHash: "hash-old" }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            commune: "2026.4.17",
            routeHash: "hash-new",
            gitCommit: "def5678",
          }),
        );

      await performMetaHandshake(runtime, "https://gw.example.com");
      await performMetaHandshake(runtime, "https://gw.example.com");

      const warns = getWarnCalls(api);
      expect(
        warns.some(
          (c) =>
            String(c[0]).includes(
              "Gateway route-hash changed since last observation",
            ) &&
            typeof c[1] === "object" &&
            (c[1] as Record<string, unknown>).previousHash === "hash-old" &&
            (c[1] as Record<string, unknown>).currentHash === "hash-new" &&
            (c[1] as Record<string, unknown>).commune === "2026.4.17" &&
            (c[1] as Record<string, unknown>).gitCommit === "def5678",
        ),
      ).toBe(true);
    });

    it("stores the new hash after a change, so a third same observation does not warn", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      fetchMock
        .mockResolvedValueOnce(
          jsonResponse({ commune: "2026.4.16", routeHash: "hash-a" }),
        )
        .mockResolvedValueOnce(
          jsonResponse({ commune: "2026.4.17", routeHash: "hash-b" }),
        )
        .mockResolvedValueOnce(
          jsonResponse({ commune: "2026.4.17", routeHash: "hash-b" }),
        );

      await performMetaHandshake(runtime, "https://gw.example.com");
      await performMetaHandshake(runtime, "https://gw.example.com");
      await performMetaHandshake(runtime, "https://gw.example.com");

      // Exactly one change warning.
      const warns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(warns).toHaveLength(1);
    });

    it("malformed body: warns with http-error path, does not store state", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      // First call: malformed → warn, no state.
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ commune: "2026.4.16" /* no routeHash */ }),
      );
      await performMetaHandshake(runtime, "https://gw.example.com");

      const warns1 = getWarnCalls(api).filter((c) =>
        String(c[0]).includes(
          "Gateway meta/version returned unexpected status",
        ),
      );
      expect(warns1).toHaveLength(1);

      // Second call: valid body → treated as FIRST observation, not a drift.
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ commune: "2026.4.16", routeHash: "hash-first" }),
      );
      await performMetaHandshake(runtime, "https://gw.example.com");

      // No additional warns from a drift (only the http-error warn above).
      const warnsChange = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(warnsChange).toHaveLength(0);

      // And we did emit an "observed" info on the second valid response.
      const observed = getInfoCalls(api).filter((c) =>
        String(c[0]).includes("Gateway meta/version observed"),
      );
      expect(observed).toHaveLength(1);
    });

    it("404 predates-handshake: info only, no state, next 200 is a first observation", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));
      await performMetaHandshake(runtime, "https://gw.example.com");

      const infosPredates = getInfoCalls(api).filter((c) =>
        String(c[0]).includes("Gateway predates route-hash handshake"),
      );
      expect(infosPredates).toHaveLength(1);
      expect(getWarnCalls(api)).toHaveLength(0);

      // Now the operator upgrades the gateway — first valid response should
      // NOT be a drift warn.
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ commune: "2026.4.16", routeHash: "hash-fresh" }),
      );
      await performMetaHandshake(runtime, "https://gw.example.com");

      const warnsChange = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(warnsChange).toHaveLength(0);

      const observed = getInfoCalls(api).filter((c) =>
        String(c[0]).includes("Gateway meta/version observed"),
      );
      expect(observed).toHaveLength(1);
    });

    it("5xx: warns with status + body preview, does not store state", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);
      // Fresh Response per call — a reused Response has a one-shot body.
      fetchMock.mockImplementation(() =>
        Promise.resolve(new Response("the server exploded", { status: 503 })),
      );

      await performMetaHandshake(runtime, "https://gw.example.com");
      await performMetaHandshake(runtime, "https://gw.example.com");

      const warns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes(
          "Gateway meta/version returned unexpected status",
        ),
      );
      expect(warns).toHaveLength(2);
      // Body preview is present.
      for (const call of warns) {
        const meta = call[1] as Record<string, unknown>;
        expect(meta.status).toBe(503);
        expect(String(meta.bodyPreview)).toContain("server exploded");
      }

      // No drift warning despite two calls — because no state was stored.
      const driftWarns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(driftWarns).toHaveLength(0);
    });

    it("network error: warns, does not throw, does not store state", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);
      fetchMock.mockRejectedValue(new Error("ECONNRESET"));

      // Must not throw.
      await expect(
        performMetaHandshake(runtime, "https://gw.example.com"),
      ).resolves.toBeUndefined();

      const warns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway meta/version handshake failed"),
      );
      expect(warns).toHaveLength(1);
      // Error payload lives on the metadata object, not as a plain string.
      const meta = warns[0]![1] as Record<string, unknown>;
      expect(String(meta.error)).toContain("ECONNRESET");

      // Second call still not a drift — state was never stored.
      await performMetaHandshake(runtime, "https://gw.example.com");
      const driftWarns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(driftWarns).toHaveLength(0);
    });

    it("timeout: warns, does not throw (uses fake timers)", async () => {
      vi.useFakeTimers();
      try {
        const api = mockApi();
        const runtime = mockRuntime(api);

        fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) return;
            signal.addEventListener("abort", () => {
              const err = new Error("The operation was aborted");
              err.name = "AbortError";
              reject(err);
            });
          });
        });

        const promise = performMetaHandshake(runtime, "https://gw.example.com");
        // Cross the 5s timeout boundary.
        await vi.advanceTimersByTimeAsync(5001);
        await expect(promise).resolves.toBeUndefined();

        const warns = getWarnCalls(api).filter((c) =>
          String(c[0]).includes("Gateway meta/version handshake failed"),
        );
        expect(warns).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("tracks two baseUrls independently — changing one does not warn on the other", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      // baseUrl A: hash-a1, hash-a2 (changes → warn)
      // baseUrl B: hash-b1, hash-b1 (stable → no warn)
      const responsesByUrl: Record<string, string[]> = {
        "https://a.example.com/api/v1/meta/version": ["hash-a1", "hash-a2"],
        "https://b.example.com/api/v1/meta/version": ["hash-b1", "hash-b1"],
      };

      fetchMock.mockImplementation((url: string) => {
        const queue = responsesByUrl[url];
        if (!queue || queue.length === 0) {
          return Promise.reject(new Error(`no fixture for ${url}`));
        }
        const hash = queue.shift()!;
        return Promise.resolve(
          jsonResponse({ commune: "2026.4.16", routeHash: hash }),
        );
      });

      await performMetaHandshake(runtime, "https://a.example.com");
      await performMetaHandshake(runtime, "https://b.example.com");
      await performMetaHandshake(runtime, "https://a.example.com");
      await performMetaHandshake(runtime, "https://b.example.com");

      const changeWarns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      // Exactly one — for baseUrl A only.
      expect(changeWarns).toHaveLength(1);
      const meta = changeWarns[0]![1] as Record<string, unknown>;
      expect(meta.baseUrl).toBe("https://a.example.com");
      expect(meta.previousHash).toBe("hash-a1");
      expect(meta.currentHash).toBe("hash-a2");
    });

    it("_resetMetaVersionStateForTests clears state so next call is a fresh observation", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      fetchMock
        .mockResolvedValueOnce(
          jsonResponse({ commune: "2026.4.16", routeHash: "hash-x" }),
        )
        .mockResolvedValueOnce(
          jsonResponse({ commune: "2026.4.16", routeHash: "hash-y" }),
        );

      await performMetaHandshake(runtime, "https://gw.example.com");
      _resetMetaVersionStateForTests();
      await performMetaHandshake(runtime, "https://gw.example.com");

      // No drift warns because the second call started from a blank slate.
      const driftWarns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(driftWarns).toHaveLength(0);

      // Both calls emit first-observation infos.
      const observed = getInfoCalls(api).filter((c) =>
        String(c[0]).includes("Gateway meta/version observed"),
      );
      expect(observed).toHaveLength(2);
    });

    it("normalizes trailing slashes in baseUrl — '/' and no-'/' share state", async () => {
      const api = mockApi();
      const runtime = mockRuntime(api);

      // Two calls with different trailing-slash variants return the same
      // hash — must be treated as the same key (no drift warn).
      fetchMock.mockResolvedValue(
        jsonResponse({ commune: "2026.4.16", routeHash: "hash-same" }),
      );

      await performMetaHandshake(runtime, "https://gw.example.com");
      await performMetaHandshake(runtime, "https://gw.example.com/");

      const driftWarns = getWarnCalls(api).filter((c) =>
        String(c[0]).includes("Gateway route-hash changed"),
      );
      expect(driftWarns).toHaveLength(0);
    });
  });
});
