/**
 * Tests for the F063 updateArtifact helper and typed error hierarchy.
 *
 * Covers:
 *   - Happy path: wire body includes saveNonce + optional baseVersion,
 *     response envelope `{ ok, value }` is unwrapped to an Artifact.
 *   - saveNonce auto-generation is stable across retries (same nonce on
 *     attempt 1 and attempt 2 when the first attempt throws a 5xx).
 *   - Caller-supplied saveNonce is forwarded unchanged.
 *   - 4xx responses (incl. 409) are NOT retried and throw the matching
 *     typed error.
 *   - Each typed error class decodes the gateway's `{ code, message, ... }`
 *     body into its structured fields.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createArtifact,
  listArtifacts,
  updateArtifact,
  uploadArtifactFile,
  ArtifactApiError,
  ArtifactLockHeldError,
  ArtifactLockExpiringError,
  ArtifactVersionConflictError,
  ArtifactUnsupportedTypeError,
  ArtifactContentTooLargeError,
  ArtifactTooLargeError,
  ArtifactNotFoundError,
  ArtifactForbiddenError,
  ArtifactRateLimitedError,
} from "../src/artifacts.js";
import type { CommuneRuntime } from "../src/runtime.js";
import type { Artifact } from "../src/types/plugin-sdk.js";

function createMockRuntime(fetchFn: ReturnType<typeof vi.fn>): CommuneRuntime {
  return {
    api: {
      id: "commune",
      config: {},
      runtime: { channel: {} },
      registerChannel: vi.fn(),
      registerTool: vi.fn(),
      registerService: vi.fn(),
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
    } as any,
    http: {
      fetch: fetchFn,
      upload: vi.fn(),
    },
    ws: new Map([["default", {} as WebSocket]]),
    cache: {
      selfInfo: new Map(),
      servers: new Map(),
    },
    forwardAuth: null,
  };
}

function okResponse(artifact: Partial<Artifact>): Response {
  return {
    ok: true,
    status: 200,
    json: () =>
      Promise.resolve({
        ok: true,
        value: {
          id: "art-1",
          type: "markdown",
          title: "Roadmap",
          content: "# v2",
          createdAt: "2026-04-15T00:00:00.000Z",
          updatedAt: "2026-04-15T12:00:00.000Z",
          versionCount: 2,
          ...artifact,
        },
      }),
    text: () => Promise.resolve(""),
  } as unknown as Response;
}

function errorResponse(
  status: number,
  body: Record<string, unknown>,
): Response {
  return {
    ok: false,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

function parseRequestBody(
  calls: unknown[][],
  callIndex: number,
): Record<string, unknown> {
  const call = calls[callIndex];
  const init = call![2] as { body?: string };
  return JSON.parse(init.body ?? "{}");
}

describe("updateArtifact — happy path", () => {
  let runtime: CommuneRuntime;
  let fetchFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fetchFn = vi
      .fn()
      .mockResolvedValue(okResponse({ content: "# v2", versionCount: 2 }));
    runtime = createMockRuntime(fetchFn);
  });

  it("PUTs to artifacts/{id} with a generated saveNonce", async () => {
    const result = await updateArtifact(runtime, "art-1", {
      content: "# v2",
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][1]).toBe("artifacts/art-1");
    expect(fetchFn.mock.calls[0][2]).toMatchObject({ method: "PUT" });

    const body = parseRequestBody(fetchFn.mock.calls, 0);
    expect(body.content).toBe("# v2");
    expect(typeof body.saveNonce).toBe("string");
    expect(body.saveNonce).toMatch(/^[0-9a-f-]{36}$/i);

    // Gateway response envelope `{ ok, value }` is unwrapped
    expect(result.id).toBe("art-1");
    expect(result.versionCount).toBe(2);
  });

  it("forwards baseVersion when provided", async () => {
    await updateArtifact(
      runtime,
      "art-1",
      { content: "# v2" },
      { baseVersion: "2026-04-15T11:00:00.000Z" },
    );
    const body = parseRequestBody(fetchFn.mock.calls, 0);
    expect(body.baseVersion).toBe("2026-04-15T11:00:00.000Z");
  });

  it("omits baseVersion from the body when not provided", async () => {
    await updateArtifact(runtime, "art-1", { content: "# v2" });
    const body = parseRequestBody(fetchFn.mock.calls, 0);
    expect("baseVersion" in body).toBe(false);
  });

  it("forwards caller-supplied saveNonce unchanged", async () => {
    const nonce = "11111111-2222-3333-4444-555555555555";
    await updateArtifact(
      runtime,
      "art-1",
      { content: "# v2" },
      { saveNonce: nonce },
    );
    const body = parseRequestBody(fetchFn.mock.calls, 0);
    expect(body.saveNonce).toBe(nonce);
  });

  it("rejects empty changes up front (no network call)", async () => {
    await expect(updateArtifact(runtime, "art-1", {})).rejects.toThrow(
      /at least one field/,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects >5MB content up front (no network call)", async () => {
    const huge = "x".repeat(5 * 1024 * 1024 + 1);
    await expect(
      updateArtifact(runtime, "art-1", { content: huge }),
    ).rejects.toThrow(/maximum size/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("updateArtifact — retry stability", () => {
  let runtime: CommuneRuntime;
  let fetchFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reuses the same saveNonce across 5xx retries (F062 idempotency)", async () => {
    fetchFn = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503, { message: "down" }))
      .mockResolvedValueOnce(okResponse({ content: "# v2" }));
    runtime = createMockRuntime(fetchFn);

    await updateArtifact(runtime, "art-1", { content: "# v2" });

    expect(fetchFn).toHaveBeenCalledTimes(2);
    const body1 = parseRequestBody(fetchFn.mock.calls, 0);
    const body2 = parseRequestBody(fetchFn.mock.calls, 1);
    expect(body1.saveNonce).toEqual(body2.saveNonce);
  });

  it("does NOT retry 409 responses (VERSION_CONFLICT throws immediately)", async () => {
    fetchFn = vi.fn().mockResolvedValue(
      errorResponse(409, {
        code: "VERSION_CONFLICT",
        message: "stale",
        currentUpdatedAt: "2026-04-15T12:30:00.000Z",
      }),
    );
    runtime = createMockRuntime(fetchFn);

    await expect(
      updateArtifact(runtime, "art-1", { content: "# v2" }),
    ).rejects.toBeInstanceOf(ArtifactVersionConflictError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("updateArtifact — typed error decoding", () => {
  let runtime: CommuneRuntime;
  let fetchFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function expectErrorCode<E extends ArtifactApiError>(
    status: number,
    body: Record<string, unknown>,
    Ctor: new (...args: any[]) => E,
    code: string,
  ): Promise<E> {
    fetchFn = vi.fn().mockResolvedValue(errorResponse(status, body));
    runtime = createMockRuntime(fetchFn);
    try {
      await updateArtifact(runtime, "art-1", { content: "# v2" });
      throw new Error("expected updateArtifact to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(Ctor);
      expect(err).toBeInstanceOf(ArtifactApiError);
      expect((err as ArtifactApiError).code).toBe(code);
      expect((err as ArtifactApiError).status).toBe(status);
      return err as E;
    }
  }

  it("decodes LOCK_HELD into ArtifactLockHeldError with holder metadata", async () => {
    const err = await expectErrorCode(
      409,
      {
        code: "LOCK_HELD",
        message: "held",
        holder: {
          editorId: "user-2",
          expiresAt: "2026-04-15T12:05:00.000Z",
        },
      },
      ArtifactLockHeldError,
      "LOCK_HELD",
    );
    expect(err.holder?.editorId).toBe("user-2");
    expect(err.holder?.expiresAt).toBe("2026-04-15T12:05:00.000Z");
  });

  it("decodes LOCK_EXPIRING into ArtifactLockExpiringError", async () => {
    await expectErrorCode(
      409,
      { code: "LOCK_EXPIRING", message: "expiring soon" },
      ArtifactLockExpiringError,
      "LOCK_EXPIRING",
    );
  });

  it("decodes VERSION_CONFLICT with currentUpdatedAt", async () => {
    const err = await expectErrorCode(
      409,
      {
        code: "VERSION_CONFLICT",
        message: "stale",
        currentUpdatedAt: "2026-04-15T12:30:00.000Z",
      },
      ArtifactVersionConflictError,
      "VERSION_CONFLICT",
    );
    expect(err.currentUpdatedAt).toBe("2026-04-15T12:30:00.000Z");
  });

  it("decodes UNSUPPORTED_TYPE with 400 status", async () => {
    await expectErrorCode(
      400,
      { code: "UNSUPPORTED_TYPE", message: "html artifacts are not editable" },
      ArtifactUnsupportedTypeError,
      "UNSUPPORTED_TYPE",
    );
  });

  it("decodes CONTENT_TOO_LARGE with 400 status", async () => {
    await expectErrorCode(
      400,
      { code: "CONTENT_TOO_LARGE", message: "too big" },
      ArtifactContentTooLargeError,
      "CONTENT_TOO_LARGE",
    );
  });

  it("decodes NOT_FOUND with 404 status", async () => {
    await expectErrorCode(
      404,
      { code: "NOT_FOUND", message: "no such artifact" },
      ArtifactNotFoundError,
      "NOT_FOUND",
    );
  });

  it("decodes RATE_LIMITED with retryAfterMs", async () => {
    const err = await expectErrorCode(
      429,
      { code: "RATE_LIMITED", message: "too fast", retryAfterMs: 1500 },
      ArtifactRateLimitedError,
      "RATE_LIMITED",
    );
    expect(err.retryAfterMs).toBe(1500);
  });

  it("decodes PERMISSION_DENIED 403 into ArtifactForbiddenError", async () => {
    fetchFn = vi.fn().mockResolvedValue(
      errorResponse(403, {
        code: "PERMISSION_DENIED",
        message: "no EDIT_ARTIFACTS",
      }),
    );
    runtime = createMockRuntime(fetchFn);
    await expect(
      updateArtifact(runtime, "art-1", { content: "# v2" }),
    ).rejects.toBeInstanceOf(ArtifactForbiddenError);
  });

  it("falls back to generic ArtifactApiError for unknown codes", async () => {
    fetchFn = vi
      .fn()
      .mockResolvedValue(
        errorResponse(418, { code: "TEAPOT", message: "I'm a teapot" }),
      );
    runtime = createMockRuntime(fetchFn);
    try {
      await updateArtifact(runtime, "art-1", { content: "# v2" });
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(ArtifactApiError);
      expect((err as ArtifactApiError).code).toBe("TEAPOT");
      expect((err as ArtifactApiError).status).toBe(418);
    }
  });
});

// ─── F064: uploadArtifactFile ─────────────────────────────────────────

/**
 * Helper: base64-encode a UTF-8 string using only web-standard APIs
 * (matches the helper's decode path in artifacts.ts).
 */
