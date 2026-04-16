import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import {
  listRoles,
  createRole,
  patchRole,
  assignRoles,
  addRoleToMember,
  describePermissions,
} from "./role";

// A minimal role shape that matches what the gateway serializes. Permissions
// are a decimal string on the wire.
function makeRole(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "r_abc",
    name: "viewers",
    color: null,
    permissions: "0",
    position: 1,
    isDefault: false,
    serverId: "srv_abc",
    ...overrides,
  };
}

// ===========================================================================
// listRoles
// ===========================================================================

describe("listRoles", () => {
  it("GETs /api/v1/servers/:id/roles and unwraps {roles: [...]}", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        { roles: [makeRole({ id: "r_1" }), makeRole({ id: "r_2" })] },
        { "x-request-id": "req_list" },
      );
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listRoles(client, "srv_abc");
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/roles",
    );
    expect(result.data.roles).toHaveLength(2);
    expect(result.requestId).toBe("req_list");
  });

  it("tolerates a missing 'roles' field in the response (returns empty)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(200, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listRoles(client, "srv_abc");
    expect(result.data.roles).toEqual([]);
  });

  it("maps 403 → E_AUTH (non-member)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { code: "NOT_MEMBER" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(listRoles(client, "srv_abc")).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
  });

  it("maps 404 → E_NOT_FOUND", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(404, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(listRoles(client, "srv_missing")).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(listRoles(client, "srv_abc")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });

  it("maps HTTP 500 → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(listRoles(client, "srv_abc")).rejects.toMatchObject({
      code: "E_SERVER",
      exitCode: 9,
    });
  });
});

// ===========================================================================
// createRole
// ===========================================================================

