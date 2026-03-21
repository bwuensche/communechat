/**
 * Streaming — REST and SSE/NDJSON streaming modes for message delivery.
 *
 * Mode A (REST): Three-step POST flow (start → push → end).
 * Mode B (SSE/GenUI): Single NDJSON request via TransformStream.
 */
import type { CommuneRuntime } from "./runtime.js";
import type {
  StreamOptions,
  StreamHandle,
  ComponentEvent,
} from "./types/plugin-sdk.js";
import type { CommunePluginConfig } from "./config.js";
import { getDefaultAccountId } from "./threading.js";

// ─── REST Streaming (Mode A) ────────────────────────────────────────

async function startRestStream(
  runtime: CommuneRuntime,
  channelId: string,
): Promise<StreamHandle> {
  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(
    accountId,
    `channels/${channelId}/messages/stream`,
    { method: "POST" },
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to start stream: ${res.status} ${err}`);
  }

  const { streamId, messageId } = (await res.json()) as {
    streamId: string;
    messageId: string;
  };

  let ended = false;

  return {
    streamId,
    messageId,

    async pushChunk(text: string): Promise<void> {
      if (ended) throw new Error("Stream already ended");
      const r = await runtime.http.fetch(
        accountId,
        `messages/stream/${streamId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: text }),
        },
      );
      if (!r.ok) {
        const err = await r.text();
        throw new Error(`Failed to push chunk: ${r.status} ${err}`);
      }
    },

    async pushComponent(_component: ComponentEvent): Promise<void> {
      // REST mode does not support component streaming; this is a no-op.
    },

    async end(options?: { components?: unknown[] }): Promise<void> {
      if (ended) return;
      ended = true;
      const body = options?.components
        ? JSON.stringify({ components: options.components })
        : undefined;
      const headers: Record<string, string> = {};
      if (body) headers["Content-Type"] = "application/json";

      const r = await runtime.http.fetch(
        accountId,
        `messages/stream/${streamId}/end`,
        { method: "POST", headers, body },
      );
      if (!r.ok) {
        const err = await r.text();
        throw new Error(`Failed to end stream: ${r.status} ${err}`);
      }
    },

    async abort(): Promise<void> {
      if (ended) return;
      ended = true;
      // Best-effort abort — end without components
      await runtime.http
        .fetch(accountId, `messages/stream/${streamId}/end`, {
          method: "POST",
        })
        .catch(() => {
          // Ignore abort errors — stream may already be gone
        });
    },
  };
}

// ─── SSE / NDJSON Streaming (Mode B) ────────────────────────────────

/**
 * Write an NDJSON line to the writer. Each event is a single JSON line
 * terminated by a newline character.
 */
function ndjsonLine(event: Record<string, unknown>): string {
  return JSON.stringify(event) + "\n";
}

// ─── SSE Response Parsing ───────────────────────────────────────────

/** A parsed SSE frame from a text/event-stream response. */
export interface SSEFrame {
  event: string;
  data: Record<string, unknown>;
  id?: string;
}

/**
 * Parse a single SSE frame string into a structured SSEFrame.
 * Expects format: `event: ...\ndata: ...\n[id: ...]\n`
 */
export function parseSSEFrame(frame: string): SSEFrame | null {
  let event = "";
  let data = "";
  let id: string | undefined;

  for (const line of frame.split("\n")) {
    if (line.startsWith("event: ")) {
      event = line.slice(7);
    } else if (line.startsWith("data: ")) {
      data = line.slice(6);
    } else if (line.startsWith("id: ")) {
      id = line.slice(4);
    }
  }

  if (!event) return null;

  let parsed: Record<string, unknown> = {};
  if (data) {
    try {
      parsed = JSON.parse(data) as Record<string, unknown>;
    } catch {
      parsed = { raw: data };
    }
  }

  return { event, data: parsed, ...(id !== undefined && { id }) };
}

/**
 * Async generator that yields SSEFrame objects from a ReadableStream body.
 * Buffers chunks and splits on double-newline (SSE frame delimiter).
 */
export async function* readSSEFrames(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SSEFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // Split on double-newline (SSE frame boundary)
      const frames = buffer.split("\n\n");
      // Keep the last partial frame in the buffer
      buffer = frames.pop() ?? "";

      for (const raw of frames) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const frame = parseSSEFrame(trimmed);
        if (frame) yield frame;
      }
    }

    // Process any remaining buffered data
    if (buffer.trim()) {
      const frame = parseSSEFrame(buffer.trim());
      if (frame) yield frame;
    }
  } finally {
    reader.releaseLock();
  }
}