function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function uploadOkResponse(artifact: Partial<Artifact>): Response {
  return {
    ok: true,
    status: 201,
    json: () =>
      Promise.resolve({
        ok: true,
        value: {
          id: "art-upload-1",
          type: "markdown",
          title: "README",
          content: "# Hello",
          createdAt: "2026-04-17T00:00:00.000Z",
          updatedAt: "2026-04-17T00:00:00.000Z",
          ...artifact,
        },
      }),
    text: () => Promise.resolve(""),
  } as unknown as Response;
}

function parseFormDataCall(
  calls: unknown[][],
  callIndex: number,
): { path: string; form: FormData } {
  const call = calls[callIndex]!;
  const path = call[1] as string;
  const form = call[2] as FormData;
  return { path, form };
}

describe("uploadArtifactFile — happy path", () => {
  let runtime: CommuneRuntime;
  let uploadFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    uploadFn = vi.fn().mockResolvedValue(uploadOkResponse({}));
    runtime = createMockRuntime(vi.fn());
    runtime.http.upload = uploadFn;
  });

  it("POSTs multipart to artifacts/upload with the decoded file", async () => {
    const result = await uploadArtifactFile(runtime, {
      serverId: "11111111-1111-1111-1111-111111111111",
      channelId: "22222222-2222-2222-2222-222222222222",
      title: "README",
      file: {
        mimeType: "text/markdown",
        base64EncodedContent: b64encode("# Hello"),
        filename: "README.md",
      },
    });

    expect(uploadFn).toHaveBeenCalledTimes(1);
    const { path, form } = parseFormDataCall(uploadFn.mock.calls, 0);
    expect(path).toBe("artifacts/upload");
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("serverId")).toBe("11111111-1111-1111-1111-111111111111");
    expect(form.get("channelId")).toBe("22222222-2222-2222-2222-222222222222");
    expect(form.get("title")).toBe("README");

    const file = form.get("file") as File;
    expect(file).toBeInstanceOf(Blob);
    expect(file.type).toBe("text/markdown");
    const fileText = await file.text();
    expect(fileText).toBe("# Hello");

    // Envelope unwrapped
    expect(result.id).toBe("art-upload-1");
    expect(result.type).toBe("markdown");
  });

  it("uploads a binary image (PNG) preserving bytes and MIME", async () => {
    // A tiny 4-byte PNG-ish binary payload
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const base64 = btoa(bin);

    uploadFn.mockResolvedValueOnce(
      uploadOkResponse({ id: "art-png-1", type: "image" }),
    );

    const result = await uploadArtifactFile(runtime, {
      serverId: "11111111-1111-1111-1111-111111111111",
      file: {
        mimeType: "image/png",
        base64EncodedContent: base64,
        filename: "pixel.png",
      },
    });

    expect(result.type).toBe("image");
    const { form } = parseFormDataCall(uploadFn.mock.calls, 0);
    const file = form.get("file") as File;
    expect(file.type).toBe("image/png");
    const roundtrip = new Uint8Array(await file.arrayBuffer());
    expect(Array.from(roundtrip)).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("omits optional fields when not provided", async () => {
    await uploadArtifactFile(runtime, {
      serverId: "11111111-1111-1111-1111-111111111111",
      file: {
        mimeType: "text/markdown",
        base64EncodedContent: b64encode("# Hello"),
        filename: "README.md",
      },
    });
    const { form } = parseFormDataCall(uploadFn.mock.calls, 0);
    expect(form.get("channelId")).toBeNull();
    expect(form.get("title")).toBeNull();
    expect(form.get("summary")).toBeNull();
  });
});

