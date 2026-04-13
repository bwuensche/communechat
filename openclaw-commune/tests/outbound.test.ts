import { describe, it, expect, vi, beforeEach } from "vitest";
import { sendText, sendMedia } from "../src/outbound.js";
import type { CommuneRuntime } from "../src/runtime.js";
import type { SendOptions } from "../src/types/plugin-sdk.js";
import { _resetBuckets } from "../src/send-queue.js";

/**
 * Parse a JSON request body to allow assertions that ignore the auto-generated
 * nonce. Every outbound now carries a crypto.randomUUID nonce, so we can't do
 * equality checks on the raw JSON string.
 */
function parseBody(
  calls: unknown[][],
  callIndex: number,
): Record<string, unknown> {
  const call = calls[callIndex];
  const init = call![2] as { body?: string };
  return JSON.parse(init.body ?? "{}");
}

function createMockRuntime(): CommuneRuntime {
  const mockFetch = vi.fn().mockResolvedValue({
    ok: true,
    json: () =>
      Promise.resolve({
        message: {
          id: "msg-123",
          channelId: "chan-1",
          createdAt: "2026-03-15T00:00:00Z",
        },
      }),
    text: () => Promise.resolve(""),
  });

  const mockUpload = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ file: { id: "file-456" } }),
    text: () => Promise.resolve(""),
  });

  return {
    api: {
      id: "commune",
      config: {},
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
    },
    http: {
      fetch: mockFetch,
      upload: mockUpload,
    },
    ws: new Map([["account-1", {} as WebSocket]]),
    cache: {
      selfInfo: new Map(),
      servers: new Map(),
    },
  };
}

describe("sendText", () => {
  let runtime: CommuneRuntime;

  beforeEach(() => {
    vi.clearAllMocks();
    _resetBuckets();
    runtime = createMockRuntime();
  });

  it("should POST to channels/{id}/messages for channel targets", async () => {
    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "server-1" },
      content: "Hello world",
    };

    const result = await sendText(runtime, options);

    expect(runtime.http.fetch).toHaveBeenCalledWith(
      "account-1",
      "channels/chan-1/messages",
      expect.objectContaining({ method: "POST" }),
    );
    const body = parseBody(
      (runtime.http.fetch as ReturnType<typeof vi.fn>).mock.calls,
      0,
    );
    expect(body.content).toBe("Hello world");
    expect(typeof body.nonce).toBe("string");
    expect(result.messageId).toBe("msg-123");
  });

  it("should resolve conversation then POST for DM targets", async () => {
    // First call resolves conversation, second sends message
    const mockFetch = vi.fn();
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ conversation: { id: "conv-789" } }),
        text: () => Promise.resolve(""),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            message: {
              id: "msg-123",
              channelId: "conv-789",
              createdAt: "2026-03-15T00:00:00Z",
            },
          }),
        text: () => Promise.resolve(""),
      });
    runtime.http.fetch = mockFetch;

    const options: SendOptions = {
      target: { type: "dm", id: "dm-target", userId: "user-42" },
      content: "Hey there",
    };

    const result = await sendText(runtime, options);

    // First call: find-or-create conversation
    expect(mockFetch).toHaveBeenCalledWith(
      "account-1",
      "dm/conversations/find-or-create",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ targetUserId: "user-42" }),
      }),
    );

    // Second call: send message (content + auto-generated nonce)
    const secondCall = mockFetch.mock.calls[1];
    expect(secondCall[0]).toBe("account-1");
    expect(secondCall[1]).toBe("dm/conversations/conv-789/messages");
    const secondBody = JSON.parse(secondCall[2].body);
    expect(secondBody.content).toBe("Hey there");
    expect(typeof secondBody.nonce).toBe("string");

    expect(result.messageId).toBe("msg-123");
  });

  it("should POST to threads/{id}/messages for thread targets", async () => {
    const options: SendOptions = {
      target: { type: "thread", id: "thread-1" },
      content: "Thread reply",
    };

    await sendText(runtime, options);

    expect(runtime.http.fetch).toHaveBeenCalledWith(
      "account-1",
      "threads/thread-1/messages",
      expect.objectContaining({ method: "POST" }),
    );
    const body = parseBody(
      (runtime.http.fetch as ReturnType<typeof vi.fn>).mock.calls,
      0,
    );
    expect(body.content).toBe("Thread reply");
  });

  it("should preserve caller-supplied nonce and include components", async () => {
    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content: "With extras",
      nonce: "nonce-abc",
      components: [{ type: "button", label: "Click" }],
    };

    await sendText(runtime, options);

    const body = parseBody(
      (runtime.http.fetch as ReturnType<typeof vi.fn>).mock.calls,
      0,
    );
    expect(body.nonce).toBe("nonce-abc");
    expect(body.content).toBe("With extras");
    expect(body.components).toEqual([{ type: "button", label: "Click" }]);
  });
});

describe("sendMedia", () => {
  let runtime: CommuneRuntime;

  beforeEach(() => {
    vi.clearAllMocks();
    _resetBuckets();
    runtime = createMockRuntime();
  });

  it("should upload files then send message with fileIds", async () => {
    const file = new File(["test content"], "test.txt", {
      type: "text/plain",
    });

    const options = {
      target: { type: "channel" as const, id: "chan-1", serverId: "s1" },
      content: "Check this out",
      files: [file],
    };

    const result = await sendMedia(runtime, options);

    // Upload call
    expect(runtime.http.upload).toHaveBeenCalledWith(
      "account-1",
      "channels/chan-1/files",
      expect.any(FormData),
    );

    // Message send call (with fileIds and auto-generated nonce)
    expect(runtime.http.fetch).toHaveBeenCalledWith(
      "account-1",
      "channels/chan-1/messages",
      expect.objectContaining({ method: "POST" }),
    );
    const body = parseBody(
      (runtime.http.fetch as ReturnType<typeof vi.fn>).mock.calls,
      0,
    );
    expect(body.content).toBe("Check this out");
    expect(body.fileIds).toEqual(["file-456"]);
    expect(typeof body.nonce).toBe("string");

    expect(result.messageId).toBe("msg-123");
  });
});