async function startSseStream(
  runtime: CommuneRuntime,
  channelId: string,
): Promise<StreamHandle> {
  const accountId = getDefaultAccountId(runtime);

  // Create a TransformStream pair: we write NDJSON lines to the writer,
  // and the readable side becomes the request body.
  const { readable, writable } = new TransformStream<string, string>();
  const writer = writable.getWriter();

  let streamId = "";
  let messageId = "";
  let ended = false;

  // The stream:start event is the first line
  const startLine = ndjsonLine({ event: "stream:start" });

  // We need to send the start line and also capture the response which
  // will contain the streamId and messageId. The fetch call is
  // non-blocking since we keep writing to the body.
  const encoder = new TextEncoder();

  // We use a separate ReadableStream that lets us inject the start line
  // before piping the transform stream.
  const bodyStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(startLine));
      const reader = readable.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(encoder.encode(value));
        }
      } finally {
        controller.close();
      }
    },
  });

  // Fire the SSE request — response comes back after the server processes
  // the stream:start event.
  const fetchPromise = runtime.http.fetch(
    accountId,
    `channels/${channelId}/messages/stream/sse`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-ndjson" },
      body: bodyStream,
      // Prevent buffering
      // @ts-expect-error -- duplex needed for streaming bodies
      duplex: "half",
    },
  );

  // The response arrives once the server has processed stream:start.
  // The response is SSE (text/event-stream), NOT JSON.
  const res = await fetchPromise;
  if (!res.ok) {
    await writer.close().catch(() => {});
    const err = await res.text();
    throw new Error(`Failed to start SSE stream: ${res.status} ${err}`);
  }

  // The response body is an SSE stream. Read the first frame to get
  // streamId/messageId from the stream:started event.
  if (!res.body) {
    await writer.close().catch(() => {});
    throw new Error("SSE response has no body");
  }

  const sseFrames = readSSEFrames(res.body);
  const firstResult = await sseFrames.next();

  if (firstResult.done || firstResult.value.event !== "stream:started") {
    await writer.close().catch(() => {});
    throw new Error(
      `Expected stream:started event, got: ${firstResult.done ? "end of stream" : firstResult.value.event}`,
    );
  }

  streamId = firstResult.value.data.streamId as string;
  messageId = firstResult.value.data.messageId as string;

  // Fire-and-forget: consume remaining SSE acks to prevent backpressure.
  // Acks are informational — we don't act on them.
  void (async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      for await (const _frame of sseFrames) {
        // drain
      }
    } catch {
      // Stream closed or errored — expected during abort
    }
  })();

  return {
    streamId,
    messageId,

    async pushChunk(text: string): Promise<void> {
      if (ended) throw new Error("Stream already ended");
      await writer.write(
        ndjsonLine({ event: "text:delta", data: { delta: text } }),
      );
    },

    async pushComponent(component: ComponentEvent): Promise<void> {
      if (ended) throw new Error("Stream already ended");
      await writer.write(
        ndjsonLine({ event: component.type, data: component.data ?? {} }),
      );
    },

    async end(options?: { components?: unknown[] }): Promise<void> {
      if (ended) return;
      ended = true;
      // If there are final components, write them before ending
      if (options?.components) {
        for (const comp of options.components) {
          await writer.write(
            ndjsonLine({
              event: "block:add",
              data: comp as Record<string, unknown>,
            }),
          );
        }
      }
      await writer.write(ndjsonLine({ event: "stream:end" }));
      await writer.close();
    },

    async abort(): Promise<void> {
      if (ended) return;
      ended = true;
      // Signal the backend to finalize with accumulated content
      await writer.write(ndjsonLine({ event: "stream:error" })).catch(() => {});
      await writer.close().catch(() => {});
    },
  };
}

// ─── Public API ─────────────────────────────────────────────────────

/**
 * Start a message stream. Selects REST or SSE mode based on plugin config
 * and the explicit mode option.
 */
export async function startStream(
  runtime: CommuneRuntime,
  options: StreamOptions,
  pluginConfig: CommunePluginConfig,
): Promise<StreamHandle> {
  const channelId = options.target.id;

  // Explicit mode takes priority; otherwise use GenUI config
  const mode = options.mode ?? (pluginConfig.enableGenui ? "sse" : "rest");

  if (mode === "sse") {
    return startSseStream(runtime, channelId);
  }
  return startRestStream(runtime, channelId);
}