describe("uploadArtifactFile — client-side rejects (no network)", () => {
  let runtime: CommuneRuntime;
  let uploadFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    uploadFn = vi.fn();
    runtime = createMockRuntime(vi.fn());
    runtime.http.upload = uploadFn;
  });

  it("rejects an unsupported MIME before calling upload", async () => {
    await expect(
      uploadArtifactFile(runtime, {
        serverId: "11111111-1111-1111-1111-111111111111",
        file: {
          mimeType: "application/x-msdownload",
          base64EncodedContent: b64encode("MZ"),
          filename: "evil.exe",
        },
      }),
    ).rejects.toBeInstanceOf(ArtifactUnsupportedTypeError);
    expect(uploadFn).not.toHaveBeenCalled();
  });

  it("rejects decoded payloads over 5 MB before calling upload", async () => {
    // 5 MB + 1 byte of 'x' → decoded length > MAX_CONTENT_SIZE
    const payload = "x".repeat(5 * 1024 * 1024 + 1);
    await expect(
      uploadArtifactFile(runtime, {
        serverId: "11111111-1111-1111-1111-111111111111",
        file: {
          mimeType: "text/plain",
          base64EncodedContent: b64encode(payload),
          filename: "huge.txt",
        },
      }),
    ).rejects.toBeInstanceOf(ArtifactTooLargeError);
    expect(uploadFn).not.toHaveBeenCalled();
  });

  it("rejects missing required file fields before calling upload", async () => {
    await expect(
      uploadArtifactFile(runtime, {
        serverId: "11111111-1111-1111-1111-111111111111",
        file: {
          mimeType: "",
          base64EncodedContent: "IyBIaQ==",
          filename: "README.md",
        },
      }),
    ).rejects.toThrow(/mimeType.*base64EncodedContent.*filename/);
    expect(uploadFn).not.toHaveBeenCalled();
  });

  it("rejects title > 255 characters before calling upload", async () => {
    await expect(
      uploadArtifactFile(runtime, {
        serverId: "11111111-1111-1111-1111-111111111111",
        title: "x".repeat(256),
        file: {
          mimeType: "text/markdown",
          base64EncodedContent: b64encode("# Hi"),
          filename: "README.md",
        },
      }),
    ).rejects.toThrow(/title must be 1-255/);
    expect(uploadFn).not.toHaveBeenCalled();
  });
});

