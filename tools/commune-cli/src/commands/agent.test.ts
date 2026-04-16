import { describe, it, expect, vi } from "vitest";

import {
  deleteMemory,
  getChannelActivity,
  getChannelContext,
  getMemory,
  listMemory,
  resolveMemoryValue,
  setMemory,
} from "./agent";
import { makeClient, makeJsonResponse } from "./_test-helpers";

describe("agent.resolveMemoryValue", () => {
  it("parses inline --value JSON", async () => {
    const parsed = await resolveMemoryValue({ value: '{"a":1}' });
    expect(parsed).toEqual({ a: 1 });
  });

  it("throws E_USAGE when both --value and --value-file are provided", async () => {
    await expect(
      resolveMemoryValue({ value: "1", valueFile: "./x.json" }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
  });

  it("throws E_USAGE when neither is provided", async () => {
    await expect(resolveMemoryValue({})).rejects.toMatchObject({
      code: "E_USAGE",
      exitCode: 2,
    });
  });

  it("throws E_VALIDATION on invalid JSON", async () => {
    await expect(
      resolveMemoryValue({ value: "not json" }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it("reads from --value-file via the injected reader", async () => {
    const parsed = await resolveMemoryValue(
      { valueFile: "./memo.json" },
      async () => '"hello"',
    );
    expect(parsed).toBe("hello");
  });
});

describe("agent.listMemory", () => {
  it("returns keys from {ok:true, value:{keys:[...]}}", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { ok: true, value: { keys: ["a", "b"] } }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await listMemory(client, {});
    expect(result.data.keys).toEqual(["a", "b"]);
  });

  it("includes the prefix query param when provided", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { ok: true, value: { keys: [] } }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await listMemory(client, { prefix: "task:" });
    expect(fetchMock.mock.calls[0]![0]).toContain("prefix=task%3A");
  });

  it("maps a 429 to E_RATE_LIMITED (exit 7)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(429, { code: "RATE_LIMIT", message: "slow down" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(listMemory(client, {})).rejects.toMatchObject({
      code: "E_RATE_LIMITED",
      exitCode: 7,
    });
  });
});

describe("agent.getMemory", () => {
  it("returns the unwrapped entry from {ok:true, value:{…}}", async () => {
    const entry = {
      key: "foo",
      value: { x: 1 },
      createdAt: "2026-04-17T00:00:00.000Z",
      updatedAt: "2026-04-17T00:00:00.000Z",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value: entry }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await getMemory(client, "foo");
    expect(result.data.entry).toEqual(entry);
  });

  it("maps a 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(404, { code: "NOT_FOUND", message: "nope" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(getMemory(client, "foo")).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });
});

describe("agent.setMemory", () => {
  it("puts {value: ...} on the wire body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: {
          key: "foo",
          value: 42,
          createdAt: "2026-04-17T00:00:00.000Z",
          updatedAt: "2026-04-17T00:00:00.000Z",
        },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await setMemory(client, "foo", 42);

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ value: 42 });
  });

  it("maps a 403 (non-agent user) to E_AUTH (exit 4)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(403, { code: "NOT_AN_AGENT", message: "human JWT" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(setMemory(client, "foo", 42)).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
  });
});

describe("agent.deleteMemory", () => {
  it("reports {deleted: true} on success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value: {} }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await deleteMemory(client, "foo");
    expect(result.data).toEqual({ key: "foo", deleted: true });

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("DELETE");
  });
});

describe("agent.getChannelContext", () => {
  it("serializes include[] as repeated query params", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, {
          ok: true,
          value: { channel: {}, messages: [] },
        }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await getChannelContext(client, {
      channelId: "ch_1",
      limit: 20,
      include: ["members", "pins"],
    });
    const url = fetchMock.mock.calls[0]![0] as string;
    expect(url).toContain("limit=20");
    expect(url).toContain("include%5B%5D=members");
    expect(url).toContain("include%5B%5D=pins");
  });
});

describe("agent.getChannelActivity", () => {
  it("requires --since on the query string", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: { messageCount: 0, participants: [], hasMentions: false },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await getChannelActivity(client, {
      channelId: "ch_1",
      since: "2026-04-17T00:00:00Z",
    });
    const url = fetchMock.mock.calls[0]![0] as string;
    expect(url).toContain("since=2026-04-17");
  });
});
