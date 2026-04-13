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

  // MEDIUM-2 (code review follow-up): error-path regression guards.
  // The production error path at src/outbound.ts:132-135 calls httpError()
  // and throws. Before F061, nothing exercised that path in tests — a
  // regression in httpError() redaction or token-bucket slot accounting
  // would have shipped silently. These three tests lock in the contract.

  it("propagates a redacted error when the gateway returns 500", async () => {
    const errorBodyWithToken =
      "Internal server error: upstream auth failed for Bearer cmc_secret_abc123 (client_secret=topsecret)";
    runtime.http.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve(errorBodyWithToken),
      json: () => Promise.resolve({}),
    });

    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content: "Hello",
    };

    await expect(sendText(runtime, options)).rejects.toThrow(
      /Failed to send message/,
    );

    // Re-run to capture the thrown error and assert redaction.
    runtime.http.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve(errorBodyWithToken),
      json: () => Promise.resolve({}),
    });
    let captured: unknown;
    try {
      await sendText(runtime, options);
    } catch (err) {
      captured = err;
    }
    expect(captured).toBeInstanceOf(Error);
    const message = (captured as Error).message;
    // Contract: response status appears, Bearer token and client_secret are redacted.
    expect(message).toContain("500");
    expect(message).not.toContain("cmc_secret_abc123");
    expect(message).not.toContain("topsecret");
    expect(message).toContain("[REDACTED]");
  });

  it("propagates a 4xx with a structured error body without leaking bodies past 200 chars", async () => {
    // Mimic a Commune gateway 4xx error. httpError truncates to 200 chars.
    const longBody = JSON.stringify({
      code: "PERMISSION_DENIED",
      message: "A".repeat(400),
    });
    runtime.http.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: () => Promise.resolve(longBody),
      json: () => Promise.resolve({}),
    });

    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content: "Denied please",
    };

    let captured: unknown;
    try {
      await sendText(runtime, options);
    } catch (err) {
      captured = err;
    }
    expect(captured).toBeInstanceOf(Error);
    const message = (captured as Error).message;
    expect(message).toContain("403");
    expect(message).toContain("PERMISSION_DENIED");
    // Truncation contract: raw body is ~435 chars; error text body must be
    // truncated to 200 chars + "...". Don't assert exact length (it includes
    // wrapper text); just assert the full 400-A run is not embedded in full.
    expect(message).not.toContain("A".repeat(400));
  });

  it("continues draining the queue when a middle send fails — token slot not leaked", async () => {
    // Three independent sends enqueued in order. Middle one fails with 400
    // (a non-retryable status — see src/send-retry.ts). First and third
    // must still complete successfully, proving the bucket doesn't block
    // on a failed item and the in-flight token accounting is sound (no
    // "missing slot" state after a rejection).
    //
    // We intentionally use 400 rather than 5xx here because the F062
    // retry wrapper in outbound.ts retries 5xx up to 3 times, which would
    // require either 5 mock responses or a 15× more complex timing setup.
    // The assertion we care about is "queue continues after a rejection",
    // which any non-retryable failure demonstrates cleanly.
    const first = {
      ok: true,
      json: () =>
        Promise.resolve({
          message: {
            id: "msg-1",
            channelId: "chan-1",
            createdAt: "2026-03-15T00:00:00Z",
          },
        }),
      text: () => Promise.resolve(""),
    };
    const third = {
      ok: true,
      json: () =>
        Promise.resolve({
          message: {
            id: "msg-3",
            channelId: "chan-1",
            createdAt: "2026-03-15T00:00:00Z",
          },
        }),
      text: () => Promise.resolve(""),
    };
    const middleFailure = {
      ok: false,
      status: 400,
      text: () => Promise.resolve("invalid request"),
      json: () => Promise.resolve({}),
    };
    runtime.http.fetch = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(middleFailure)
      .mockResolvedValueOnce(third);

    const opts = (content: string): SendOptions => ({
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content,
    });

    // Enqueue all three. They all fit within the default burst of 20.
    const p1 = sendText(runtime, opts("first"));
    const p2 = sendText(runtime, opts("middle"));
    const p3 = sendText(runtime, opts("third"));

    const r1 = await p1;
    expect(r1.messageId).toBe("msg-1");

    await expect(p2).rejects.toThrow(/400/);

    const r3 = await p3;
    expect(r3.messageId).toBe("msg-3");

    // All three fetches happened, in order.
    expect(runtime.http.fetch).toHaveBeenCalledTimes(3);
  });

  it("retries a 5xx response and eventually succeeds with the SAME nonce", async () => {
    // F062 retry contract: a transient 5xx must retry with the same nonce
    // so the gateway's (scope_type, scope_id, author_id, nonce) dedup can
    // return the stored row if the server actually committed the first
    // attempt. We verify the same nonce is sent on every attempt.
    const success = {
      ok: true,
      json: () =>
        Promise.resolve({
          message: {
            id: "msg-retry-ok",
            channelId: "chan-1",
            createdAt: "2026-03-15T00:00:00Z",
          },
        }),
      text: () => Promise.resolve(""),
    };
    const transient = {
      ok: false,
      status: 503,
      text: () => Promise.resolve("service unavailable"),
      json: () => Promise.resolve({}),
    };
    runtime.http.fetch = vi
      .fn()
      .mockResolvedValueOnce(transient)
      .mockResolvedValueOnce(transient)
      .mockResolvedValueOnce(success);

    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content: "flaky network",
      nonce: "caller-supplied-nonce-xyz",
    };

    const result = await sendText(runtime, options);

    expect(result.messageId).toBe("msg-retry-ok");
    // The fetch was invoked 3 times: fail, fail, succeed.
    expect(runtime.http.fetch).toHaveBeenCalledTimes(3);

    // Every attempt MUST carry the same nonce — this is the F062
    // idempotency invariant the retry path promises.
    const calls = (runtime.http.fetch as ReturnType<typeof vi.fn>).mock.calls;
    for (let i = 0; i < 3; i++) {
      const body = JSON.parse(calls[i]![2].body);
      expect(body.nonce).toBe("caller-supplied-nonce-xyz");
      expect(body.content).toBe("flaky network");
    }
  });

  it("gives up on a 5xx after exhausting the retry budget", async () => {
    // 3 attempts, all fail — the caller receives the final HttpStatusError.
    const transient = {
      ok: false,
      status: 500,
      text: () => Promise.resolve("internal error"),
      json: () => Promise.resolve({}),
    };
    runtime.http.fetch = vi.fn().mockResolvedValue(transient);

    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content: "always fails",
    };

    await expect(sendText(runtime, options)).rejects.toThrow(/500/);
    // 3 attempts total = first try + 2 retries (default maxAttempts: 3)
    expect(runtime.http.fetch).toHaveBeenCalledTimes(3);
  });

  it("does NOT retry on a 4xx error (non-retryable)", async () => {
    const unauth = {
      ok: false,
      status: 401,
      text: () => Promise.resolve("unauthorized"),
      json: () => Promise.resolve({}),
    };
    runtime.http.fetch = vi.fn().mockResolvedValue(unauth);

    const options: SendOptions = {
      target: { type: "channel", id: "chan-1", serverId: "s1" },
      content: "bad auth",
    };

    await expect(sendText(runtime, options)).rejects.toThrow(/401/);
    // Non-retryable — exactly one attempt.
    expect(runtime.http.fetch).toHaveBeenCalledTimes(1);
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
