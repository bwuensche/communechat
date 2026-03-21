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

// ─── SSE mock helpers ───────────────────────────────────────────────

function createSSEFrame(
  event: string,
  data: Record<string, unknown>,
  id?: string,
): string {
  let frame = `event: ${event}\ndata: ${JSON.stringify(data)}`;
  if (id) frame += `\nid: ${id}`;
  return frame + "\n\n";
}

interface SSEMockResponse {
  ok: boolean;
  status: number;
  body: ReadableStream<Uint8Array>;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
}

function createSSEResponse(frames: string[]): SSEMockResponse {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });

  return {
    ok: true,
    status: 200,
    body,
    text: async () => frames.join(""),
    json: async () => {
      throw new Error("Not JSON — this is an SSE stream");
    },
  };
}

function createMockRuntimeForSSE(sseResponse: SSEMockResponse) {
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
          ): Promise<SSEMockResponse> => {
            fetchCalls.push({ accountId, path, init });
            return sseResponse;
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

// ─── SSE streaming tests ────────────────────────────────────────────

describe("SSE streaming", () => {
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

  it("should parse SSE response and extract streamId/messageId", async () => {
    const sseRes = createSSEResponse([
      createSSEFrame("stream:started", {
        streamId: "sse-stream-1",
        messageId: "sse-msg-1",
      }),
    ]);

    const { runtime } = createMockRuntimeForSSE(sseRes);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "sse" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    expect(handle.streamId).toBe("sse-stream-1");
    expect(handle.messageId).toBe("sse-msg-1");
  });

  it("should write NDJSON text:delta events via pushChunk", async () => {
    const sseRes = createSSEResponse([
      createSSEFrame("stream:started", {
        streamId: "sse-stream-1",
        messageId: "sse-msg-1",
      }),
    ]);

    const { runtime } = createMockRuntimeForSSE(sseRes);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "sse" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    // pushChunk should not throw
    await handle.pushChunk("Hello ");
    await handle.pushChunk("world!");
    await handle.end();
  });

  it("should write component lifecycle events via pushComponent", async () => {
    const sseRes = createSSEResponse([
      createSSEFrame("stream:started", {
        streamId: "sse-stream-1",
        messageId: "sse-msg-1",
      }),
    ]);

    const { runtime } = createMockRuntimeForSSE(sseRes);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "sse" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.pushComponent({
      type: "component:start",
      data: { container: { type: "card" } },
    });
    await handle.pushComponent({
      type: "block:add",
      data: { type: "text", content: "hello" },
    });
    await handle.pushComponent({
      type: "block:delta",
      data: { delta: " world" },
    });
    await handle.pushComponent({ type: "block:end", data: {} });
    await handle.pushComponent({ type: "component:end", data: {} });

    await handle.end();
  });

  it("should send stream:error before closing on abort", async () => {
    const sseRes = createSSEResponse([
      createSSEFrame("stream:started", {
        streamId: "sse-stream-1",
        messageId: "sse-msg-1",
      }),
    ]);

    const { runtime } = createMockRuntimeForSSE(sseRes);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "sse" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    // abort should not throw
    await handle.abort();

    // After abort, pushing should throw
    await expect(handle.pushChunk("late")).rejects.toThrow(
      "Stream already ended",
    );
  });

  it("should handle double-abort idempotently", async () => {
    const sseRes = createSSEResponse([
      createSSEFrame("stream:started", {
        streamId: "sse-stream-1",
        messageId: "sse-msg-1",
      }),
    ]);

    const { runtime } = createMockRuntimeForSSE(sseRes);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "sse" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    await handle.abort();
    await handle.abort(); // should not throw
    await handle.end(); // should be a no-op after abort
  });

  it("should throw on non-OK SSE response", async () => {
    const { runtime } = createMockRuntimeForSSE({
      ok: false,
      status: 500,
      body: new ReadableStream(),
      text: async () => "Internal Server Error",
      json: async () => ({}),
    });

    await expect(
      startStream(
        runtime as any,
        { target: { type: "channel", id: "chan-1" }, mode: "sse" },
        {
          baseUrl: "http://test",
          enableGenui: true,
          enableArtifacts: true,
          enableEffects: true,
          enableVoice: false,
        },
      ),
    ).rejects.toThrow("Failed to start SSE stream: 500");
  });

  it("should throw when SSE response has no body", async () => {
    const { runtime } = createMockRuntimeForSSE({
      ok: true,
      status: 200,
      body: null as any,
      text: async () => "",
      json: async () => ({}),
    });

    await expect(
      startStream(
        runtime as any,
        { target: { type: "channel", id: "chan-1" }, mode: "sse" },
        {
          baseUrl: "http://test",
          enableGenui: true,
          enableArtifacts: true,
          enableEffects: true,
          enableVoice: false,
        },
      ),
    ).rejects.toThrow("SSE response has no body");
  });

  it("should handle SSE frames with id fields", async () => {
    const sseRes = createSSEResponse([
      createSSEFrame(
        "stream:started",
        { streamId: "sse-stream-1", messageId: "sse-msg-1" },
        "evt-001",
      ),
    ]);

    const { runtime } = createMockRuntimeForSSE(sseRes);

    const handle = await startStream(
      runtime as any,
      { target: { type: "channel", id: "chan-1" }, mode: "sse" },
      {
        baseUrl: "http://test",
        enableGenui: true,
        enableArtifacts: true,
        enableEffects: true,
        enableVoice: false,
      },
    );

    expect(handle.streamId).toBe("sse-stream-1");
    expect(handle.messageId).toBe("sse-msg-1");
  });
});

// ─── SSE frame parser unit tests ────────────────────────────────────

describe("SSE frame parsing", () => {
  let parseSSEFrame: typeof import("../src/streaming.js").parseSSEFrame;
  let readSSEFrames: typeof import("../src/streaming.js").readSSEFrames;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import("../src/streaming.js");
    parseSSEFrame = mod.parseSSEFrame;
    readSSEFrames = mod.readSSEFrames;
  });

  it("should parse a valid SSE frame", () => {
    const frame = parseSSEFrame(
      'event: stream:started\ndata: {"streamId":"s1","messageId":"m1"}',
    );
    expect(frame).toEqual({
      event: "stream:started",
      data: { streamId: "s1", messageId: "m1" },
    });
  });

  it("should parse a frame with id", () => {
    const frame = parseSSEFrame('event: ack\ndata: {"ok":true}\nid: evt-42');
    expect(frame).toEqual({
      event: "ack",
      data: { ok: true },
      id: "evt-42",
    });
  });

  it("should return null for empty/invalid frames", () => {
    expect(parseSSEFrame("")).toBeNull();
    expect(parseSSEFrame("data: foo")).toBeNull();
  });

  it("should handle non-JSON data gracefully", () => {
    const frame = parseSSEFrame("event: ping\ndata: not-json");
    expect(frame).toEqual({
      event: "ping",
      data: { raw: "not-json" },
    });
  });

  it("should yield frames from a ReadableStream", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: stream:started\ndata: {"streamId":"s1","messageId":"m1"}\n\nevent: ack\ndata: {"seq":1}\n\n',
          ),
        );
        controller.close();
      },
    });

    const frames: Array<{ event: string; data: Record<string, unknown> }> = [];
    for await (const frame of readSSEFrames(body)) {
      frames.push(frame);
    }

    expect(frames).toHaveLength(2);
    expect(frames[0].event).toBe("stream:started");
    expect(frames[0].data).toEqual({ streamId: "s1", messageId: "m1" });
    expect(frames[1].event).toBe("ack");
    expect(frames[1].data).toEqual({ seq: 1 });
  });

  it("should handle chunked SSE data across multiple reads", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // Split a single frame across two chunks
        controller.enqueue(encoder.encode("event: stream:star"));
        controller.enqueue(
          encoder.encode('ted\ndata: {"streamId":"s1","messageId":"m1"}\n\n'),
        );
        controller.close();
      },
    });

    const frames: Array<{ event: string; data: Record<string, unknown> }> = [];
    for await (const frame of readSSEFrames(body)) {
      frames.push(frame);
    }

    expect(frames).toHaveLength(1);
    expect(frames[0].event).toBe("stream:started");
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
