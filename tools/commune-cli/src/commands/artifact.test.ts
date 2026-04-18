import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import path from "node:path";
import os from "node:os";

import {
  assertScopeExclusive,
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
  uploadArtifactFile,
} from "./artifact";
import { makeClient, makeJsonResponse } from "./_test-helpers";

describe("artifact.assertScopeExclusive (F065)", () => {
  it("allows neither scope (server-wide)", () => {
    expect(() => assertScopeExclusive({})).not.toThrow();
  });

  it("allows channelId alone", () => {
    expect(() => assertScopeExclusive({ channelId: "ch_1" })).not.toThrow();
  });

  it("allows categoryId alone", () => {
    expect(() => assertScopeExclusive({ categoryId: "cat_1" })).not.toThrow();
  });

  it("throws E_USAGE when both are set", () => {
    expect(() =>
      assertScopeExclusive({ channelId: "ch_1", categoryId: "cat_1" }),
    ).toThrow(/mutually exclusive/);
    let thrown: unknown = null;
    try {
      assertScopeExclusive({ channelId: "ch_1", categoryId: "cat_1" });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toMatchObject({ code: "E_USAGE", exitCode: 2 });
  });
});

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
    const client = makeClient(fetchMock);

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

  it("passes categoryId through the wire body (F065)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(201, { ok: true, value: { id: "art_1" } }),
      );
    const client = makeClient(fetchMock);

    await createArtifact(client, {
      serverId: "srv_1",
      categoryId: "cat_1",
      type: "markdown",
      title: "Playbook",
      content: "# plays",
    });

    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body).toEqual({
      serverId: "srv_1",
      categoryId: "cat_1",
      type: "markdown",
      title: "Playbook",
      content: "# plays",
    });
  });

  it("refuses channelId + categoryId together (E_USAGE)", async () => {
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock);
    await expect(
      createArtifact(client, {
        serverId: "srv_1",
        channelId: "ch_1",
        categoryId: "cat_1",
        type: "markdown",
        title: "x",
        content: "y",
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a 403 (no UPLOAD_ARTIFACTS) to E_AUTH", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(403, { code: "FORBIDDEN", message: "no permission" }),
      );
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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

  it("passes categoryId through the query string (F065)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        makeJsonResponse(200, { ok: true, value: { artifacts: [] } }),
      );
    const client = makeClient(fetchMock);

    await listArtifacts(client, {
      serverId: "srv_1",
      categoryId: "cat_1",
      limit: 20,
    });

    const url = fetchMock.mock.calls[0]![0] as string;
    expect(url).toContain("categoryId=cat_1");
  });

  it("refuses channelId + categoryId together (E_USAGE)", async () => {
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock);
    await expect(
      listArtifacts(client, {
        serverId: "srv_1",
        channelId: "ch_1",
        categoryId: "cat_1",
        limit: 20,
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("unwraps {value: {artifacts, hasMore}} correctly", async () => {
    const artifacts = [{ id: "art_1" }, { id: "art_2" }];
    const fetchMock = vi.fn().mockResolvedValue(
      makeJsonResponse(200, {
        ok: true,
        value: { artifacts, hasMore: true },
      }),
    );
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);
    const result = await getArtifact(client, "art_1");
    expect(result.data.artifact).toEqual({ id: "art_1" });
  });

  it("delete reports deleted: true", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true }));
    const client = makeClient(fetchMock);
    const result = await deleteArtifact(client, "art_1");
    expect(result.data).toEqual({ id: "art_1", deleted: true });
  });
});

describe("artifact.saveArtifact", () => {
  it("includes baseVersion + saveNonce when set", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(200, { ok: true, value: {} }));
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

    const result = await listArtifactVersions(client, "art_1");
    expect(result.data.items).toEqual(versions);
  });

  it("maps a 429 to E_RATE_LIMITED (exit 7)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(makeJsonResponse(429, { code: "RATE_LIMIT" }));
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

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
    const client = makeClient(fetchMock);

    await expect(
      renderArtifact(client, "art_1", { kind: "metadata" }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });
});

// ===========================================================================
// uploadArtifactFile (F064)
// ===========================================================================

