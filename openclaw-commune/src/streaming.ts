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
  // We parse the response body as NDJSON lines for server acks.
  const res = await fetchPromise;
  if (!res.ok) {
    await writer.close().catch(() => {});
    const err = await res.text();
    throw new Error(`Failed to start SSE stream: ${res.status} ${err}`);
  }

  // Parse the initial response to get streamId/messageId
  const initData = (await res.json()) as {
    streamId: string;
    messageId: string;
  };
  streamId = initData.streamId;
  messageId = initData.messageId;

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
