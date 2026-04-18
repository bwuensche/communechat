import { describe, it, expect, vi } from "vitest";

import { createBinding, deleteBinding, listBindings } from "./binding";
import { makeClient, makeJsonResponse } from "./_test-helpers";

describe("binding.createBinding", () => {
  it("POSTs to /servers/:serverId/agent-bindings with body fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(201, {
        id: "bnd_1",
        serverId: "srv_1",
        agentId: "u_agent",
        targetType: "category",
        targetId: "cat_1",
        priority: 0,
        enabled: true,
      }),
    );
    const client = makeClient(fetchMock);

    const result = await createBinding(client, {
      serverId: "srv_1",
      agentId: "u_agent",
      targetType: "category",
      targetId: "cat_1",
    });

    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toContain("/api/v1/servers/srv_1/agent-bindings");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      agentId: "u_agent",
      targetType: "category",
      targetId: "cat_1",
    });
    expect(result.data.binding).toMatchObject({
      id: "bnd_1",
      targetType: "category",
    });
  });

  it("passes priority / enabled / requireMentionOverride when set", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(201, {
        id: "bnd_2",
        priority: 42,
        enabled: false,
        requireMentionOverride: true,
      }),
    );
    const client = makeClient(fetchMock);

    await createBinding(client, {
      serverId: "srv_1",
      agentId: "u_agent",
      targetType: "channel",
      targetId: "ch_1",
      priority: 42,
      enabled: false,
      requireMentionOverride: true,
    });

    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body).toMatchObject({
      priority: 42,
      enabled: false,
      requireMentionOverride: true,
    });
  });

  it("maps 400 (cross-server category) to E_VALIDATION (exit 3)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(400, {
        code: "INVALID_INPUT",
        message: "category belongs to a different server",
      }),
    );
    const client = makeClient(fetchMock);
    await expect(
      createBinding(client, {
        serverId: "srv_1",
        agentId: "u_agent",
        targetType: "category",
        targetId: "cat_other",
      }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it("maps 409 (duplicate binding) to E_CONFLICT (exit 6)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(409, {
        code: "DUPLICATE_BINDING",
        message: "binding already exists",
      }),
    );
    const client = makeClient(fetchMock);
    await expect(
      createBinding(client, {
        serverId: "srv_1",
        agentId: "u_agent",
        targetType: "category",
        targetId: "cat_1",
      }),
    ).rejects.toMatchObject({ code: "E_CONFLICT", exitCode: 6 });
  });

  it("maps 403 (no agents:manage scope) to E_AUTH (exit 4)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(403, {
        code: "FORBIDDEN",
        message: "missing agents:manage",
      }),
    );
    const client = makeClient(fetchMock);
    await expect(
      createBinding(client, {
        serverId: "srv_1",
        agentId: "u_agent",
        targetType: "channel",
        targetId: "ch_1",
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps network failure to E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createBinding(client, {
        serverId: "srv_1",
        agentId: "u_agent",
        targetType: "channel",
        targetId: "ch_1",
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });

  it("maps 5xx to E_SERVER (exit 9)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(500, { message: "oops" }));
    const client = makeClient(fetchMock);
    await expect(
      createBinding(client, {
        serverId: "srv_1",
        agentId: "u_agent",
        targetType: "channel",
        targetId: "ch_1",
      }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});

describe("binding.listBindings", () => {
  it("GETs with query filters and returns items", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, [
        { id: "bnd_1", targetType: "channel" },
        { id: "bnd_2", targetType: "category" },
      ]),
    );
    const client = makeClient(fetchMock);

    const result = await listBindings(client, {
      serverId: "srv_1",
      agentId: "u_agent",
      targetType: "category",
    });

    const url = fetchMock.mock.calls[0]![0] as string;
    expect(url).toContain("/api/v1/servers/srv_1/agent-bindings");
    expect(url).toContain("agentId=u_agent");
    expect(url).toContain("targetType=category");
    expect(result.data.items).toHaveLength(2);
  });

  it("handles bare array and {bindings:[...]} wrapper shapes", async () => {
    const wrapped = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { bindings: [{ id: "bnd_x" }] }),
      );
    const client = makeClient(wrapped);
    const res = await listBindings(client, { serverId: "srv_1" });
    expect(res.data.items).toEqual([{ id: "bnd_x" }]);
  });

  it("maps 404 (server not found) to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(404, { code: "NOT_FOUND", message: "no server" }),
      );
    const client = makeClient(fetchMock);
    await expect(
      listBindings(client, { serverId: "srv_missing" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});

describe("binding.deleteBinding", () => {
  it("DELETEs and reports deleted:true", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true }));
    const client = makeClient(fetchMock);
    const result = await deleteBinding(client, {
      serverId: "srv_1",
      bindingId: "bnd_1",
    });
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toContain("/api/v1/servers/srv_1/agent-bindings/bnd_1");
    expect(init.method).toBe("DELETE");
    expect(result.data).toEqual({ id: "bnd_1", deleted: true });
  });

  it("maps 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(404, { code: "NOT_FOUND", message: "gone" }),
      );
    const client = makeClient(fetchMock);
    await expect(
      deleteBinding(client, { serverId: "srv_1", bindingId: "bnd_missing" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});
