import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createChannel } from "./channel";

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