describe("artifact.uploadArtifactFile", () => {
  let uploadTmpDir: string;

  beforeEach(async () => {
    uploadTmpDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "commune-cli-artifact-upload-"),
    );
  });
  afterEach(async () => {
    await fs.rm(uploadTmpDir, { recursive: true, force: true });
  });

  it("POSTs multipart form data to /api/v1/artifacts/upload and unwraps the envelope (exit 0)", async () => {
    const fixture = path.join(uploadTmpDir, "hello.md");
    await fs.writeFile(fixture, "# Hi");

    const captured: { url?: string; method?: string; body?: BodyInit | null } =
      {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body ?? null;
        return makeJsonResponse(
          201,
          {
            ok: true,
            value: {
              id: "art_1",
              type: "markdown",
              title: "hello",
              content: "# Hi",
            },
          },
          { "x-request-id": "req_upload" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await uploadArtifactFile(client, {
      serverId: "srv_1",
      path: fixture,
    });

    expect(result.data.artifact).toMatchObject({
      id: "art_1",
      type: "markdown",
    });
    expect(result.requestId).toBe("req_upload");
    expect(captured.url).toContain("/api/v1/artifacts/upload");
    expect(captured.method).toBe("POST");
    expect(captured.body).toBeInstanceOf(FormData);
    const form = captured.body as FormData;
    expect((form.get("file") as File).name).toBe("hello.md");
    expect(form.get("serverId")).toBe("srv_1");
  });

  it("forwards channelId, title, and summary when provided", async () => {
    const fixture = path.join(uploadTmpDir, "raw.json");
    await fs.writeFile(fixture, '{"k":1}');

    let form: FormData | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        form = init?.body as FormData;
        return makeJsonResponse(201, {
          ok: true,
          value: { id: "art_2" },
        });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await uploadArtifactFile(client, {
      serverId: "srv_1",
      channelId: "ch_1",
      path: fixture,
      title: "Custom",
      summary: "blurb",
    });

    expect(form?.get("channelId")).toBe("ch_1");
    expect(form?.get("title")).toBe("Custom");
    expect(form?.get("summary")).toBe("blurb");
  });

  it("forwards categoryId when provided (F065)", async () => {
    const fixture = path.join(uploadTmpDir, "pb.md");
    await fs.writeFile(fixture, "# plays");

    let form: FormData | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        form = init?.body as FormData;
        return makeJsonResponse(201, { ok: true, value: { id: "art_3" } });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await uploadArtifactFile(client, {
      serverId: "srv_1",
      categoryId: "cat_1",
      path: fixture,
    });

    expect(form?.get("categoryId")).toBe("cat_1");
    expect(form?.has("channelId")).toBe(false);
  });

  it("refuses channelId + categoryId together (E_USAGE)", async () => {
    const fixture = path.join(uploadTmpDir, "r.md");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, {
        serverId: "srv_1",
        channelId: "ch_1",
        categoryId: "cat_1",
        path: fixture,
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws E_USAGE when the local file is missing (exit 2)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "should not reach here" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, {
        serverId: "srv_1",
        path: path.join(uploadTmpDir, "missing.md"),
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a 400 UNSUPPORTED_TYPE to E_VALIDATION (exit 3)", async () => {
    const fixture = path.join(uploadTmpDir, "mystery.pdf");
    await fs.writeFile(fixture, "nope");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(400, {
        code: "UNSUPPORTED_TYPE",
        message: "Unsupported file type",
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, { serverId: "srv_1", path: fixture }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
  });

  it("maps a 403 response to E_AUTH (exit 4)", async () => {
    const fixture = path.join(uploadTmpDir, "r.md");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(403, { code: "FORBIDDEN", message: "no perms" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, { serverId: "srv_1", path: fixture }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
  });

  it("maps a 404 response to E_NOT_FOUND (exit 5)", async () => {
    const fixture = path.join(uploadTmpDir, "r.md");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { code: "NOT_FOUND", message: "no server" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, { serverId: "srv_1", path: fixture }),
    ).rejects.toMatchObject({ code: "E_NOT_FOUND", exitCode: 5 });
  });

  it("maps a 429 response to E_RATE_LIMITED (exit 7)", async () => {
    const fixture = path.join(uploadTmpDir, "r.md");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(429, { code: "RATE_LIMITED", message: "slow down" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, { serverId: "srv_1", path: fixture }),
    ).rejects.toMatchObject({ code: "E_RATE_LIMITED", exitCode: 7 });
  });

  it("maps a 500 response to E_SERVER (exit 9)", async () => {
    const fixture = path.join(uploadTmpDir, "r.md");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "boom" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, { serverId: "srv_1", path: fixture }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fixture = path.join(uploadTmpDir, "r.md");
    await fs.writeFile(fixture, "x");
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      uploadArtifactFile(client, { serverId: "srv_1", path: fixture }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});
