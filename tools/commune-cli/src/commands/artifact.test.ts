import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createArtifact,
  deleteArtifact,
  getArtifact,
  listArtifactVersions,
  listArtifacts,
  lockArtifact,
  renderArtifact,
  resolveRenderMode,
  restoreArtifactVersion,
  saveArtifact,
  unlockArtifact,
} from "./artifact";
import { makeClient, makeJsonResponse } from "./_test-helpers";

describe("artifact.resolveRenderMode", () => {
  it("accepts --output alone", () => {
    expect(resolveRenderMode({ output: "./out.html" })).toEqual({
      kind: "download",
      outputPath: "./out.html",
    });
  });

  it("accepts --metadata-only alone", () => {
    expect(resolveRenderMode({ metadataOnly: true })).toEqual({
      kind: "metadata",
    });
  });

  it("rejects both together with E_USAGE", () => {
    expect(() =>
      resolveRenderMode({ output: "./x", metadataOnly: true }),
    ).toThrow(/mutually exclusive/);
  });

  it("rejects neither with E_USAGE + nextActions", () => {
    let thrown: unknown = null;
    try {
      resolveRenderMode({});
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toMatchObject({
      code: "E_USAGE",
      exitCode: 2,
      nextActions: [
        expect.objectContaining({ command: "commune-cli artifact render" }),
        expect.objectContaining({ command: "commune-cli artifact render" }),
      ],
    });
  });
});

describe("artifact.createArtifact", () => {
  it("POSTs the body + unwraps {ok:true, value:{…}}", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(201, {
        ok: true,
        value: { id: "art_1", type: "html", title: "demo" },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await createArtifact(client, {
      serverId: "srv_1",
      type: "html",
      title: "demo",
      content: "<h1>hi</h1>",
    });

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      serverId: "srv_1",
      type: "html",
      title: "demo",
      content: "<h1>hi</h1>",
    });
    expect(result.data.artifact).toMatchObject({ id: "art_1" });
  });

  it("maps a 403 (no UPLOAD_ARTIFACTS) to E_AUTH", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(403, { code: "FORBIDDEN", message: "no permission" }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      createArtifact(client, {
        serverId: "srv_1",
        type: "html",
        title: "x",
        content: "y",
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });
});

describe("artifact.listArtifacts", () => {
  it("passes serverId + filters through the query string", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: { artifacts: [], hasMore: false },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await listArtifacts(client, {
      serverId: "srv_1",
      type: "html",
      search: "demo",
      limit: 10,
    });

    const url = fetchMock.mock.calls[0]![0] as string;
    expect(url).toContain("serverId=srv_1");
    expect(url).toContain("type=html");
    expect(url).toContain("search=demo");
    expect(url).toContain("limit=10");
  });

  it("unwraps {value: {artifacts, hasMore}} correctly", async () => {
    const artifacts = [{ id: "art_1" }, { id: "art_2" }];
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: { artifacts, hasMore: true },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await listArtifacts(client, {
      serverId: "srv_1",
      limit: 20,
    });
    expect(result.data.items).toEqual(artifacts);
    expect(result.data.hasMore).toBe(true);
  });

  it("returns empty array + hasMore:false when value is missing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await listArtifacts(client, {
      serverId: "srv_1",
      limit: 20,
    });
    expect(result.data.items).toEqual([]);
    expect(result.data.hasMore).toBe(false);
  });
});

describe("artifact.getArtifact / deleteArtifact", () => {
  it("get unwraps the envelope", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { ok: true, value: { id: "art_1" } }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await getArtifact(client, "art_1");
    expect(result.data.artifact).toEqual({ id: "art_1" });
  });

  it("delete reports deleted: true", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true }));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await deleteArtifact(client, "art_1");
    expect(result.data).toEqual({ id: "art_1", deleted: true });
  });
});

describe("artifact.saveArtifact", () => {
  it("includes baseVersion + saveNonce when set", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value: {} }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await saveArtifact(client, "art_1", {
      title: "new",
      baseVersion: "2026-04-17T00:00:00Z",
      saveNonce: "nonce-123",
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body).toEqual({
      title: "new",
      saveNonce: "nonce-123",
      baseVersion: "2026-04-17T00:00:00Z",
    });
  });

  it("maps a 409 VERSION_CONFLICT to E_CONFLICT (exit 6)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(409, {
        code: "VERSION_CONFLICT",
        message: "stale",
        data: { currentUpdatedAt: "2026-04-17T00:00:01Z" },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      saveArtifact(client, "art_1", { title: "x" }),
    ).rejects.toMatchObject({ code: "E_CONFLICT", exitCode: 6 });
  });
});

describe("artifact.listArtifactVersions", () => {
  it("unwraps {value: {versions, retentionCap}} correctly", async () => {
    const versions = [{ id: "v_1" }, { id: "v_2" }];
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: { versions, retentionCap: 50 },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await listArtifactVersions(client, "art_1");
    expect(result.data.items).toEqual(versions);
    expect(result.data.retentionCap).toBe(50);
  });

  it("maps a 429 to E_RATE_LIMITED (exit 7)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(429, { code: "RATE_LIMIT" }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(listArtifactVersions(client, "art_1")).rejects.toMatchObject({
      code: "E_RATE_LIMITED",
      exitCode: 7,
    });
  });
});

describe("artifact.restoreArtifactVersion / lock / unlock", () => {
  it("restore POSTs to the restore endpoint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value: {} }));
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await restoreArtifactVersion(client, "art_1", "v_1");
    expect(fetchMock.mock.calls[0]![0]).toContain(
      "/api/v1/artifacts/art_1/versions/v_1/restore",
    );
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe("POST");
  });

  it("lock maps a 409 LOCK_HELD to E_CONFLICT", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(409, {
        code: "LOCK_HELD",
        message: "held",
        data: { holder: { editorId: "u_1" } },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(lockArtifact(client, "art_1")).rejects.toMatchObject({
      code: "E_CONFLICT",
      exitCode: 6,
    });
  });

  it("unlock reports released: true", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { ok: true, value: { released: true } }),
      );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await unlockArtifact(client, "art_1");
    expect(result.data).toEqual({ id: "art_1", released: true });
  });
});

describe("artifact.renderArtifact", () => {
  it("metadata-only: returns content-type without writing to disk", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<h1>rendered</h1>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const result = await renderArtifact(client, "art_1", { kind: "metadata" });
    expect(result.data).toMatchObject({
      id: "art_1",
      metadataOnly: true,
      contentType: "text/html; charset=utf-8",
    });
  });

  it("download HTML: writes the raw body to disk", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<h1>hello</h1>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const dir = mkdtempSync(join(tmpdir(), "artifact-render-"));
    const outPath = join(dir, "art.html");
    try {
      const result = await renderArtifact(client, "art_1", {
        kind: "download",
        outputPath: outPath,
      });
      expect(result.data).toMatchObject({
        id: "art_1",
        contentType: "text/html; charset=utf-8",
      });
      expect(readFileSync(outPath, "utf-8")).toBe("<h1>hello</h1>");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("download JSON: extracts .value.content before writing to disk", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          value: { content: "# heading\n", type: "markdown" },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const dir = mkdtempSync(join(tmpdir(), "artifact-render-"));
    const outPath = join(dir, "art.md");
    try {
      await renderArtifact(client, "art_1", {
        kind: "download",
        outputPath: outPath,
      });
      expect(readFileSync(outPath, "utf-8")).toBe("# heading\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("maps a 404 to E_NOT_FOUND (exit 5)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: "NOT_FOUND" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(
      renderArtifact(client, "art_1", { kind: "metadata" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});