describe("uploadArtifactFile — server error mapping", () => {
  let runtime: CommuneRuntime;
  let uploadFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    uploadFn = vi.fn();
    runtime = createMockRuntime(vi.fn());
    runtime.http.upload = uploadFn;
  });

  async function callOnce(): Promise<void> {
    await uploadArtifactFile(runtime, {
      serverId: "11111111-1111-1111-1111-111111111111",
      file: {
        mimeType: "text/markdown",
        base64EncodedContent: b64encode("# Hi"),
        filename: "README.md",
      },
    });
  }

  it("maps 400 UNSUPPORTED_TYPE to ArtifactUnsupportedTypeError", async () => {
    uploadFn.mockResolvedValueOnce(
      errorResponse(400, { code: "UNSUPPORTED_TYPE", message: "bad mime" }),
    );
    await expect(callOnce()).rejects.toBeInstanceOf(
      ArtifactUnsupportedTypeError,
    );
  });

  it("maps 413 TOO_LARGE to ArtifactTooLargeError", async () => {
    uploadFn.mockResolvedValueOnce(
      errorResponse(413, { code: "TOO_LARGE", message: "over 5 MB" }),
    );
    await expect(callOnce()).rejects.toBeInstanceOf(ArtifactTooLargeError);
  });

  it("maps 429 RATE_LIMITED to ArtifactRateLimitedError", async () => {
    uploadFn.mockResolvedValueOnce(
      errorResponse(429, { code: "RATE_LIMITED", message: "slow down" }),
    );
    await expect(callOnce()).rejects.toBeInstanceOf(ArtifactRateLimitedError);
  });

  it("maps 403 to ArtifactForbiddenError", async () => {
    uploadFn.mockResolvedValueOnce(
      errorResponse(403, {
        code: "PERMISSION_DENIED",
        message: "no UPLOAD_ARTIFACTS",
      }),
    );
    await expect(callOnce()).rejects.toBeInstanceOf(ArtifactForbiddenError);
  });

  it("wraps 5xx in HttpStatusError (not ArtifactApiError)", async () => {
    uploadFn.mockResolvedValueOnce(
      errorResponse(503, { message: "gateway down" }),
    );
    await expect(callOnce()).rejects.not.toBeInstanceOf(ArtifactApiError);
  });
});

