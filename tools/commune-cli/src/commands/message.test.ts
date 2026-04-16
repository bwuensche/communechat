import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { sendMessage, listMessages } from "./message";

// ===========================================================================
// sendMessage
// ===========================================================================

describe("sendMessage", () => {
  it("POSTs content + nonce to /api/v1/channels/:id/messages", async () => {
    const captured: { url?: string; method?: string; body?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body as string;
        return makeJsonResponse(
          201,
          { id: "msg_1", content: "hello", channelId: "ch_abc" },
          { "x-request-id": "req_send" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await sendMessage(client, {
      channelId: "ch_abc",
      content: "hello",
      nonce: "deadbeef",
    });

    expect(captured.url).toBe(
      "http://localhost:3000/api/v1/channels/ch_abc/messages",
    );
    expect(captured.method).toBe("POST");
    expect(JSON.parse(captured.body ?? "")).toEqual({
      content: "hello",
      nonce: "deadbeef",
    });
    expect(result.requestId).toBe("req_send");
    expect(result.data).toMatchObject({ id: "msg_1" });
  });

  it("omits nonce when not provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, { id: "msg_2" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await sendMessage(client, { channelId: "ch_abc", content: "hi" });
    expect(JSON.parse(capturedBody ?? "")).toEqual({ content: "hi" });
  });

  it("maps 400 → E_VALIDATION", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(400, {
        code: "INVALID_CONTENT",
        message: "content too long",
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      sendMessage(client, { channelId: "ch_abc", content: "x" }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it("maps 403 → E_AUTH", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { message: "no perms" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      sendMessage(client, { channelId: "ch_abc", content: "x" }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it.each([
    [404, "E_NOT_FOUND", 5],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      sendMessage(client, { channelId: "ch_abc", content: "x" }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      sendMessage(client, { channelId: "ch_abc", content: "x" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// listMessages
// ===========================================================================

describe("listMessages", () => {
  it("GETs with limit + before params and unwraps {messages: [...]}", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          messages: [
            { id: "msg_1", content: "a" },
            { id: "msg_2", content: "b" },
          ],
          hasMore: false,
          firstUnreadMessageId: null,
        },
        { "x-request-id": "req_list" },
      );
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listMessages(client, {
      channelId: "ch_abc",
      limit: 20,
      before: "msg_xyz",
    });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/channels/ch_abc/messages?limit=20&before=msg_xyz",
    );
    expect(result.data.items).toHaveLength(2);
    expect(result.requestId).toBe("req_list");
  });

  it("falls back to legacy bare-array response shape", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, [{ id: "msg_1" }, { id: "msg_2" }]),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listMessages(client, {
      channelId: "ch_abc",
      limit: 50,
    });
    expect(result.data.items).toHaveLength(2);
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "CHANNEL_NOT_FOUND" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listMessages(client, { channelId: "ch_missing", limit: 10 }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [401, "E_AUTH", 4],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listMessages(client, { channelId: "ch_abc", limit: 10 }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listMessages(client, { channelId: "ch_abc", limit: 10 }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});
