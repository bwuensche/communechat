/**
 * Tests for the commune_list_artifacts tool's F065 category-scope
 * parameter and scope mutual-exclusion pre-check.
 *
 * The `listArtifacts` helper is mocked — its own behaviour is covered in
 * tests/artifacts.test.ts. These tests assert that the tool forwards
 * categoryId into the helper, projects it into the JSON result, and
 * rejects the impossible combo `channelId && categoryId` up front.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { communeListArtifacts } from "../src/tools/commune-list-artifacts.js";
import type { PluginAPI } from "../src/types/plugin-sdk.js";

vi.mock("../src/artifacts.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/artifacts.js")>();
  return {
    ...original,
    listArtifacts: vi.fn(),
  };
});

vi.mock("../src/runtime.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/runtime.js")>();
  return {
    ...original,
    getCommuneRuntime: vi.fn().mockReturnValue({
      api: { logger: { warn: vi.fn(), info: vi.fn() } },
    }),
  };
});

import { listArtifacts } from "../src/artifacts.js";

function createApi(): PluginAPI {
  return {
    id: "commune",
    config: {},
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

function getToolText(result: {
  content: Array<{ type: string; text?: string }>;
}): string {
  return result.content[0]?.text ?? "";
}

describe("commune_list_artifacts — schema", () => {
  it("declares the expected tool name and description", () => {
    const tool = communeListArtifacts(createApi());
    expect(tool.name).toBe("commune_list_artifacts");
    expect(tool.description).toMatch(/list/i);
  });
});

describe("commune_list_artifacts — F065 category scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards categoryId into listArtifacts", async () => {
    (listArtifacts as any).mockResolvedValueOnce({
      artifacts: [],
      hasMore: false,
    });
    const tool = communeListArtifacts(createApi());
    await tool.execute("id-1", {
      serverId: "srv-1",
      categoryId: "cat-1",
    });
    expect(listArtifacts).toHaveBeenCalledTimes(1);
    const callArgs = (listArtifacts as any).mock.calls[0][1];
    expect(callArgs.categoryId).toBe("cat-1");
    expect(callArgs.channelId).toBeUndefined();
  });

  it("projects categoryId into every result row", async () => {
    (listArtifacts as any).mockResolvedValueOnce({
      artifacts: [
        {
          id: "art-1",
          type: "markdown",
          title: "Playbook",
          summary: null,
          authorId: "u-1",
          channelId: null,
          categoryId: "cat-1",
          createdAt: "2026-04-18T00:00:00.000Z",
        },
      ],
      hasMore: false,
    });
    const tool = communeListArtifacts(createApi());
    const result = await tool.execute("id-1", {
      serverId: "srv-1",
      categoryId: "cat-1",
    });
    const parsed = parseToolResult(result) as {
      artifacts: Array<{ id: string; categoryId: string | null }>;
    };
    expect(parsed.artifacts).toHaveLength(1);
    expect(parsed.artifacts[0]!.categoryId).toBe("cat-1");
  });

  it("rejects when both channelId and categoryId are set, without calling the helper", async () => {
    const tool = communeListArtifacts(createApi());
    const result = await tool.execute("id-1", {
      serverId: "srv-1",
      channelId: "ch-1",
      categoryId: "cat-1",
    });
    expect(listArtifacts).not.toHaveBeenCalled();
    expect(getToolText(result)).toMatch(/at most one.*channelId.*categoryId/i);
  });

  it("rejects when serverId is missing", async () => {
    const tool = communeListArtifacts(createApi());
    const result = await tool.execute("id-1", {
      categoryId: "cat-1",
    });
    expect(listArtifacts).not.toHaveBeenCalled();
    expect(getToolText(result)).toMatch(/serverId/);
  });
});
