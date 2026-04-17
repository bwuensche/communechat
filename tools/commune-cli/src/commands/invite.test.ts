import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createInvite, joinInvite, previewInvite } from "./invite";

// ===========================================================================
// previewInvite — GET /api/v1/invites/:code (public)
// ===========================================================================

describe("previewInvite", () => {
  it("GETs /api/v1/invites/:code with URL-encoded code", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        return makeJsonResponse(
          200,
          {
            server: { id: "srv_1", name: "commune" },
            invite: { code: "ab c", expiresAt: null },
          },
          { "x-request-id": "req_inv" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await previewInvite(client, "ab c");

    expect(captured.url).toBe("http://localhost:3000/api/v1/invites/ab%20c");
    expect(captured.method).toBe("GET");
    expect(result.requestId).toBe("req_inv");
    expect(result.data).toMatchObject({ server: { id: "srv_1" } });
  });

  it.each([
    [400, "E_VALIDATION", 3], // INVITE_EXPIRED / INVITE_EXHAUSTED
    [404, "E_NOT_FOUND", 5],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(previewInvite(client, "abc")).rejects.toMatchObject({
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
    await expect(previewInvite(client, "abc")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// joinInvite — POST /api/v1/invites/:code/join
// ===========================================================================

describe("joinInvite", () => {
  it("POSTs /api/v1/invites/:code/join", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        return makeJsonResponse(
          200,
          { server: { id: "srv_1" }, member: { userId: "u_1" } },
          { "x-request-id": "req_join" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await joinInvite(client, "abc123");

    expect(captured.url).toBe(
      "http://localhost:3000/api/v1/invites/abc123/join",
    );
    expect(captured.method).toBe("POST");
    expect(result.requestId).toBe("req_join");
    expect(result.data).toMatchObject({ server: { id: "srv_1" } });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [409, "E_CONFLICT", 6], // ALREADY_MEMBER
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(joinInvite(client, "abc")).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ETIMEDOUT");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(joinInvite(client, "abc")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// createInvite — POST /api/v1/servers/:id/invites
// ===========================================================================

describe("createInvite", () => {
  it("POSTs empty body when no limits are provided", async () => {
    const captured: { url?: string; method?: string; body?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body as string;
        return makeJsonResponse(
          201,
          { code: "abc123", url: "https://…/abc123" },
          { "x-request-id": "req_mk" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createInvite(client, { serverId: "srv_1" });

    expect(captured.url).toBe(
      "http://localhost:3000/api/v1/servers/srv_1/invites",
    );
    expect(captured.method).toBe("POST");
    expect(JSON.parse(captured.body ?? "null")).toEqual({});
    expect(result.requestId).toBe("req_mk");
    expect(result.data).toMatchObject({ code: "abc123" });
  });

  it("threads maxUses + expiresIn into the JSON body", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, { code: "x" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createInvite(client, {
      serverId: "srv_1",
      maxUses: 10,
      expiresIn: 86400,
    });

    expect(JSON.parse(capturedBody ?? "null")).toEqual({
      maxUses: 10,
      expiresIn: 86400,
    });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        createInvite(client, { serverId: "srv_1" }),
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
      createInvite(client, { serverId: "srv_1" }),
    ).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});