describe("createRole", () => {
  it("POSTs with name + optional color + optional permissions", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(
          201,
          { role: makeRole({ id: "r_new", name: "viewers" }) },
          { "x-request-id": "req_create" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createRole(client, {
      serverId: "srv_abc",
      name: "viewers",
      color: "#FF5733",
      permissions: "1024",
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      name: "viewers",
      color: "#FF5733",
      permissions: "1024",
    });
    expect(result.data.role.id).toBe("r_new");
    expect(result.requestId).toBe("req_create");
  });

  it("omits optional fields when not provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, { role: makeRole() });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createRole(client, { serverId: "srv_abc", name: "viewers" });
    expect(JSON.parse(capturedBody ?? "")).toEqual({ name: "viewers" });
  });

  it("rejects garbage --permissions values before sending the request (E_VALIDATION)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(201, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createRole(client, {
        serverId: "srv_abc",
        name: "viewers",
        permissions: "not-a-number",
      }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
    // The request must not have been sent.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps 403 → E_AUTH (missing roles:manage scope)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(403, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createRole(client, { serverId: "srv_abc", name: "viewers" }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps 400 → E_VALIDATION (gateway rejects duplicate / cap exceeded)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(400, { code: "DUPLICATE_NAME" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createRole(client, { serverId: "srv_abc", name: "existing" }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it.each([
    [404, "E_NOT_FOUND", 5],
    [409, "E_CONFLICT", 6],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createRole(client, { serverId: "srv_abc", name: "viewers" }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createRole(client, { serverId: "srv_abc", name: "viewers" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// patchRole
// ===========================================================================

describe("patchRole", () => {
  it("PATCHes with only the fields that changed", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(200, { role: makeRole({ name: "new-name" }) });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await patchRole(client, { roleId: "r_abc", name: "new-name" });
    expect(JSON.parse(capturedBody ?? "")).toEqual({ name: "new-name" });
  });

  it("refuses when no field is passed (E_USAGE)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(200, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(patchRole(client, { roleId: "r_abc" })).rejects.toMatchObject({
      code: "E_USAGE",
      exitCode: 2,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects --permissions combined with --add (E_USAGE)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(200, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      patchRole(client, {
        roleId: "r_abc",
        permissions: "1024",
        add: ["UPLOAD_ARTIFACTS"],
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("--add: GETs current role, computes bitwise-OR, PATCHes merged value", async () => {
    // Current role has no permissions; after --add UPLOAD_ARTIFACTS it should
    // carry that one bit set.
    const urlHits: string[] = [];
    const methodHits: string[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        urlHits.push(String(input));
        methodHits.push(init?.method ?? "GET");
        if ((init?.method ?? "GET") === "GET") {
          return makeJsonResponse(200, {
            role: makeRole({ id: "r_abc", permissions: "0" }),
          });
        }
        return makeJsonResponse(200, { role: makeRole({ id: "r_abc" }) });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await patchRole(client, { roleId: "r_abc", add: ["UPLOAD_ARTIFACTS"] });
    expect(methodHits).toEqual(["GET", "PATCH"]);
    expect(urlHits[0]).toBe("http://localhost:3000/api/v1/roles/r_abc");
    expect(urlHits[1]).toBe("http://localhost:3000/api/v1/roles/r_abc");
    // PATCH body must contain the merged bitmap as a decimal string, never
    // a raw BigInt (would crash JSON.stringify).
    const patchCall = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "PATCH",
    );
    const body = JSON.parse((patchCall?.[1] as RequestInit).body as string) as {
      permissions: string;
    };
    expect(typeof body.permissions).toBe("string");
    expect(BigInt(body.permissions)).toBeGreaterThan(0n);
  });

  it("--add: unknown permission name fails closed with E_USAGE (never ships 0n)", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        makeJsonResponse(200, { role: makeRole({ permissions: "0" }) }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      patchRole(client, { roleId: "r_abc", add: ["NOT_A_REAL_PERM"] }),
    ).rejects.toMatchObject({ code: "E_USAGE" });
    // GET for current role ran, PATCH must not have.
    const methods = fetchMock.mock.calls.map((c) => c[1]?.method ?? "GET");
    expect(methods).not.toContain("PATCH");
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      patchRole(client, { roleId: "r_abc", name: "new-name" }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      patchRole(client, { roleId: "r_abc", name: "new-name" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("--remove strips bits from the current mask via bitwise AND-NOT", async () => {
    const { PERMISSION_CATALOG_BY_KEY } = await import("@commune/permissions");
    const currentBits =
      PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit |
      PERMISSION_CATALOG_BY_KEY.VIEW_ARTIFACTS.bit;

    let patchBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? "GET") === "GET") {
          return makeJsonResponse(200, {
            role: makeRole({ permissions: currentBits.toString() }),
          });
        }
        patchBody = init?.body as string;
        return makeJsonResponse(200, { role: makeRole() });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await patchRole(client, {
      roleId: "r_abc",
      remove: ["UPLOAD_ARTIFACTS"],
    });
    const parsed = JSON.parse(patchBody ?? "{}") as { permissions: string };
    // Only VIEW_ARTIFACTS should remain after removing UPLOAD_ARTIFACTS.
    expect(BigInt(parsed.permissions)).toBe(
      PERMISSION_CATALOG_BY_KEY.VIEW_ARTIFACTS.bit,
    );
  });
});

// ===========================================================================
// assignRoles
// ===========================================================================

describe("assignRoles (SET semantics)", () => {
  it("PATCHes with the exact roleIds array", async () => {
    let capturedUrl: string | undefined;
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = init?.body as string;
        return makeJsonResponse(
          200,
          {
            member: {
              userId: "u_x",
              roleIds: ["r_a", "r_b"],
            },
          },
          { "x-request-id": "req_assign" },
        );
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await assignRoles(client, {
      serverId: "srv_abc",
      userId: "u_x",
      roleIds: ["r_a", "r_b"],
    });
    expect(capturedUrl).toBe(
      "http://localhost:3000/api/v1/servers/srv_abc/members/u_x/roles",
    );
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      roleIds: ["r_a", "r_b"],
    });
    expect(result.data.member.roleIds).toEqual(["r_a", "r_b"]);
  });

  it("maps 403 → E_AUTH (missing members:manage scope)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(403, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      assignRoles(client, {
        serverId: "srv_abc",
        userId: "u_x",
        roleIds: ["r_a"],
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      assignRoles(client, {
        serverId: "srv_abc",
        userId: "u_x",
        roleIds: ["r_a"],
      }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      assignRoles(client, {
        serverId: "srv_abc",
        userId: "u_x",
        roleIds: ["r_a"],
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// addRoleToMember (convenience, read-modify-write)
// ===========================================================================

describe("addRoleToMember", () => {
  it("GETs member → PATCHes with the role appended when member has no prior roles", async () => {
    const urlHits: string[] = [];
    const methodHits: string[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        urlHits.push(String(input));
        methodHits.push(init?.method ?? "GET");
        if ((init?.method ?? "GET") === "GET") {
          return makeJsonResponse(200, {
            member: { userId: "u_x", roleIds: [] },
          });
        }
        return makeJsonResponse(200, {
          member: { userId: "u_x", roleIds: ["r_new"] },
        });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await addRoleToMember(client, {
      serverId: "srv_abc",
      userId: "u_x",
      roleId: "r_new",
    });
    expect(methodHits).toEqual(["GET", "PATCH"]);
    expect(result.data.alreadyAssigned).toBe(false);
    expect(result.data.warnings).toEqual([]);
    expect(result.data.member.roleIds).toContain("r_new");
  });

  it("is idempotent — if member already has the role, skips PATCH and returns alreadyAssigned=true", async () => {
    const methodHits: string[] = [];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        methodHits.push(init?.method ?? "GET");
        if ((init?.method ?? "GET") === "GET") {
          return makeJsonResponse(200, {
            member: { userId: "u_x", roleIds: ["r_existing"] },
          });
        }
        throw new Error("PATCH should not be called in the idempotent path");
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await addRoleToMember(client, {
      serverId: "srv_abc",
      userId: "u_x",
      roleId: "r_existing",
    });
    expect(methodHits).toEqual(["GET"]);
    expect(result.data.alreadyAssigned).toBe(true);
    expect(result.data.warnings).toEqual([]);
  });

  it("emits a race-warning when member has one or more existing non-matching roles", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? "GET") === "GET") {
          return makeJsonResponse(200, {
            member: { userId: "u_x", roleIds: ["r_old"] },
          });
        }
        return makeJsonResponse(200, {
          member: { userId: "u_x", roleIds: ["r_old", "r_new"] },
        });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await addRoleToMember(client, {
      serverId: "srv_abc",
      userId: "u_x",
      roleId: "r_new",
    });
    expect(result.data.warnings).toHaveLength(1);
    expect(result.data.warnings[0]).toMatch(/existing role/);
    expect(result.data.warnings[0]).toMatch(/role assign/);
  });

  it("maps 404 on the GET step → E_NOT_FOUND (member missing)", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(404, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      addRoleToMember(client, {
        serverId: "srv_abc",
        userId: "u_missing",
        roleId: "r_x",
      }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
  ] as const)(
    "maps HTTP %d on the GET step → %s (exit %d)",
    async (status, code, exitCode) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        addRoleToMember(client, {
          serverId: "srv_abc",
          userId: "u_x",
          roleId: "r_new",
        }),
      ).rejects.toMatchObject({ code, exitCode });
    },
  );

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      addRoleToMember(client, {
        serverId: "srv_abc",
        userId: "u_x",
        roleId: "r_new",
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("maps HTTP 500 on the GET step → E_SERVER (exit 9)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "Internal Server Error" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      addRoleToMember(client, {
        serverId: "srv_abc",
        userId: "u_x",
        roleId: "r_new",
      }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});

// ===========================================================================
// describePermissions (local, pure)
// ===========================================================================

describe("describePermissions", () => {
  it("returns 0 entries for 0", () => {
    const result = describePermissions("0");
    expect(result).toEqual({ bits: "0", count: 0, entries: [] });
  });

  it("returns a decoded entry list whose envelope contains no raw BigInt", async () => {
    const { PERMISSION_CATALOG_BY_KEY } = await import("@commune/permissions");
    const bits =
      PERMISSION_CATALOG_BY_KEY.UPLOAD_ARTIFACTS.bit |
      PERMISSION_CATALOG_BY_KEY.VIEW_ARTIFACTS.bit;
    const result = describePermissions(bits.toString());
    expect(result.count).toBe(2);
    // Every field must be a primitive that JSON.stringify can handle.
    // `JSON.stringify` throws on raw BigInt, so this call is the assertion.
    expect(() => JSON.stringify(result)).not.toThrow();
    // And every entry.bit should be a string (not bigint).
    for (const entry of result.entries) {
      expect(typeof entry.bit).toBe("string");
      expect(typeof entry.key).toBe("string");
    }
  });

  it("throws E_VALIDATION on garbage input", () => {
    expect(() => describePermissions("not-a-number")).toThrowError(
      expect.objectContaining({ code: "E_VALIDATION", exitCode: 3 }),
    );
  });
});
