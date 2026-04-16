import { describe, it, expect, vi } from "vitest";

import { getReadState, listUnreadCounts, markRead } from "./read-state";
import { makeClient, makeJsonResponse } from "./_test-helpers";
import { CliError } from "../lib/errors";

describe("read-state.getReadState", () => {
  it("unwraps the {ok:true, value:...} envelope", async () => {
    const value = {
      channelId: "ch_1",
      userId: "u_1",
      lastReadAt: "2026-04-17T00:00:00.000Z",
      lastReadMessageId: "msg_1",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await getReadState(client, { channelId: "ch_1" });

    expect(result.data.readState).toEqual(value);
    expect(fetchMock.mock.calls[0]![0]).toContain(
      "/api/v1/channels/ch_1/read-state",
    );
  });

  it("maps a 403 to E_AUTH (exit 4)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(403, { code: "FORBIDDEN", message: "nope" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      getReadState(client, { channelId: "ch_1" }),
    ).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
  });

  it("maps a 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(404, {
          code: "CHANNEL_NOT_FOUND",
          message: "missing",
        }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      getReadState(client, { channelId: "ch_1" }),
    ).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });
});

describe("read-state.markRead", () => {
  it("posts an empty body when no upToMessageId is supplied", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: {
          channelId: "ch_1",
          userId: "u_1",
          lastReadAt: "2026-04-17T00:00:00.000Z",
          lastReadMessageId: null,
        },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await markRead(client, { channelId: "ch_1" });

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("PUT");
    expect(init.body).toBe("{}");
  });

  it("forwards upToMessageId on the request body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: {
          channelId: "ch_1",
          userId: "u_1",
          lastReadAt: "2026-04-17T00:00:00.000Z",
          lastReadMessageId: "msg_42",
        },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await markRead(client, {
      channelId: "ch_1",
      upToMessageId: "msg_42",
    });

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({
      upToMessageId: "msg_42",
    });
    expect(result.data.readState.lastReadMessageId).toBe("msg_42");
  });

  it("maps a 503 to E_SERVER (exit 9)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(503, { code: "DB_DOWN", message: "unavailable" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      markRead(client, { channelId: "ch_1" }),
    ).rejects.toBeInstanceOf(CliError);
  });
});

describe("read-state.listUnreadCounts", () => {
  it("returns the items array from {ok:true, value:[...]}", async () => {
    const items = [
      {
        channelId: "ch_1",
        unreadCount: 3,
        hasUnread: true,
        mentionCount: 1,
        hasMention: true,
      },
      {
        channelId: "ch_2",
        unreadCount: 0,
        hasUnread: false,
        mentionCount: 0,
        hasMention: false,
      },
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value: items }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await listUnreadCounts(client, { serverId: "srv_1" });

    expect(result.data.items).toEqual(items);
  });

  it("maps a 403 to E_AUTH (exit 4)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(403, { code: "NOT_A_MEMBER", message: "nope" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      listUnreadCounts(client, { serverId: "srv_1" }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });
});
