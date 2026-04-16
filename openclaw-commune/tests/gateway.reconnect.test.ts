import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  performReconnectBackfill,
  getAccountState,
  _resetGatewayStateForTests,
} from "../src/gateway.js";
import type { CommuneRuntime } from "../src/runtime.js";
import type { InboundMessage, PluginAPI } from "../src/types/plugin-sdk.js";

// ─── Fixtures ────────────────────────────────────────────────────────

const openConfig = {
  channels: {
    commune: {
      accounts: {
        default: {
          token: "cmc_test123",
          baseUrl: "https://commune.example.com",
        },
      },
      serverPolicy: "open",
      servers: {},
      dm: { policy: "open" },
    },
  },
};

function mockApi(cfg: Record<string, unknown> = openConfig): PluginAPI {
  return {
    id: "commune",
    config: cfg,
    runtime: { channel: {} },
    registerChannel: vi.fn(),
    registerTool: vi.fn(),
    registerService: vi.fn(),
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  };
}

interface FakeFetchCall {
  path: string;
  init?: RequestInit;
}

function makeFakeRuntime(
  api: PluginAPI,
  fetchImpl: (
    accountId: string,
    path: string,
    init?: RequestInit,
  ) => Promise<Response>,
): { runtime: CommuneRuntime; fetchCalls: FakeFetchCall[] } {
  const fetchCalls: FakeFetchCall[] = [];
  const wrappedFetch = async (
    accountId: string,
    path: string,
    init?: RequestInit,
  ) => {
    fetchCalls.push({ path, init });
    return fetchImpl(accountId, path, init);
  };

  const runtime: CommuneRuntime = {
    api,
    http: {
      fetch: wrappedFetch,
      upload: vi.fn(),
    },
    ws: new Map(),
    cache: {
      selfInfo: new Map(),
      servers: new Map(),
    },
    forwardAuth: null,
  };
  return { runtime, fetchCalls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeRawMessage(id: string, channelId: string, content: string) {
  return {
    id,
    channelId,
    serverId: "server-1",
    authorId: "user-42",
    author: { username: "alice", displayName: "Alice" },
    content,
    createdAt: "2026-04-13T10:00:00Z",
  };
}

// ─── Tests ────────────────────────────────────────────────────────────

describe("gateway reconnect backfill", () => {
  beforeEach(() => {
    _resetGatewayStateForTests();
  });

  afterEach(() => {
    _resetGatewayStateForTests();
  });

  it("no-op when the channel cursor map is empty (first connect path)", async () => {
    const api = mockApi();
    const fetchImpl = vi.fn();
    const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);

    // No cursor entries seeded — simulates first connect.
    await performReconnectBackfill(runtime, "default", () => {});

    expect(fetchCalls).toHaveLength(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fetches and applies messages newer than the cursor for a single channel", async () => {
    const api = mockApi();

    const fetchImpl = vi.fn(async (_accountId, path) => {
      // First + only page.
      expect(path).toContain("channels/chan-1/messages");
      expect(path).toContain("after=msg-1");
      expect(path).toContain("limit=100");
      return jsonResponse({
        messages: [
          makeRawMessage("msg-2", "chan-1", "two"),
          makeRawMessage("msg-3", "chan-1", "three"),
          makeRawMessage("msg-4", "chan-1", "four"),
        ],
        hasMore: false,
      });
    });

    const { runtime } = makeFakeRuntime(api, fetchImpl);
    const state = getAccountState("default");
    state.lastSeenByChannel.set("chan-1", { id: "msg-1", seenAt: Date.now() });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(received).toHaveLength(3);
    expect(received.map((m) => m.id)).toEqual(["msg-2", "msg-3", "msg-4"]);
    // Cursor advanced to the last applied message.
    expect(state.lastSeenByChannel.get("chan-1")?.id).toBe("msg-4");
  });

  it("filters out the anchor message when the server returns it (L025)", async () => {
    // F061 Manual Verification: the gateway's `after=<id>` cursor uses `gt`
    // on createdAt, but JS Date round-trips lose microsecond precision
    // (LEARNINGS.md L025). In practice the anchor row can come back as the
    // first element of the response. The plugin must filter it out so it
    // doesn't re-emit to the agent as a duplicate.
    const api = mockApi();

    const fetchImpl = vi.fn(async () => {
      return jsonResponse({
        messages: [
          // Anchor message re-included by the server (L025 quirk)
          makeRawMessage("msg-anchor", "chan-1", "anchor"),
          makeRawMessage("msg-new-1", "chan-1", "one"),
          makeRawMessage("msg-new-2", "chan-1", "two"),
        ],
        hasMore: false,
      });
    });

    const { runtime } = makeFakeRuntime(api, fetchImpl);
    const state = getAccountState("default");
    state.lastSeenByChannel.set("chan-1", {
      id: "msg-anchor",
      seenAt: Date.now(),
    });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    expect(received.map((m) => m.id)).toEqual(["msg-new-1", "msg-new-2"]);
    // Cursor advances past the real new tail, not the anchor.
    expect(state.lastSeenByChannel.get("chan-1")?.id).toBe("msg-new-2");
  });

  it("paginates multiple pages and stops when hasMore is false", async () => {
    const api = mockApi();

    let call = 0;
    const fetchImpl = vi.fn(async (_accountId, path) => {
      call++;
      if (call === 1) {
        expect(path).toContain("after=msg-0");
        return jsonResponse({
          messages: [
            makeRawMessage("msg-1", "chan-1", "a"),
            makeRawMessage("msg-2", "chan-1", "b"),
          ],
          hasMore: true,
        });
      }
      expect(path).toContain("after=msg-2");
      return jsonResponse({
        messages: [makeRawMessage("msg-3", "chan-1", "c")],
        hasMore: false,
      });
    });

    const { runtime } = makeFakeRuntime(api, fetchImpl);
    const state = getAccountState("default");
    state.lastSeenByChannel.set("chan-1", { id: "msg-0", seenAt: Date.now() });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(received.map((m) => m.id)).toEqual(["msg-1", "msg-2", "msg-3"]);
    expect(state.lastSeenByChannel.get("chan-1")?.id).toBe("msg-3");
  });

  it("bails out with a single warning when gap exceeds 500 messages", async () => {
    const api = mockApi();

    // Server keeps replying with full pages of 100 + hasMore=true.
    // After 5 pages (500 messages), we must stop and log a warning.
    let page = 0;
    const fetchImpl = vi.fn(async () => {
      page++;
      const messages = Array.from({ length: 100 }, (_, i) =>
        makeRawMessage(`msg-${page}-${i}`, "chan-1", "x"),
      );
      return jsonResponse({ messages, hasMore: true });
    });

    const { runtime } = makeFakeRuntime(api, fetchImpl);
    const state = getAccountState("default");
    state.lastSeenByChannel.set("chan-1", {
      id: "msg-seed",
      seenAt: Date.now(),
    });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    // The loop fetches pages until totalFetched >= 500, then bails.
    expect(fetchImpl).toHaveBeenCalledTimes(5);
    expect(received).toHaveLength(500);

    // Exactly one "gap exceeds 500 messages" warning.
    const warnings = (api.logger.warn as unknown as ReturnType<typeof vi.fn>)
      .mock.calls;
    const overflowWarnings = warnings.filter((c) =>
      String(c[0]).includes("gap exceeds 500 messages"),
    );
    expect(overflowWarnings).toHaveLength(1);
  });

  it("bails out with a warning when the last-seen message is older than 1 hour", async () => {
    const api = mockApi();
    const fetchImpl = vi.fn();
    const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);

    const state = getAccountState("default");
    state.lastSeenByChannel.set("chan-1", {
      id: "msg-1",
      seenAt: Date.now() - 2 * 60 * 60 * 1000,
    });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    expect(fetchCalls).toHaveLength(0);
    expect(received).toHaveLength(0);

    const warnings = (api.logger.warn as unknown as ReturnType<typeof vi.fn>)
      .mock.calls;
    const gapWarnings = warnings.filter((c) =>
      String(c[0]).includes("gap exceeds 1 hour"),
    );
    expect(gapWarnings).toHaveLength(1);
  });

  it("isolates per-channel failures — one channel's throw does not break peers", async () => {
    const api = mockApi();

    const fetchImpl = vi.fn(async (_accountId, path) => {
      if (path.includes("chan-a")) {
        throw new Error("network blew up");
      }
      return jsonResponse({
        messages: [
          makeRawMessage("msg-b-2", "chan-b", "hi"),
          makeRawMessage("msg-b-3", "chan-b", "hi"),
        ],
        hasMore: false,
      });
    });

    const { runtime } = makeFakeRuntime(api, fetchImpl);
    const state = getAccountState("default");
    const now = Date.now();
    state.lastSeenByChannel.set("chan-a", { id: "msg-a-1", seenAt: now });
    state.lastSeenByChannel.set("chan-b", { id: "msg-b-1", seenAt: now });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    // Channel B succeeded — its 2 messages were delivered.
    const bMessages = received.filter((m) => m.channelId === "chan-b");
    expect(bMessages.map((m) => m.id)).toEqual(["msg-b-2", "msg-b-3"]);

    // Channel A failed but was caught + logged; no messages delivered.
    const aMessages = received.filter((m) => m.channelId === "chan-a");
    expect(aMessages).toHaveLength(0);

    // A warning was logged for channel A.
    const warnings = (api.logger.warn as unknown as ReturnType<typeof vi.fn>)
      .mock.calls;
    const failureWarnings = warnings.filter(
      (c) =>
        String(c[0]).includes("Reconnect backfill fetch failed") &&
        String(JSON.stringify(c[1])).includes("chan-a"),
    );
    expect(failureWarnings.length).toBeGreaterThanOrEqual(1);

    // Cursor for B advanced, A unchanged.
    expect(state.lastSeenByChannel.get("chan-b")?.id).toBe("msg-b-3");
    expect(state.lastSeenByChannel.get("chan-a")?.id).toBe("msg-a-1");
  });

  it("logs a warning and skips the channel when the HTTP response is non-ok", async () => {
    const api = mockApi();
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
    const { runtime } = makeFakeRuntime(api, fetchImpl);

    const state = getAccountState("default");
    state.lastSeenByChannel.set("chan-1", { id: "msg-1", seenAt: Date.now() });

    const received: InboundMessage[] = [];
    await performReconnectBackfill(runtime, "default", (m) => received.push(m));

    expect(received).toHaveLength(0);
    expect(state.lastSeenByChannel.get("chan-1")?.id).toBe("msg-1");
    const warnings = (api.logger.warn as unknown as ReturnType<typeof vi.fn>)
      .mock.calls;
    expect(
      warnings.some((c) =>
        String(c[0]).includes("Reconnect backfill fetch failed"),
      ),
    ).toBe(true);
  });

  it("retries after a 429 with Retry-After and delivers messages on success", async () => {
    vi.useFakeTimers();
    try {
      const api = mockApi();

      let call = 0;
      const fetchImpl = vi.fn(async () => {
        call++;
        if (call === 1) {
          return new Response("slow", {
            status: 429,
            headers: { "Retry-After": "1" },
          });
        }
        return jsonResponse({
          messages: [
            makeRawMessage("msg-2", "chan-1", "hello"),
            makeRawMessage("msg-3", "chan-1", "world"),
          ],
          hasMore: false,
        });
      });

      const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);
      const state = getAccountState("default");
      state.lastSeenByChannel.set("chan-1", {
        id: "msg-1",
        seenAt: Date.now(),
      });

      const received: InboundMessage[] = [];
      const promise = performReconnectBackfill(runtime, "default", (m) =>
        received.push(m),
      );

      // After one macrotask, the first fetch has fired.
      await Promise.resolve();
      await Promise.resolve();
      expect(fetchCalls).toHaveLength(1);

      // Advance past the 1s retry-after — second fetch should fire.
      await vi.advanceTimersByTimeAsync(1000);
      await promise;

      expect(fetchCalls).toHaveLength(2);
      expect(received.map((m) => m.id)).toEqual(["msg-2", "msg-3"]);

      const infoCalls = (api.logger.info as unknown as ReturnType<typeof vi.fn>)
        .mock.calls;
      expect(
        infoCalls.some((c) =>
          String(c[0]).includes("Reconnect backfill throttled"),
        ),
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("enforces a minimum floor so Retry-After: 0 does not trigger instant retry", async () => {
    vi.useFakeTimers();
    try {
      const api = mockApi();

      let call = 0;
      const fetchImpl = vi.fn(async () => {
        call++;
        if (call === 1) {
          return new Response("slow", {
            status: 429,
            headers: { "Retry-After": "0" },
          });
        }
        return jsonResponse({
          messages: [makeRawMessage("msg-2", "chan-1", "hello")],
          hasMore: false,
        });
      });

      const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);
      const state = getAccountState("default");
      state.lastSeenByChannel.set("chan-1", {
        id: "msg-1",
        seenAt: Date.now(),
      });

      const received: InboundMessage[] = [];
      const promise = performReconnectBackfill(runtime, "default", (m) =>
        received.push(m),
      );

      await Promise.resolve();
      await Promise.resolve();
      expect(fetchCalls).toHaveLength(1);

      // Below the 50ms floor — second fetch must NOT have fired yet.
      await vi.advanceTimersByTimeAsync(40);
      expect(fetchCalls).toHaveLength(1);

      // Past the floor — second fetch fires and backfill completes.
      await vi.advanceTimersByTimeAsync(20);
      await promise;

      expect(fetchCalls).toHaveLength(2);
      expect(received.map((m) => m.id)).toEqual(["msg-2"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to exponential wait when 429 has no Retry-After header", async () => {
    vi.useFakeTimers();
    try {
      const api = mockApi();

      let call = 0;
      const fetchImpl = vi.fn(async () => {
        call++;
        if (call === 1) {
          return new Response("slow", { status: 429 });
        }
        return jsonResponse({
          messages: [makeRawMessage("msg-2", "chan-1", "x")],
          hasMore: false,
        });
      });

      const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);
      const state = getAccountState("default");
      state.lastSeenByChannel.set("chan-1", {
        id: "msg-1",
        seenAt: Date.now(),
      });

      const received: InboundMessage[] = [];
      const promise = performReconnectBackfill(runtime, "default", (m) =>
        received.push(m),
      );

      await Promise.resolve();
      await Promise.resolve();
      expect(fetchCalls).toHaveLength(1);

      // Gateway BASE_DELAY_MS is 1000ms. After the fallback wait, retry fires.
      await vi.advanceTimersByTimeAsync(1000);
      await promise;

      expect(fetchCalls).toHaveLength(2);
      expect(received).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up after the 429 retry cap and logs a warning without propagating", async () => {
    vi.useFakeTimers();
    try {
      const api = mockApi();

      const fetchImpl = vi.fn(async () => {
        return new Response("slow", {
          status: 429,
          headers: { "Retry-After": "1" },
        });
      });

      const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);
      const state = getAccountState("default");
      state.lastSeenByChannel.set("chan-1", {
        id: "msg-1",
        seenAt: Date.now(),
      });

      const received: InboundMessage[] = [];
      const promise = performReconnectBackfill(runtime, "default", (m) =>
        received.push(m),
      );

      // Drain through 4 attempts (initial + 3 retries) — each separated by 1s.
      await vi.runAllTimersAsync();
      await promise; // must NOT throw — per-channel isolation.

      // One initial + BACKFILL_MAX_RETRIES_PER_PAGE (3) retries = 4 total.
      expect(fetchCalls).toHaveLength(4);
      expect(received).toHaveLength(0);

      const warnings = (api.logger.warn as unknown as ReturnType<typeof vi.fn>)
        .mock.calls;
      expect(
        warnings.some((c) =>
          String(c[0]).includes("Reconnect backfill throttled past retry cap"),
        ),
      ).toBe(true);
      expect(
        warnings.some((c) =>
          String(c[0]).includes("Reconnect backfill fetch failed"),
        ),
      ).toBe(true);

      // Cursor untouched because nothing was applied.
      expect(state.lastSeenByChannel.get("chan-1")?.id).toBe("msg-1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats 503 like 429 and honors Retry-After", async () => {
    vi.useFakeTimers();
    try {
      const api = mockApi();

      let call = 0;
      const fetchImpl = vi.fn(async () => {
        call++;
        if (call === 1) {
          return new Response("maintenance", {
            status: 503,
            headers: { "Retry-After": "2" },
          });
        }
        return jsonResponse({
          messages: [makeRawMessage("msg-2", "chan-1", "x")],
          hasMore: false,
        });
      });

      const { runtime, fetchCalls } = makeFakeRuntime(api, fetchImpl);
      const state = getAccountState("default");
      state.lastSeenByChannel.set("chan-1", {
        id: "msg-1",
        seenAt: Date.now(),
      });

      const received: InboundMessage[] = [];
      const promise = performReconnectBackfill(runtime, "default", (m) =>
        received.push(m),
      );

      await Promise.resolve();
      await Promise.resolve();
      expect(fetchCalls).toHaveLength(1);

      // Before the 2s retry-after expires — no second fetch.
      await vi.advanceTimersByTimeAsync(1999);
      expect(fetchCalls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await promise;

      expect(fetchCalls).toHaveLength(2);
      expect(received).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
