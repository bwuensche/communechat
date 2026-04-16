import { describe, it, expect, vi } from "vitest";

import {
  createThread,
  deleteThreadReply,
  getThread,
  listThreadMessages,
  patchThreadReply,
  replyToThread,
} from "./thread";
import { makeClient, makeJsonResponse } from "./_test-helpers";

describe("thread.createThread", () => {
  it("POSTs content + optional fileIds to /messages/:id/thread", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(201, {
        thread: { id: "th_1" },
        firstReply: { id: "msg_1" },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await createThread(client, {
      messageId: "msg_parent",
      content: "starts here",
      name: "bugfix",
      fileIds: ["f_1", "f_2"],
    });

    expect(fetchMock.mock.calls[0]![0]).toContain(
      "/api/v1/messages/msg_parent/thread",
    );
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({
      content: "starts here",
      name: "bugfix",
      fileIds: ["f_1", "f_2"],
    });
    expect(result.data.thread).toEqual({ id: "th_1" });
  });

  it("maps a 409 to E_CONFLICT (exit 6)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(409, {
        code: "THREAD_ALREADY_EXISTS",
        message: "parent already has a thread",
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      createThread(client, { messageId: "m", content: "c" }),
    ).rejects.toMatchObject({ code: "E_CONFLICT", exitCode: 6 });
  });
});

describe("thread.getThread", () => {
  it("returns the bare {thread} shape", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { thread: { id: "th_1" } }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await getThread(client, "th_1");
    expect(result.data.thread).toEqual({ id: "th_1" });
  });

  it("maps a 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(404, { code: "NOT_FOUND" }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(getThread(client, "th_1")).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });
});

describe("thread.listThreadMessages", () => {
  it("passes limit + before/after cursors through the query string", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        messages: [{ id: "msg_1" }],
        hasMore: true,
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await listThreadMessages(client, {
      threadId: "th_1",
      limit: 20,
      before: "msg_old",
      after: "msg_new",
    });

    const url = fetchMock.mock.calls[0]![0] as string;
    expect(url).toContain("limit=20");
    expect(url).toContain("before=msg_old");
    expect(url).toContain("after=msg_new");
    expect(result.data.items).toEqual([{ id: "msg_1" }]);
    expect(result.data.hasMore).toBe(true);
  });
});

describe("thread.replyToThread", () => {
  it("includes nonce and fileIds when set", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(201, { message: {}, replyCount: 1 }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await replyToThread(client, {
      threadId: "th_1",
      content: "hi",
      fileIds: ["f_1"],
      nonce: "abc",
    });

    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body).toEqual({ content: "hi", fileIds: ["f_1"], nonce: "abc" });
  });
});

describe("thread.patchThreadReply", () => {
  it("PATCHes content only", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { message: {} }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await patchThreadReply(client, {
      threadId: "th_1",
      messageId: "msg_1",
      content: "edited",
    });

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ content: "edited" });
  });
});

describe("thread.deleteThreadReply", () => {
  it("reports deleted: true on success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { success: true }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await deleteThreadReply(client, {
      threadId: "th_1",
      messageId: "msg_1",
    });

    expect(result.data).toEqual({
      threadId: "th_1",
      messageId: "msg_1",
      deleted: true,
    });
  });
});