// ─── F065: category-scoped artifacts ─────────────────────────────────
//
// The gateway's DB enforces (categoryId IS NULL OR channelId IS NULL) and
// its Zod route validator rejects both-set with 400. These tests confirm
// the plugin mirrors the rule client-side (defense in depth) so we never
// burn a round trip on an impossible scope combo, and that categoryId is
// forwarded on every scope-aware helper.

function listOkResponse(
  artifacts: Array<Partial<Artifact>>,
  hasMore = false,
): Response {
  return {
    ok: true,
    status: 200,
    json: () =>
      Promise.resolve({
        ok: true,
        value: {
          artifacts: artifacts.map((a, i) => ({
            id: `art-${i}`,
            type: "markdown",
            title: "T",
            authorId: "user-1",
            channelId: null,
            categoryId: null,
            createdAt: "2026-04-18T00:00:00.000Z",
            ...a,
          })),
          hasMore,
        },
      }),
    text: () => Promise.resolve(""),
  } as unknown as Response;
}

function createOkResponse(artifact: Partial<Artifact>): Response {
  return {
    ok: true,
    status: 201,
    json: () =>
      Promise.resolve({
        id: "art-create-1",
        type: "markdown",
        title: "New",
        content: "# Hi",
        channelId: null,
        categoryId: null,
        createdAt: "2026-04-18T00:00:00.000Z",
        updatedAt: "2026-04-18T00:00:00.000Z",
        ...artifact,
      }),
    text: () => Promise.resolve(""),
  } as unknown as Response;
}

