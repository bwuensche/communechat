import { describe, it, expect, vi } from "vitest";

import { createCategory, deleteCategory, listCategories } from "./category";
import { makeClient, makeJsonResponse } from "./_test-helpers";

describe("category.createCategory", () => {
  it("POSTs to /servers/:serverId/categories and unwraps {category}", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(201, {
        category: { id: "cat_1", name: "Support", position: 0 },
      }),
    );
    const client = makeClient(fetchMock);

    const result = await createCategory(client, {
      serverId: "srv_1",
      name: "Support",
    });

    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toContain("/api/v1/servers/srv_1/categories");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ name: "Support" });
    expect(result.data.category).toMatchObject({
      id: "cat_1",
      name: "Support",
    });
  });

  it("passes position when set", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(201, { category: { id: "cat_2" } }));
    const client = makeClient(fetchMock);
    await createCategory(client, {
      serverId: "srv_1",
      name: "Eng",
      position: 3,
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body).toEqual({ name: "Eng", position: 3 });
  });

  it("maps 400 (invalid name) to E_VALIDATION (exit 3)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(400, {
        code: "INVALID_INPUT",
        message: "name must be 1-100 chars",
      }),
    );
    const client = makeClient(fetchMock);
    await expect(
      createCategory(client, { serverId: "srv_1", name: "" }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it("maps 403 (no MANAGE_CHANNELS) to E_AUTH (exit 4)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(403, {
        code: "FORBIDDEN",
        message: "missing channels:manage",
      }),
    );
    const client = makeClient(fetchMock);
    await expect(
      createCategory(client, { serverId: "srv_1", name: "Support" }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps 5xx to E_SERVER (exit 9)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(500, { message: "boom" }));
    const client = makeClient(fetchMock);
    await expect(
      createCategory(client, { serverId: "srv_1", name: "Support" }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });
});

describe("category.listCategories", () => {
  it("flattens server-channels response to category rows (without channels)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        categories: [
          {
            id: "cat_1",
            name: "Support",
            position: 0,
            channels: [{ id: "ch_1", name: "general" }],
          },
          {
            id: "cat_2",
            name: "Eng",
            position: 1,
            channels: [],
          },
        ],
        uncategorized: [{ id: "ch_2", name: "random" }],
      }),
    );
    const client = makeClient(fetchMock);

    const result = await listCategories(client, { serverId: "srv_1" });
    expect(result.data.items).toHaveLength(2);
    expect(result.data.items[0]).toEqual({
      id: "cat_1",
      name: "Support",
      position: 0,
    });
    expect(result.data.items[1]).toEqual({
      id: "cat_2",
      name: "Eng",
      position: 1,
    });
  });

  it("returns empty stream when server has no categories", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { categories: [], uncategorized: [] }),
      );
    const client = makeClient(fetchMock);
    const result = await listCategories(client, { serverId: "srv_1" });
    expect(result.data.items).toEqual([]);
  });

  it("maps 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(404, { code: "NOT_FOUND", message: "no server" }),
      );
    const client = makeClient(fetchMock);
    await expect(
      listCategories(client, { serverId: "srv_missing" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});

describe("category.deleteCategory", () => {
  it("DELETEs /categories/:id and reports deleted:true", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { success: true }));
    const client = makeClient(fetchMock);
    const result = await deleteCategory(client, "cat_1");
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toContain("/api/v1/categories/cat_1");
    expect(init.method).toBe("DELETE");
    expect(result.data).toEqual({ id: "cat_1", deleted: true });
  });

  it("maps 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(404, { code: "NOT_FOUND", message: "gone" }),
      );
    const client = makeClient(fetchMock);
    await expect(deleteCategory(client, "cat_missing")).rejects.toMatchObject({
      code: "E_NOT_FOUND",
      exitCode: 5,
    });
  });
});
