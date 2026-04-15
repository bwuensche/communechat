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
  updateArtifact,
  ArtifactApiError,
  ArtifactLockHeldError,
  ArtifactLockExpiringError,
  ArtifactVersionConflictError,
  ArtifactUnsupportedTypeError,
  ArtifactContentTooLargeError,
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
