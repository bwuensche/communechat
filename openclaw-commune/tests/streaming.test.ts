/**
 * Tests for streaming module — REST and SSE/NDJSON modes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock runtime ───────────────────────────────────────────────────

interface MockResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

function createMockRuntime(fetchResponses: MockResponse[] = []) {
  let callIndex = 0;
  const fetchCalls: Array<{
    accountId: string;
    path: string;
    init?: RequestInit;
  }> = [];

  return {
    runtime: {
      api: {} as unknown,
      http: {
        fetch: vi.fn(
          async (
            accountId: string,
            path: string,
            init?: RequestInit,
          ): Promise<MockResponse> => {
            fetchCalls.push({ accountId, path, init });
            const response = fetchResponses[callIndex];
            callIndex++;
            if (!response) {
              return {
                ok: true,
                status: 200,
                json: async () => ({}),
                text: async () => "",
              };
            }
            return response;
          },
        ),
        upload: vi.fn(),
      },
      ws: new Map([["account-1", {} as WebSocket]]),
      cache: {
        selfInfo: new Map(),
        servers: new Map(),
      },
    },
    fetchCalls,
  };
}

function okJson(data: unknown): MockResponse {
  return {
    ok: true,
    status: 200,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

function errorResponse(status: number, message: string): MockResponse {
  return {
    ok: false,
    status,
    json: async () => ({ error: message }),
    text: async () => message,
  };
}

// ─── REST streaming tests ───────────────────────────────────────────

describe("REST streaming", () => {
  // We need to mock the runtime module so imports resolve
  vi.mock("../src/threading.js", () => ({
    getDefaultAccountId: vi.fn((runtime: any) => {
      const firstWs = runtime.ws.keys().next();
      if (!firstWs.done) return firstWs.value;
      throw new Error("No Commune account connected");
    }),
  }));

  // Import after mocks
  let startStream: typeof import("../src/streaming.js").startStream;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import("../src/streaming.js");
    startStream = mod.startStream;
  });

  it("should start a REST stream and return a StreamHandle", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    expect(handle.streamId).toBe("stream-123");
    expect(handle.messageId).toBe("msg-456");
    expect(runtime.http.fetch).toHaveBeenCalledWith(
      "account-1",
      "channels/chan-1/messages/stream",
      { method: "POST" },
    );
  });

  it("should push chunks via POST to stream endpoint", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
      okJson({ totalLength: 5 }),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.pushChunk("hello");

    expect(runtime.http.fetch).toHaveBeenCalledTimes(2);
    const secondCall = runtime.http.fetch.mock.calls[1];
    expect(secondCall[1]).toBe("messages/stream/stream-123");
    expect(secondCall[2]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ content: "hello" }),
    });
  });

  it("should end the stream via POST to end endpoint", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
      okJson({ messageId: "msg-456" }),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.end();

    expect(runtime.http.fetch).toHaveBeenCalledTimes(2);
    const endCall = runtime.http.fetch.mock.calls[1];
    expect(endCall[1]).toBe("messages/stream/stream-123/end");
    expect(endCall[2]).toMatchObject({ method: "POST" });
  });

  it("should end the stream with components", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
      okJson({ messageId: "msg-456" }),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    const components = [{ type: "button", label: "Click" }];
    await handle.end({ components });

    const endCall = runtime.http.fetch.mock.calls[1];
    expect(JSON.parse(endCall[2].body as string)).toEqual({
      components,
    });
  });

  it("should throw if pushing after end", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
      okJson({}),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.end();
    await expect(handle.pushChunk("late")).rejects.toThrow(
      "Stream already ended",
    );
  });

  it("should throw on start failure", async () => {
    const { runtime } = createMockRuntime([
      errorResponse(409, "STREAM_CONFLICT"),
    ]);

    await expect(
      startStream(
        runtime as any,
        { target: { type: "channel", id: "chan-1" } },
        {
          baseUrl: "http://test",
          enableGenui: false,
          enableArtifacts: true,
          enableEffects: true,
          enableVoice: false,
        },
      ),
    ).rejects.toThrow("Failed to start stream: 409");
  });

  it("should abort gracefully", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
      okJson({}),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.abort();

    // Should be idempotent
    await handle.abort();
    await handle.end(); // Should be a no-op after abort
  });

  it("should not send directly after end", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "stream-123", messageId: "msg-456" }),
      okJson({}),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.end();

    // Calling end again should be a no-op (not double-end)
    await handle.end();
    // Only 2 fetch calls: start + first end
    expect(runtime.http.fetch).toHaveBeenCalledTimes(2);
  });
});

// ─── NDJSON format tests ────────────────────────────────────────────

describe("NDJSON line formatting", () => {
  it("should produce valid NDJSON lines for stream events", () => {
    // Test that our NDJSON events are single-line JSON terminated by newline
    const events = [
      { event: "stream:start" },
      { event: "text:delta", data: { delta: "Hello " } },
      { event: "text:delta", data: { delta: "world" } },
      { event: "component:start", data: { container: { type: "card" } } },
      { event: "block:add", data: { type: "text", content: "inside" } },
      { event: "block:end" },
      { event: "component:end" },
      { event: "stream:end" },
    ];

    for (const event of events) {
      const line = JSON.stringify(event) + "\n";

      // Must end with newline
      expect(line.endsWith("\n")).toBe(true);

      // Must be valid JSON when trimmed
      const parsed = JSON.parse(line.trim());
      expect(parsed.event).toBe(event.event);

      // Must be a single line (no embedded newlines except the trailing one)
      expect(line.trim().includes("\n")).toBe(false);
    }
  });

  it("should escape content with special characters in NDJSON", () => {
    const event = {
      event: "text:delta",
      data: { delta: 'line1\nline2\t"quoted"' },
    };
    const line = JSON.stringify(event) + "\n";
    const parsed = JSON.parse(line.trim());
    expect(parsed.data.delta).toBe('line1\nline2\t"quoted"');
  });
});

// ─── Mode selection tests ───────────────────────────────────────────

describe("stream mode selection", () => {
  vi.mock("../src/threading.js", () => ({
    getDefaultAccountId: vi.fn((runtime: any) => {
      const firstWs = runtime.ws.keys().next();
      if (!firstWs.done) return firstWs.value;
      throw new Error("No Commune account connected");
    }),
  }));

  let startStream: typeof import("../src/streaming.js").startStream;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import("../src/streaming.js");
    startStream = mod.startStream;
  });

  it("should use REST mode when genui is disabled and no explicit mode", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "s1", messageId: "m1" }),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" } },
      {
        baseUrl: "http://test",
        enableGenui: false,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    // REST mode makes a simple POST to start
    expect(runtime.http.fetch).toHaveBeenCalledWith(
      "account-1",
      "channels/chan-1/messages/stream",
      { method: "POST" },
    );
    expect(handle.streamId).toBe("s1");
  });

  it("should use REST mode when explicit mode is rest even if genui enabled", async () => {
    const { runtime } = createMockRuntime([
      okJson({ streamId: "s1", messageId: "m1" }),
    ]);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "rest" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    expect(runtime.http.fetch).toHaveBeenCalledWith(
      "account-1",
      "channels/chan-1/messages/stream",
      { method: "POST" },
    );
    expect(handle.streamId).toBe("s1");
  });
});