describe("createArtifact — F065 scope", () => {
  let runtime: CommuneRuntime;
  let fetchFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fetchFn = vi
      .fn()
      .mockResolvedValue(createOkResponse({ categoryId: "cat-1" }));
    runtime = createMockRuntime(fetchFn);
  });

  it("POSTs categoryId in the body and omits channelId", async () => {
    await createArtifact(runtime, {
      serverId: "srv-1",
      categoryId: "cat-1",
      type: "markdown",
      title: "Playbook",
      content: "# Plays",
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const body = parseRequestBody(fetchFn.mock.calls, 0);
    expect(body.categoryId).toBe("cat-1");
    expect(body.channelId).toBeUndefined();
    expect(body.serverId).toBe("srv-1");
  });

  it("POSTs channelId unchanged when categoryId is absent (back-compat)", async () => {
    await createArtifact(runtime, {
      serverId: "srv-1",
      channelId: "ch-1",
      type: "markdown",
      title: "Playbook",
      content: "# Plays",
    });

    const body = parseRequestBody(fetchFn.mock.calls, 0);
    expect(body.channelId).toBe("ch-1");
    expect(body.categoryId).toBeUndefined();
  });

  it("rejects when both channelId and categoryId are set, before any fetch", async () => {
    await expect(
      createArtifact(runtime, {
        serverId: "srv-1",
        channelId: "ch-1",
        categoryId: "cat-1",
        type: "markdown",
        title: "Playbook",
        content: "# Plays",
      }),
    ).rejects.toThrow(/exclusive/i);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("listArtifacts — F065 scope", () => {
  let runtime: CommuneRuntime;
  let fetchFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fetchFn = vi
      .fn()
      .mockResolvedValue(listOkResponse([{ categoryId: "cat-1" }]));
    runtime = createMockRuntime(fetchFn);
  });

  it("forwards categoryId as a query parameter", async () => {
    await listArtifacts(runtime, {
      serverId: "srv-1",
      categoryId: "cat-1",
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const path = fetchFn.mock.calls[0]![1] as string;
    expect(path).toMatch(/^artifacts\?/);
    expect(path).toContain("serverId=srv-1");
    expect(path).toContain("categoryId=cat-1");
    expect(path).not.toContain("channelId=");
  });

  it("returns categoryId on every ArtifactSummary row", async () => {
    const result = await listArtifacts(runtime, {
      serverId: "srv-1",
      categoryId: "cat-1",
    });
    expect(result.artifacts).toHaveLength(1);
    expect(result.artifacts[0]!.categoryId).toBe("cat-1");
  });
});

describe("uploadArtifactFile — F065 category scope", () => {
  let runtime: CommuneRuntime;
  let uploadFn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    uploadFn = vi
      .fn()
      .mockResolvedValue(uploadOkResponse({ categoryId: "cat-1" }));
    runtime = createMockRuntime(vi.fn());
    runtime.http.upload = uploadFn;
  });

  it("appends categoryId to the FormData body", async () => {
    await uploadArtifactFile(runtime, {
      serverId: "11111111-1111-1111-1111-111111111111",
      categoryId: "cat-1",
      file: {
        mimeType: "text/markdown",
        base64EncodedContent: b64encode("# Hi"),
        filename: "README.md",
      },
    });

    expect(uploadFn).toHaveBeenCalledTimes(1);
    const { form } = parseFormDataCall(uploadFn.mock.calls, 0);
    expect(form.get("categoryId")).toBe("cat-1");
    expect(form.get("channelId")).toBeNull();
  });

  it("rejects when both channelId and categoryId are set, before calling upload", async () => {
    await expect(
      uploadArtifactFile(runtime, {
        serverId: "11111111-1111-1111-1111-111111111111",
        channelId: "22222222-2222-2222-2222-222222222222",
        categoryId: "cat-1",
        file: {
          mimeType: "text/markdown",
          base64EncodedContent: b64encode("# Hi"),
          filename: "README.md",
        },
      }),
    ).rejects.toThrow(/exclusive/i);
    expect(uploadFn).not.toHaveBeenCalled();
  });
});
