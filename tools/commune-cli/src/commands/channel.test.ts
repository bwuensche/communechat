import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createChannel, listServerChannels, getChannel } from "./channel";

describe("createChannel", () => {
  it("POSTs the full body to /api/v1/servers/:id/channels", async () => {
    const captured: { url?: string; method?: string; body?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body as string;
        return makeJsonResponse(
          201,
          { id: "ch_new", name: "general", type: "text" },
          { "x-request-id": "req_ch" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createChannel(client, {
      serverId: "srv_abc",
      name: "general",
      type: "text",
      categoryId: "cat_1",
      topic: "welcome",
    });

    expect(captured.url).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/channels",
    );
    expect(captured.method).toBe("POST");
    expect(JSON.parse(captured.body ?? "")).toEqual({
      name: "general",
      type: "text",
      categoryId: "cat_1",
      topic: "welcome",
    });
    expect(result.requestId).toBe("req_ch");
  });

  it("omits optional fields when not provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, { id: "ch_new" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createChannel(client, {
      serverId: "srv_abc",
      name: "voice-1",
      type: "voice",
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      name: "voice-1",
      type: "voice",
    });
  });

  it("maps 403 → E_AUTH", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { message: "no perms" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createChannel(client, {
        serverId: "srv_abc",
        name: "general",
        type: "text",
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps 404 → E_NOT_FOUND when the server is missing", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "SERVER_NOT_FOUND" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createChannel(client, {
        serverId: "srv_missing",
        name: "general",
        type: "text",
      }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createChannel(client, {
        serverId: "srv_abc",
        name: "test",
        type: "text",
      }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createChannel(client, {
        serverId: "srv_abc",
        name: "test",
        type: "text",
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// listServerChannels
// ===========================================================================

describe("listServerChannels", () => {
  it("GETs /api/v1/servers/:id/channels and flattens categories + uncategorized", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method ?? "GET";
        return makeJsonResponse(
          200,
          {
            categories: [
              {
                id: "cat_1",
                name: "General",
                channels: [
                  { id: "ch_general", categoryId: "cat_1", name: "general" },
                  { id: "ch_off", categoryId: "cat_1", name: "off-topic" },
                ],
              },
              {
                id: "cat_2",
                name: "Voice",
                channels: [
                  { id: "ch_voice", categoryId: "cat_2", name: "voice-1" },
                ],
              },
            ],
            uncategorized: [
              { id: "ch_loose", categoryId: null, name: "announcements" },
            ],
          },
          { "x-request-id": "req_cl" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listServerChannels(client, { serverId: "srv_abc" });

    expect(captured.url).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/channels",
    );
    expect(captured.method).toBe("GET");
    expect(result.requestId).toBe("req_cl");
    expect(result.data.items).toHaveLength(4);
    expect(result.data.items.map((c) => (c as { id: string }).id)).toEqual([
      "ch_general",
      "ch_off",
      "ch_voice",
      "ch_loose",
    ]);
  });

  it("URL-encodes the serverId path segment", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, { categories: [], uncategorized: [] });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await listServerChannels(client, { serverId: "srv weird" });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/servers/srv%20weird/channels",
    );
  });

  it("tolerates a bare-array response shape", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, [{ id: "ch_only" }]),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listServerChannels(client, { serverId: "srv_a" });
    expect(result.data.items).toEqual([{ id: "ch_only" }]);
  });

  it("yields an empty stream when both wrapper keys are missing", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(200, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listServerChannels(client, { serverId: "srv_a" });
    expect(result.data.items).toEqual([]);
  });

  it.each([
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
        listServerChannels(client, { serverId: "srv_x" }),
      ).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listServerChannels(client, { serverId: "srv_x" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// getChannel
// ===========================================================================

describe("getChannel", () => {
  it("GETs /api/v1/channels/:id with the id URL-encoded", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method ?? "GET";
        return makeJsonResponse(
          200,
          { channel: { id: "ch abc", name: "weird", type: "text" } },
          { "x-request-id": "req_cg" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await getChannel(client, "ch abc");

    expect(captured.url).toBe("http://localhost:3000/api/v1/channels/ch%20abc");
    expect(captured.method).toBe("GET");
    expect(result.requestId).toBe("req_cg");
    expect(result.data).toMatchObject({
      channel: { id: "ch abc", name: "weird" },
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
      await expect(getChannel(client, "ch_x")).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(getChannel(client, "ch_x")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});
