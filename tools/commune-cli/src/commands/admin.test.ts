import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeAdminClient } from "./_test-helpers";
import { CliClient } from "../lib/client";
import {
  requireAdminAuth,
  listUsers,
  getUser,
  suspendUser,
  unsuspendUser,
  deleteUser,
  listServers,
  listAuditLogs,
  getSettings,
  updateSettings,
} from "./admin";

describe("requireAdminAuth", () => {
  it("does not throw when client has a token", () => {
    const client = makeAdminClient(vi.fn() as unknown as typeof fetch);
    expect(() => requireAdminAuth(client)).not.toThrow();
  });

  it("throws E_AUTH with hint when client has no token", () => {
    const client = new CliClient({
      apiUrl: "http://localhost:3005",
      fetch: vi.fn() as unknown as typeof fetch,
    });
    expect(() => requireAdminAuth(client)).toThrow(
      expect.objectContaining({
        code: "E_AUTH",
        exitCode: 4,
      }),
    );
  });
});

describe("listUsers", () => {
  it("GETs /api/v1/admin/users with query params and unwraps users array", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          users: [{ user: { id: "u_1" } }, { user: { id: "u_2" } }],
          total: 2,
          hasMore: false,
        },
        { "x-request-id": "req_list" },
      );
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await listUsers(client, { limit: 20, offset: 0 });
    expect(capturedUrl).toContain("/api/v1/admin/users?");
    expect(capturedUrl).toContain("limit=20");
    expect(capturedUrl).toContain("offset=0");
    expect(result.data.items).toHaveLength(2);
    expect(result.data.total).toBe(2);
    expect(result.data.hasMore).toBe(false);
    expect(result.requestId).toBe("req_list");
  });

  it("passes filter params (search, suspended, admin)", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, { users: [], total: 0, hasMore: false });
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await listUsers(client, {
      limit: 10,
      offset: 0,
      search: "alice",
      suspended: "true",
      admin: "false",
    });
    expect(capturedUrl).toContain("search=alice");
    expect(capturedUrl).toContain("suspended=true");
    expect(capturedUrl).toContain("admin=false");
  });

  it("maps 401 → E_AUTH", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(401, { code: "UNAUTHORIZED" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listUsers(client, { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps HTTP 429 → E_RATE_LIMITED (exit 7)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(429, { message: "Too many requests" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listUsers(client, { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: "E_RATE_LIMITED", exitCode: 7 });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listUsers(client, { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("maps HTTP 500 → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listUsers(client, { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});

describe("getUser", () => {
  it("GETs /api/v1/admin/users/:id and returns full payload", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        { user: { id: "u_1", username: "alice" }, serverCount: 3 },
        { "x-request-id": "req_get" },
      );
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await getUser(client, { id: "u_1" });
    expect(capturedUrl).toBe("http://localhost:3005/api/v1/admin/users/u_1");
    expect(result.requestId).toBe("req_get");
    expect((result.data as Record<string, unknown>).serverCount).toBe(3);
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, {
        code: "USER_NOT_FOUND",
        message: "User not found",
      }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getUser(client, { id: "u_missing" })).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });

  it.each([
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getUser(client, { id: "u_1" })).rejects.toMatchObject({
      code,
      exitCode,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getUser(client, { id: "u_1" })).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

describe("suspendUser", () => {
  it("PATCHes /api/v1/admin/users/:id/suspend with reason + optional expiresAt", async () => {
    let capturedUrl: string | undefined;
    let capturedBody: string | undefined;
    let capturedMethod: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = init?.body as string;
        capturedMethod = init?.method;
        return makeJsonResponse(
          200,
          { success: true },
          { "x-request-id": "req_suspend" },
        );
      },
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await suspendUser(client, {
      id: "u_abc",
      reason: "TOS violation",
      expiresAt: "2026-05-01T00:00:00Z",
    });
    expect(capturedUrl).toBe(
      "http://localhost:3005/api/v1/admin/users/u_abc/suspend",
    );
    expect(capturedMethod).toBe("PATCH");
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      reason: "TOS violation",
      expiresAt: "2026-05-01T00:00:00Z",
    });
    expect(result.requestId).toBe("req_suspend");
  });

  it("omits expiresAt when not provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(200, { success: true });
      },
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await suspendUser(client, { id: "u_abc", reason: "spam" });
    expect(JSON.parse(capturedBody ?? "")).toEqual({ reason: "spam" });
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "USER_NOT_FOUND" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      suspendUser(client, { id: "u_missing", reason: "test" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      suspendUser(client, { id: "u_abc", reason: "test" }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      suspendUser(client, { id: "u_abc", reason: "test" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

describe("unsuspendUser", () => {
  it("PATCHes /api/v1/admin/users/:id/unsuspend", async () => {
    let capturedUrl: string | undefined;
    let capturedMethod: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedMethod = init?.method;
        return makeJsonResponse(200, { success: true });
      },
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await unsuspendUser(client, { id: "u_abc" });
    expect(capturedUrl).toBe(
      "http://localhost:3005/api/v1/admin/users/u_abc/unsuspend",
    );
    expect(capturedMethod).toBe("PATCH");
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "USER_NOT_FOUND" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      unsuspendUser(client, { id: "u_missing" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(unsuspendUser(client, { id: "u_abc" })).rejects.toMatchObject({
      code,
      exitCode,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(unsuspendUser(client, { id: "u_abc" })).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

describe("deleteUser", () => {
  it("DELETEs /api/v1/admin/users/:id", async () => {
    let capturedUrl: string | undefined;
    let capturedMethod: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedMethod = init?.method;
        return makeJsonResponse(200, { success: true });
      },
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await deleteUser(client, { id: "u_abc" });
    expect(capturedUrl).toBe("http://localhost:3005/api/v1/admin/users/u_abc");
    expect(capturedMethod).toBe("DELETE");
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "USER_NOT_FOUND" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(deleteUser(client, { id: "u_missing" })).rejects.toMatchObject(
      { code: "E_NOT_FOUND", exitCode: 5 },
    );
  });

  it.each([
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(deleteUser(client, { id: "u_abc" })).rejects.toMatchObject({
      code,
      exitCode,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(deleteUser(client, { id: "u_abc" })).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

describe("listServers", () => {
  it("GETs /api/v1/admin/servers with query params and unwraps servers array", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          servers: [{ id: "s_1", name: "test" }],
          total: 1,
          hasMore: false,
        },
        { "x-request-id": "req_srv" },
      );
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await listServers(client, { limit: 20, offset: 0 });
    expect(capturedUrl).toContain("/api/v1/admin/servers?");
    expect(capturedUrl).toContain("limit=20");
    expect(result.data.items).toHaveLength(1);
    expect(result.requestId).toBe("req_srv");
  });

  it("passes search param", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(200, { servers: [], total: 0, hasMore: false });
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await listServers(client, { limit: 20, offset: 0, search: "gaming" });
    expect(capturedUrl).toContain("search=gaming");
  });

  it.each([
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listServers(client, { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listServers(client, { limit: 20, offset: 0 }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

describe("listAuditLogs", () => {
  it("GETs /api/v1/admin/audit/servers/:serverId/logs with filters", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          entries: [{ id: "al_1", actionType: "MEMBER_BAN" }],
          hasMore: false,
        },
        { "x-request-id": "req_audit" },
      );
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await listAuditLogs(client, {
      serverId: "s_abc",
      limit: 50,
      action: "MEMBER_BAN",
    });
    expect(capturedUrl).toContain("/api/v1/admin/audit/servers/s_abc/logs?");
    expect(capturedUrl).toContain("limit=50");
    expect(capturedUrl).toContain("actionType=MEMBER_BAN");
    expect(result.data.items).toHaveLength(1);
    expect(result.requestId).toBe("req_audit");
  });

  it("maps 404 → E_NOT_FOUND (bad serverId)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "SERVER_NOT_FOUND" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listAuditLogs(client, { serverId: "s_missing", limit: 50 }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listAuditLogs(client, { serverId: "s_abc", limit: 50 }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      listAuditLogs(client, { serverId: "s_abc", limit: 50 }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

describe("getSettings", () => {
  it("GETs /api/v1/admin/settings and returns full payload", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          maxScreenShareQuality: "1080p30",
          fileUploadMaxSizeMb: 25,
          registrationEnabled: true,
        },
        { "x-request-id": "req_settings" },
      );
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await getSettings(client);
    expect(capturedUrl).toBe("http://localhost:3005/api/v1/admin/settings");
    expect(result.requestId).toBe("req_settings");
    expect((result.data as Record<string, unknown>).registrationEnabled).toBe(
      true,
    );
  });

  it("maps 401 → E_AUTH", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(401, { code: "UNAUTHORIZED" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getSettings(client)).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
  });

  it("maps HTTP 429 → E_RATE_LIMITED (exit 7)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(429, { message: "Too many requests" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getSettings(client)).rejects.toMatchObject({
      code: "E_RATE_LIMITED",
      exitCode: 7,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getSettings(client)).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });

  it("maps HTTP 500 → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(getSettings(client)).rejects.toMatchObject({
      code: "E_SERVER",
      exitCode: 9,
    });
  });
});

describe("updateSettings", () => {
  it("PATCHes /api/v1/admin/settings with partial body", async () => {
    let capturedUrl: string | undefined;
    let capturedBody: string | undefined;
    let capturedMethod: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = init?.body as string;
        capturedMethod = init?.method;
        return makeJsonResponse(
          200,
          {
            maxScreenShareQuality: "1080p30",
            fileUploadMaxSizeMb: 50,
            registrationEnabled: false,
          },
          { "x-request-id": "req_setset" },
        );
      },
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    const result = await updateSettings(client, {
      fileUploadMaxSizeMb: 50,
      registrationEnabled: false,
    });
    expect(capturedUrl).toBe("http://localhost:3005/api/v1/admin/settings");
    expect(capturedMethod).toBe("PATCH");
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      fileUploadMaxSizeMb: 50,
      registrationEnabled: false,
    });
    expect(result.requestId).toBe("req_setset");
  });

  it("maps 400 → E_VALIDATION (invalid quality value)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(400, {
        code: "VALIDATION_ERROR",
        message: "Invalid quality",
      }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      updateSettings(client, { maxScreenShareQuality: "invalid" }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it.each([
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      updateSettings(client, { registrationEnabled: false }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeAdminClient(fetchMock as unknown as typeof fetch);
    await expect(
      updateSettings(client, { registrationEnabled: false }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});
