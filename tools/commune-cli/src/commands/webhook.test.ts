import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import {
  createWebhook,
  listWebhooks,
  rotateWebhook,
  testWebhook,
  listDeliveries,
} from "./webhook";

// ===========================================================================
// createWebhook
// ===========================================================================

describe("createWebhook", () => {
  it("POSTs to /api/v1/servers/:id/webhooks with name + channelId + optional type", async () => {
    let capturedUrl: string | undefined;
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = init?.body as string;
        return makeJsonResponse(
          201,
          {
            webhook: { id: "wh_1", name: "alerts" },
            token: "cwh_secret123",
            url: "http://localhost:3000/api/v1/webhooks/ingest/wh_1/cwh_secret123",
          },
          { "x-request-id": "req_wh" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createWebhook(client, {
      serverId: "srv_abc",
      channelId: "ch_1",
      name: "alerts",
      webhookType: "grafana",
    });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/webhooks",
    );
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      name: "alerts",
      channelId: "ch_1",
      webhookType: "grafana",
    });
    expect(result.data.token).toBe("cwh_secret123");
    expect(result.requestId).toBe("req_wh");
  });

  it("omits webhookType when not provided (defaults to generic on gateway)", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, {
          webhook: { id: "wh_2" },
          token: "cwh_tok",
          url: "http://example.com",
        });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createWebhook(client, {
      serverId: "srv_abc",
      channelId: "ch_1",
      name: "basic",
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      name: "basic",
      channelId: "ch_1",
    });
  });

  it("maps 403 → E_AUTH (missing MANAGE_SERVER)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { code: "PERMISSION_DENIED" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createWebhook(client, {
        serverId: "srv_abc",
        channelId: "ch_1",
        name: "x",
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps 404 → E_NOT_FOUND (channel not found)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "CHANNEL_NOT_FOUND" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createWebhook(client, {
        serverId: "srv_abc",
        channelId: "ch_missing",
        name: "x",
      }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createWebhook(client, {
        serverId: "srv_abc",
        channelId: "ch_1",
        name: "x",
      }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createWebhook(client, {
        serverId: "srv_abc",
        channelId: "ch_1",
        name: "x",
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// listWebhooks
// ===========================================================================

describe("listWebhooks", () => {
  it("GETs /api/v1/servers/:id/webhooks and returns items array", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, [
        { id: "wh_1", name: "alerts" },
        { id: "wh_2", name: "deploys" },
      ]);
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listWebhooks(client, { serverId: "srv_abc" });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/webhooks",
    );
    expect(result.data.items).toHaveLength(2);
  });

  it("maps 403 → E_AUTH", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(403, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listWebhooks(client, { serverId: "srv_abc" }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listWebhooks(client, { serverId: "srv_abc" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("maps HTTP 500 → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listWebhooks(client, { serverId: "srv_abc" }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});

// ===========================================================================
// rotateWebhook
// ===========================================================================

describe("rotateWebhook", () => {
  it("POSTs to /regenerate and returns the new token", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, {
        token: "cwh_new_secret",
        url: "http://example.com/new",
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await rotateWebhook(client, {
      serverId: "srv_abc",
      webhookId: "wh_1",
    });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/webhooks/wh_1/regenerate",
    );
    expect(result.data.token).toBe("cwh_new_secret");
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(404, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      rotateWebhook(client, { serverId: "srv_abc", webhookId: "wh_missing" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it("maps HTTP 403 → E_AUTH (exit 4)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { message: "Forbidden" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      rotateWebhook(client, { serverId: "srv_abc", webhookId: "wh_1" }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      rotateWebhook(client, { serverId: "srv_abc", webhookId: "wh_1" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("maps HTTP 500 → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      rotateWebhook(client, { serverId: "srv_abc", webhookId: "wh_1" }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});

// ===========================================================================
// testWebhook
// ===========================================================================

describe("testWebhook", () => {
  it("POSTs to /test and returns the messageId", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, { messageId: "msg_test_1" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await testWebhook(client, {
      serverId: "srv_abc",
      webhookId: "wh_1",
    });
    expect(result.data.messageId).toBe("msg_test_1");
  });

  it.each([
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      testWebhook(client, { serverId: "srv_abc", webhookId: "wh_1" }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      testWebhook(client, { serverId: "srv_abc", webhookId: "wh_1" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// listDeliveries
// ===========================================================================

describe("listDeliveries", () => {
  it("GETs /deliveries with limit + offset query params", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, [
        { id: "del_1", status: "success" },
        { id: "del_2", status: "error" },
      ]);
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listDeliveries(client, {
      serverId: "srv_abc",
      webhookId: "wh_1",
      limit: 10,
      offset: 5,
    });
    expect(capturedUrl).toContain(
      "/api/v1/servers/srv_abc/webhooks/wh_1/deliveries?",
    );
    expect(capturedUrl).toContain("limit=10");
    expect(capturedUrl).toContain("offset=5");
    expect(result.data.items).toHaveLength(2);
  });

  it("maps 404 → E_NOT_FOUND (webhook missing)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(404, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listDeliveries(client, {
        serverId: "srv_abc",
        webhookId: "wh_missing",
        limit: 50,
      }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it("maps HTTP 403 → E_AUTH (exit 4)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { message: "Forbidden" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listDeliveries(client, {
        serverId: "srv_abc",
        webhookId: "wh_1",
        limit: 50,
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listDeliveries(client, {
        serverId: "srv_abc",
        webhookId: "wh_1",
        limit: 50,
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("maps HTTP 500 → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      listDeliveries(client, {
        serverId: "srv_abc",
        webhookId: "wh_1",
        limit: 50,
      }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});
