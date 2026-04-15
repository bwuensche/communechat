/**
 * Tests for the commune_update_artifact F063 agent tool.
 *
 * Covers:
 *   - Tool metadata (name, description, parameters schema)
 *   - Schema validation (missing artifactId, missing changes, empty changes)
 *   - Pre-request 5MB content cap — no network call
 *   - Success envelope returns JSON with versionNumber + updatedAt
 *   - Error branches for each typed error class map to structured JSON
 *     (VERSION_CONFLICT, LOCK_HELD, LOCK_EXPIRING, RATE_LIMITED, generic)
 *   - Config-flag gating: registerCommuneTools registers the tool only when
 *     `enableArtifactEditing` is true AND emits a warn log
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { communeUpdateArtifact } from "../src/tools/commune-update-artifact.js";
import { registerCommuneTools } from "../src/tools/index.js";
import type { PluginAPI } from "../src/types/plugin-sdk.js";
import {
  ArtifactVersionConflictError,
  ArtifactLockHeldError,
  ArtifactLockExpiringError,
  ArtifactRateLimitedError,
  ArtifactApiError,
} from "../src/artifacts.js";

// Mock the artifacts module so we can inject success/error behavior without
// touching the HTTP layer.
vi.mock("../src/artifacts.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/artifacts.js")>();
  return {
    ...original,
    updateArtifact: vi.fn(),
  };
});

// Mock the runtime so getCommuneRuntime() returns a stub.
vi.mock("../src/runtime.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/runtime.js")>();
  return {
    ...original,
    getCommuneRuntime: vi.fn().mockReturnValue({
      api: { logger: { warn: vi.fn(), info: vi.fn() } },
    }),
    buildUrl: vi.fn(
      (baseUrl: string, path: string) => `${baseUrl}/api/v1/${path}`,
    ),
  };
});

import { updateArtifact } from "../src/artifacts.js";

function createApi(): PluginAPI {
  return {
    id: "commune",
    config: {
      plugins: {
        entries: {
          commune: {
            config: {
              baseUrl: "https://commune.example.com",
              enableArtifactEditing: true,
            },
          },
        },
      },
    },
    pluginConfig: {},
    runtime: { channel: {} } as any,
    registrationMode: "full",
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
    registerChannel: vi.fn(),
    registerTool: vi.fn(),
    registerService: vi.fn(),
    registerHook: vi.fn(),
  };
}

function parseToolResult(result: {
  content: Array<{ type: string; text?: string }>;
}): Record<string, unknown> {
  const text = result.content[0]?.text;
  if (typeof text !== "string") {
    throw new Error("tool result missing text content");
  }
  return JSON.parse(text);
}

describe("commune_update_artifact — schema + metadata", () => {
  it("declares the expected tool name and parameters", () => {
    const tool = communeUpdateArtifact(createApi());
    expect(tool.name).toBe("commune_update_artifact");
    expect(tool.description).toMatch(/commune artifact/i);
    expect(tool.description).toMatch(/EDIT_ARTIFACTS/);
    expect(tool.parameters).toBeTruthy();
  });
});

describe("commune_update_artifact — validation", () => {
  beforeEach(() => {
    vi.mocked(updateArtifact).mockReset();
  });

  it("rejects missing artifactId without touching the helper", async () => {
    const tool = communeUpdateArtifact(createApi());
    const result = await tool.execute("call-1", {
      changes: { content: "new" },
    });
    const parsed = parseToolResult(result);
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("VALIDATION_ERROR");
    expect(updateArtifact).not.toHaveBeenCalled();
  });

  it("rejects missing changes object", async () => {
    const tool = communeUpdateArtifact(createApi());
    const result = await tool.execute("call-1", { artifactId: "art-1" });
    const parsed = parseToolResult(result);
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("VALIDATION_ERROR");
    expect(updateArtifact).not.toHaveBeenCalled();
  });

  it("rejects empty changes object", async () => {
    const tool = communeUpdateArtifact(createApi());
    const result = await tool.execute("call-1", {
      artifactId: "art-1",
      changes: {},
    });
    const parsed = parseToolResult(result);
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("VALIDATION_ERROR");
    expect(parsed.message).toMatch(/at least one/i);
    expect(updateArtifact).not.toHaveBeenCalled();
  });

  it("rejects content larger than 5 MB before calling the helper", async () => {
    const tool = communeUpdateArtifact(createApi());
    const huge = "x".repeat(5 * 1024 * 1024 + 1);
    const result = await tool.execute("call-1", {
      artifactId: "art-1",
      changes: { content: huge },
    });
    const parsed = parseToolResult(result);
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("CONTENT_TOO_LARGE");
    expect(updateArtifact).not.toHaveBeenCalled();
  });
});

describe("commune_update_artifact — success", () => {
  beforeEach(() => {
    vi.mocked(updateArtifact).mockReset();
  });

  it("returns a structured success envelope with versionNumber + url + hint", async () => {
    vi.mocked(updateArtifact).mockResolvedValue({
      id: "art-1",
      type: "markdown",
      title: "Roadmap",
      content: "# v2",
      createdAt: "2026-04-15T00:00:00.000Z",
      updatedAt: "2026-04-15T12:00:00.000Z",
      versionCount: 2,
    });

    const tool = communeUpdateArtifact(createApi());
    const result = await tool.execute("call-1", {
      artifactId: "art-1",
      changes: { content: "# v2" },
      baseVersion: "2026-04-15T11:00:00.000Z",
    });
    const parsed = parseToolResult(result);

    expect(parsed.ok).toBe(true);
    expect(parsed.id).toBe("art-1");
    expect(parsed.versionNumber).toBe(2);
    expect(parsed.updatedAt).toBe("2026-04-15T12:00:00.000Z");
    expect(parsed.url).toBe(
      "https://commune.example.com/api/v1/artifacts/art-1/render",
    );
    expect(typeof parsed.hint).toBe("string");

    expect(updateArtifact).toHaveBeenCalledWith(
      expect.anything(),
      "art-1",
      { content: "# v2" },
      expect.objectContaining({
        baseVersion: "2026-04-15T11:00:00.000Z",
      }),
    );
  });
});

describe("commune_update_artifact — typed error branching", () => {
  beforeEach(() => {
    vi.mocked(updateArtifact).mockReset();
  });

  async function runWithError(err: Error) {
    vi.mocked(updateArtifact).mockRejectedValue(err);
    const tool = communeUpdateArtifact(createApi());
    return parseToolResult(
      await tool.execute("call-1", {
        artifactId: "art-1",
        changes: { content: "# v2" },
      }),
    );
  }

  it("maps VERSION_CONFLICT into structured JSON with currentUpdatedAt", async () => {
    const parsed = await runWithError(
      new ArtifactVersionConflictError("stale", {
        currentUpdatedAt: "2026-04-15T12:30:00.000Z",
      }),
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("VERSION_CONFLICT");
    expect(parsed.currentUpdatedAt).toBe("2026-04-15T12:30:00.000Z");
    expect(parsed.hint).toMatch(/baseVersion/);
  });

  it("maps LOCK_HELD with holder metadata", async () => {
    const parsed = await runWithError(
      new ArtifactLockHeldError("held", {
        holder: { editorId: "user-2", expiresAt: "2026-04-15T12:05:00.000Z" },
      }),
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("LOCK_HELD");
    expect((parsed.holder as Record<string, string>).editorId).toBe("user-2");
  });

  it("maps LOCK_EXPIRING with advisory hint", async () => {
    const parsed = await runWithError(
      new ArtifactLockExpiringError("expiring soon"),
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("LOCK_EXPIRING");
    expect(typeof parsed.hint).toBe("string");
  });

  it("maps RATE_LIMITED with retryAfterMs", async () => {
    const parsed = await runWithError(
      new ArtifactRateLimitedError("too fast", { retryAfterMs: 1500 }),
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("RATE_LIMITED");
    expect(parsed.retryAfterMs).toBe(1500);
  });

  it("maps generic ArtifactApiError by code + status", async () => {
    const parsed = await runWithError(
      new ArtifactApiError("WEIRD", 418, "something weird"),
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("WEIRD");
    expect(parsed.status).toBe(418);
  });

  it("maps unknown errors into a generic UNKNOWN envelope", async () => {
    const parsed = await runWithError(new Error("boom"));
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("UNKNOWN");
    expect(parsed.message).toBe("boom");
  });
});

describe("registerCommuneTools — F063 flag gating", () => {
  it("does NOT register commune_update_artifact when enableArtifactEditing is false", () => {
    const api = createApi();
    (
      (api.config as any).plugins.entries.commune.config as any
    ).enableArtifactEditing = false;

    registerCommuneTools(api);

    const toolNames = (api.registerTool as any).mock.calls.map(
      (call: unknown[]) => (call[0] as { name: string }).name,
    );
    expect(toolNames).not.toContain("commune_update_artifact");
    expect(api.logger.warn).not.toHaveBeenCalled();
  });

  it("registers commune_update_artifact and emits a warn log when enabled", () => {
    const api = createApi();
    // enableArtifactEditing is true in createApi() default

    registerCommuneTools(api);

    const toolNames = (api.registerTool as any).mock.calls.map(
      (call: unknown[]) => (call[0] as { name: string }).name,
    );
    expect(toolNames).toContain("commune_update_artifact");
    expect(api.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("EDIT_ARTIFACTS"),
    );
  });
});
