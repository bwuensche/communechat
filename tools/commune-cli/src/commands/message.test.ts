import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import {
  sendMessage,
  listMessages,
  editMessage,
  deleteMessage,
  reactMessage,
  unreactMessage,
  listReactions,
} from "./message";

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

// ===========================================================================
// editMessage
// ===========================================================================

describe("editMessage", () => {
  it("PATCHes content to /api/v1/messages/:id", async () => {
    const captured: { url?: string; method?: string; body?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body as string;
        return makeJsonResponse(
          200,
          { message: { id: "msg_1", content: "edited" } },
          { "x-request-id": "req_edit" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await editMessage(client, {
      messageId: "msg_1",
      content: "edited",
    });
    expect(captured.url).toBe("http://localhost:3000/api/v1/messages/msg_1");
    expect(captured.method).toBe("PATCH");
    expect(JSON.parse(captured.body ?? "")).toEqual({ content: "edited" });
    expect(result.requestId).toBe("req_edit");
  });

  it("includes components when provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(200, { message: { id: "msg_1" } });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await editMessage(client, {
      messageId: "msg_1",
      content: "x",
      components: [{ type: "text", text: "hi" }],
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      content: "x",
      components: [{ type: "text", text: "hi" }],
    });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        editMessage(client, { messageId: "msg_1", content: "x" }),
      ).rejects.toMatchObject({ code: expectedCode, exitCode: expectedExit });
    },
  );

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      editMessage(client, { messageId: "msg_1", content: "x" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// deleteMessage
// ===========================================================================

describe("deleteMessage", () => {
  it("DELETEs /api/v1/messages/:id", async () => {
    let capturedUrl: string | undefined;
    let capturedMethod: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedMethod = init?.method;
        return makeJsonResponse(
          200,
          { success: true },
          { "x-request-id": "req_del" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await deleteMessage(client, "msg_1");
    expect(capturedUrl).toBe("http://localhost:3000/api/v1/messages/msg_1");
    expect(capturedMethod).toBe("DELETE");
    expect(result.requestId).toBe("req_del");
    expect(result.data).toMatchObject({ success: true });
  });

  it.each([
    [400, "E_VALIDATION", 3], // MESSAGE_DELETED
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(deleteMessage(client, "msg_1")).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(deleteMessage(client, "msg_1")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// reactMessage
// ===========================================================================

describe("reactMessage", () => {
  it("PUTs /api/v1/messages/:id/reactions/:emoji with URL-encoded emoji", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        return makeJsonResponse(
          201,
          { reaction: { emoji: "👍", userId: "u_1" } },
          { "x-request-id": "req_react" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await reactMessage(client, {
      messageId: "msg_1",
      emoji: "👍",
    });
    expect(captured.url).toBe(
      `http://localhost:3000/api/v1/messages/msg_1/reactions/${encodeURIComponent("👍")}`,
    );
    expect(captured.method).toBe("PUT");
    expect(result.requestId).toBe("req_react");
  });

  it("encodes shortcodes with colons and plus signs", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(201, { reaction: {} });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await reactMessage(client, { messageId: "msg_1", emoji: ":+1:" });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/messages/msg_1/reactions/%3A%2B1%3A",
    );
  });

  it.each([
    [400, "E_VALIDATION", 3], // INVALID_EMOJI
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        reactMessage(client, { messageId: "msg_1", emoji: "👍" }),
      ).rejects.toMatchObject({ code: expectedCode, exitCode: expectedExit });
    },
  );

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      reactMessage(client, { messageId: "msg_1", emoji: "👍" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// unreactMessage
// ===========================================================================

describe("unreactMessage", () => {
  it("DELETEs /api/v1/messages/:id/reactions/:emoji without query when userId omitted", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        return makeJsonResponse(
          200,
          { success: true },
          { "x-request-id": "req_unreact" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await unreactMessage(client, {
      messageId: "msg_1",
      emoji: "👍",
    });
    expect(captured.url).toBe(
      `http://localhost:3000/api/v1/messages/msg_1/reactions/${encodeURIComponent("👍")}`,
    );
    expect(captured.method).toBe("DELETE");
    expect(result.requestId).toBe("req_unreact");
  });

  it("appends ?userId=… when provided (mod removing another user's reaction)", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, { success: true });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await unreactMessage(client, {
      messageId: "msg_1",
      emoji: "👍",
      userId: "u_target",
    });
    expect(capturedUrl).toBe(
      `http://localhost:3000/api/v1/messages/msg_1/reactions/${encodeURIComponent("👍")}?userId=u_target`,
    );
  });

  it.each([
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        unreactMessage(client, { messageId: "msg_1", emoji: "👍" }),
      ).rejects.toMatchObject({ code: expectedCode, exitCode: expectedExit });
    },
  );

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      unreactMessage(client, { messageId: "msg_1", emoji: "👍" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// listReactions
// ===========================================================================

describe("listReactions", () => {
  it("GETs /api/v1/messages/:id/reactions and passes through the envelope", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          reactions: [
            {
              emoji: "👍",
              count: 2,
              userIds: ["u_1", "u_2"],
              hasReacted: true,
            },
          ],
        },
        { "x-request-id": "req_reactions" },
      );
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listReactions(client, "msg_1");
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/messages/msg_1/reactions",
    );
    expect(result.requestId).toBe("req_reactions");
    expect(result.data).toMatchObject({
      reactions: [{ emoji: "👍", count: 2 }],
    });
  });

  it.each([
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(listReactions(client, "msg_1")).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(listReactions(client, "msg_1")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});
