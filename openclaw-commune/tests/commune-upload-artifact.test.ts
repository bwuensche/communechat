/**
 * Tests for the commune_upload_artifact tool's routing between the two
 * input modes (F064):
 *   - `content` + `contentType` → delegates to createArtifact()
 *   - `file` → delegates to uploadArtifactFile()
 *   - neither / both → validation error, no helpers invoked
 *
 * The `createArtifact` / `uploadArtifactFile` helpers are mocked — their
 * own logic is covered in tests/artifacts.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { communeUploadArtifact } from "../src/tools/commune-artifacts.js";
import type { PluginAPI } from "../src/types/plugin-sdk.js";
import {
  ArtifactUnsupportedTypeError,
  ArtifactTooLargeError,
  ArtifactForbiddenError,
  ArtifactRateLimitedError,
} from "../src/artifacts.js";

vi.mock("../src/artifacts.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/artifacts.js")>();
  return {
    ...original,
    createArtifact: vi.fn(),
    uploadArtifactFile: vi.fn(),
  };
});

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

import { createArtifact, uploadArtifactFile } from "../src/artifacts.js";

function createApi(): PluginAPI {
  return {
    id: "commune",
    config: {
      plugins: {
        entries: {
          commune: {
            config: {
              baseUrl: "https://commune.example.com",
              enableArtifacts: true,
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

function getToolText(result: {
  content: Array<{ type: string; text?: string }>;
}): string {
  return result.content[0]?.text ?? "";
}

const target = {
  channelId: "22222222-2222-2222-2222-222222222222",
  serverId: "11111111-1111-1111-1111-111111111111",
};

describe("commune_upload_artifact — schema + metadata", () => {
  it("declares the expected tool name and description mentioning both modes", () => {
    const tool = communeUploadArtifact(createApi());
    expect(tool.name).toBe("commune_upload_artifact");
    expect(tool.description).toMatch(/content/i);
    expect(tool.description).toMatch(/file/i);
  });
});

describe("commune_upload_artifact — routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("routes inline content to createArtifact", async () => {
    (createArtifact as any).mockResolvedValueOnce({
      id: "art-1",
      type: "markdown",
      title: "T",
    });
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      title: "T",
      content: "# Hi",
      contentType: "markdown",
    });
    expect(createArtifact).toHaveBeenCalledTimes(1);
    expect(uploadArtifactFile).not.toHaveBeenCalled();

    const parsed = parseToolResult(result);
    expect(parsed.id).toBe("art-1");
    expect(parsed.type).toBe("markdown");
  });

  it("routes file input to uploadArtifactFile", async () => {
    (uploadArtifactFile as any).mockResolvedValueOnce({
      id: "art-upload-1",
      type: "image",
      title: "pixel",
    });
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      file: {
        mimeType: "image/png",
        base64EncodedContent: "iVBOR",
        filename: "pixel.png",
      },
    });
    expect(uploadArtifactFile).toHaveBeenCalledTimes(1);
    expect(createArtifact).not.toHaveBeenCalled();

    const parsed = parseToolResult(result);
    expect(parsed.id).toBe("art-upload-1");
    expect(parsed.type).toBe("image");
  });

  it("rejects when neither content nor file is provided", async () => {
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", { target });
    expect(createArtifact).not.toHaveBeenCalled();
    expect(uploadArtifactFile).not.toHaveBeenCalled();
    expect(getToolText(result)).toMatch(/either/i);
  });

  it("rejects when BOTH content and file are provided", async () => {
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      title: "T",
      content: "# Hi",
      contentType: "markdown",
      file: {
        mimeType: "text/markdown",
        base64EncodedContent: "IyBIaQ==",
        filename: "README.md",
      },
    });
    expect(createArtifact).not.toHaveBeenCalled();
    expect(uploadArtifactFile).not.toHaveBeenCalled();
    expect(getToolText(result)).toMatch(/not both/i);
  });

  it("rejects when target is missing serverId", async () => {
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target: { channelId: target.channelId },
      content: "# Hi",
      contentType: "markdown",
      title: "T",
    });
    expect(createArtifact).not.toHaveBeenCalled();
    expect(getToolText(result)).toMatch(/serverId/);
  });

  it("accepts server-wide scope (only serverId, no channel or category)", async () => {
    // F065: operators can now create server-wide artifacts via the tool.
    // Previously this was blocked by the tool requiring channelId.
    (createArtifact as any).mockResolvedValueOnce({
      id: "art-srv",
      type: "markdown",
      title: "T",
    });
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target: { serverId: target.serverId },
      title: "T",
      content: "# Hi",
      contentType: "markdown",
    });
    expect(createArtifact).toHaveBeenCalledTimes(1);
    const callArgs = (createArtifact as any).mock.calls[0][1];
    expect(callArgs.serverId).toBe(target.serverId);
    expect(callArgs.channelId).toBeUndefined();
    expect(callArgs.categoryId).toBeUndefined();
    expect(parseToolResult(result).id).toBe("art-srv");
  });

  it("surfaces helper-thrown validation errors to the agent", async () => {
    // The helper owns file-shape validation (see artifacts.test.ts for the
    // helper-layer test). The tool is responsible for passing the error
    // through to the agent unchanged — verify that contract.
    (uploadArtifactFile as any).mockRejectedValueOnce(
      new Error(
        "file must include mimeType, base64EncodedContent, and filename",
      ),
    );
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      file: { mimeType: "image/png" },
    });
    expect(getToolText(result)).toMatch(
      /mimeType.*base64EncodedContent.*filename/,
    );
  });
});

describe("commune_upload_artifact — error mapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("formats ArtifactUnsupportedTypeError as a clear message with supported list", async () => {
    (uploadArtifactFile as any).mockRejectedValueOnce(
      new ArtifactUnsupportedTypeError("gateway rejected"),
    );
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      file: {
        mimeType: "application/x-msdownload",
        base64EncodedContent: "AAAA",
        filename: "evil.exe",
      },
    });
    const text = getToolText(result);
    expect(text).toMatch(/Unsupported/i);
    expect(text).toMatch(/image\/png/);
  });

  it("formats ArtifactTooLargeError succinctly", async () => {
    (uploadArtifactFile as any).mockRejectedValueOnce(
      new ArtifactTooLargeError("too big"),
    );
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      file: {
        mimeType: "image/png",
        base64EncodedContent: "iVBOR",
        filename: "pixel.png",
      },
    });
    expect(getToolText(result)).toMatch(/5 MB/);
  });

  it("formats ArtifactForbiddenError as a permission message", async () => {
    (createArtifact as any).mockRejectedValueOnce(
      new ArtifactForbiddenError("denied", 403),
    );
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      title: "T",
      content: "# Hi",
      contentType: "markdown",
    });
    expect(getToolText(result)).toMatch(/permission/i);
  });

  it("formats ArtifactRateLimitedError with a try-again hint", async () => {
    (uploadArtifactFile as any).mockRejectedValueOnce(
      new ArtifactRateLimitedError("slow down"),
    );
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target,
      file: {
        mimeType: "image/png",
        base64EncodedContent: "iVBOR",
        filename: "pixel.png",
      },
    });
    expect(getToolText(result)).toMatch(/rate limited/i);
  });
});

describe("commune_upload_artifact — F065 category scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards categoryId to createArtifact for inline content", async () => {
    (createArtifact as any).mockResolvedValueOnce({
      id: "art-cat-1",
      type: "markdown",
      title: "Playbook",
    });
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target: { serverId: target.serverId, categoryId: "cat-1" },
      title: "Playbook",
      content: "# Plays",
      contentType: "markdown",
    });
    expect(createArtifact).toHaveBeenCalledTimes(1);
    const callArgs = (createArtifact as any).mock.calls[0][1];
    expect(callArgs.categoryId).toBe("cat-1");
    expect(callArgs.channelId).toBeUndefined();
    expect(parseToolResult(result).id).toBe("art-cat-1");
  });

  it("forwards categoryId to uploadArtifactFile for file upload", async () => {
    (uploadArtifactFile as any).mockResolvedValueOnce({
      id: "art-cat-file",
      type: "image",
      title: "pixel",
    });
    const tool = communeUploadArtifact(createApi());
    await tool.execute("id-1", {
      target: { serverId: target.serverId, categoryId: "cat-1" },
      file: {
        mimeType: "image/png",
        base64EncodedContent: "iVBOR",
        filename: "pixel.png",
      },
    });
    expect(uploadArtifactFile).toHaveBeenCalledTimes(1);
    const callArgs = (uploadArtifactFile as any).mock.calls[0][1];
    expect(callArgs.categoryId).toBe("cat-1");
    expect(callArgs.channelId).toBeUndefined();
  });

  it("rejects when both channelId and categoryId are set in target", async () => {
    const tool = communeUploadArtifact(createApi());
    const result = await tool.execute("id-1", {
      target: {
        serverId: target.serverId,
        channelId: target.channelId,
        categoryId: "cat-1",
      },
      title: "T",
      content: "# Hi",
      contentType: "markdown",
    });
    expect(createArtifact).not.toHaveBeenCalled();
    expect(uploadArtifactFile).not.toHaveBeenCalled();
    expect(getToolText(result)).toMatch(/at most one.*channelId.*categoryId/i);
  });
});
