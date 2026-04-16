import { describe, it, expect, vi } from "vitest";

import { CliClient } from "../lib/client";
import {
  createDM,
  createGroupDM,
  listConversations,
  sendDMMessage,
  listDMMessages,
} from "./dm";

function makeJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function makeClient(fetchMock: typeof fetch): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3000",
    token: "cmc_test",
    fetch: fetchMock,
  });
}

// ===========================================================================
// createDM (find-or-create 1:1)
// ===========================================================================

describe("createDM", () => {
  it("POSTs to /api/v1/dm/conversations/find-or-create with targetUserId", async () => {
    let capturedUrl: string | undefined;
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = init?.body as string;
        return makeJsonResponse(
          200,
          { conversation: { id: "conv_1", isGroup: false } },
          { "x-request-id": "req_dm" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createDM(client, { userId: "u_target" });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/dm/conversations/find-or-create",
    );
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      targetUserId: "u_target",
    });
    expect((result.data.conversation as Record<string, unknown>).id).toBe(
      "conv_1",
    );
    expect(result.requestId).toBe("req_dm");
  });

  it("maps 404 → E_NOT_FOUND (user not found)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "USER_NOT_FOUND" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createDM(client, { userId: "u_missing" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});

// ===========================================================================
// createGroupDM
// ===========================================================================

describe("createGroupDM", () => {
  it("POSTs to /api/v1/dm/conversations with participantIds + optional name", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, {
          conversation: { id: "conv_g", isGroup: true, name: "team" },
        });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createGroupDM(client, {
      participantIds: ["u_a", "u_b"],
      name: "team",
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      participantIds: ["u_a", "u_b"],
      name: "team",
    });
  });

  it("omits name when not provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, {
          conversation: { id: "conv_g", isGroup: true },
        });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createGroupDM(client, { participantIds: ["u_a"] });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      participantIds: ["u_a"],
    });
  });

  it("maps 400 → E_VALIDATION (max participants exceeded)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(400, { code: "MAX_PARTICIPANTS" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createGroupDM(client, {
        participantIds: Array.from({ length: 10 }, (_, i) => `u_${i}`),
      }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });
});

// ===========================================================================
// listConversations
// ===========================================================================

describe("listConversations", () => {
  it("GETs /api/v1/dm/conversations with query params and unwraps {conversations: [...]}", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, {
        conversations: [{ id: "conv_1" }, { id: "conv_2" }],
        hasMore: false,
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listConversations(client, { limit: 10 });
    expect(capturedUrl).toContain("/api/v1/dm/conversations?");
    expect(capturedUrl).toContain("limit=10");
    expect(result.data.items).toHaveLength(2);
  });

  it("passes before cursor when provided", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, {
        conversations: [],
        hasMore: false,
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await listConversations(client, { limit: 50, before: "conv_xyz" });
    expect(capturedUrl).toContain("before=conv_xyz");
  });
});

// ===========================================================================
// sendDMMessage
// ===========================================================================

describe("sendDMMessage", () => {
  it("POSTs to /api/v1/dm/conversations/:id/messages with content + optional nonce", async () => {
    let capturedUrl: string | undefined;
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = init?.body as string;
        return makeJsonResponse(
          201,
          { message: { id: "msg_1", content: "hi" } },
          { "x-request-id": "req_send" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await sendDMMessage(client, {
      conversationId: "conv_1",
      content: "hi",
      nonce: "abc",
    });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/dm/conversations/conv_1/messages",
    );
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      content: "hi",
      nonce: "abc",
    });
    expect(result.requestId).toBe("req_send");
  });

  it("omits nonce when not provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, { message: { id: "msg_1" } });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await sendDMMessage(client, {
      conversationId: "conv_1",
      content: "hello",
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({ content: "hello" });
  });

  it("maps 404 → E_NOT_FOUND (conversation missing)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "CONVERSATION_NOT_FOUND" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      sendDMMessage(client, {
        conversationId: "conv_missing",
        content: "hi",
      }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it("maps 403 → E_AUTH (not a participant)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { code: "NOT_PARTICIPANT" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      sendDMMessage(client, {
        conversationId: "conv_x",
        content: "hi",
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });
});

// ===========================================================================
// listDMMessages
// ===========================================================================

describe("listDMMessages", () => {
  it("GETs with limit + before and unwraps {messages: [...]}", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, {
        messages: [
          { id: "msg_1", content: "a" },
          { id: "msg_2", content: "b" },
        ],
        hasMore: true,
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listDMMessages(client, {
      conversationId: "conv_1",
      limit: 20,
      before: "msg_xyz",
    });
    expect(capturedUrl).toContain("/api/v1/dm/conversations/conv_1/messages?");
    expect(capturedUrl).toContain("limit=20");
    expect(capturedUrl).toContain("before=msg_xyz");
    expect(result.data.items).toHaveLength(2);
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "CONVERSATION_NOT_FOUND" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listDMMessages(client, { conversationId: "conv_x", limit: 50 }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});
