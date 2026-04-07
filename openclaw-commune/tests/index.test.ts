import { describe, it, expect, vi, beforeEach } from "vitest";

import plugin from "../src/index.js";

// Mock runtime module since setRuntime is called during register
vi.mock("../src/runtime.js", () => ({
  setRuntime: vi.fn(),
}));

// Mock the ACP module
vi.mock("../src/acp.js", () => ({
  parseCommuneAcpBindings: vi.fn().mockReturnValue([]),
}));

// Mock the tools registration
vi.mock("../src/tools/index.js", () => ({
  registerCommuneTools: vi.fn(),
}));

function createMockApi(overrides: Record<string, unknown> = {}) {
  return {
    id: "commune",
    config: {},
    pluginConfig: {},
    runtime: { channel: {} },
    registrationMode: "full" as const,
    registerChannel: vi.fn(),
    registerTool: vi.fn(),
    registerService: vi.fn(),
    registerHook: vi.fn(),
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
    ...overrides,
  };
}

// ─── plugin registration ────────────────────────────────────────────

describe("plugin registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers hook only in full mode", () => {
    const api = createMockApi({ registrationMode: "full" });
    plugin.register(api as any);
    expect(api.registerHook).toHaveBeenCalledWith(
      "before_agent_reply",
      expect.any(Function),
    );
  });

  it("does not register hook in setup-only mode", () => {
    const api = createMockApi({ registrationMode: "setup-only" });
    plugin.register(api as any);
    expect(api.registerHook).not.toHaveBeenCalled();
  });

  it("does not register tools in setup-only mode", async () => {
    const api = createMockApi({ registrationMode: "setup-only" });
    plugin.register(api as any);
    const { registerCommuneTools } = await import("../src/tools/index.js");
    expect(registerCommuneTools).not.toHaveBeenCalled();
  });

  it("registers tools in full mode", async () => {
    const api = createMockApi({ registrationMode: "full" });
    plugin.register(api as any);
    const { registerCommuneTools } = await import("../src/tools/index.js");
    expect(registerCommuneTools).toHaveBeenCalledWith(api);
  });

  it("always registers channel adapter regardless of mode", () => {
    const api = createMockApi({ registrationMode: "setup-only" });
    plugin.register(api as any);
    expect(api.registerChannel).toHaveBeenCalled();
  });

  it("registers service in full mode", () => {
    const api = createMockApi({ registrationMode: "full" });
    plugin.register(api as any);
    expect(api.registerService).toHaveBeenCalledWith(
      expect.objectContaining({ id: "commune-ws" }),
    );
  });

  it("does not register service in setup-only mode", () => {
    const api = createMockApi({ registrationMode: "setup-only" });
    plugin.register(api as any);
    expect(api.registerService).not.toHaveBeenCalled();
  });

  it("logs registration with mode", () => {
    const api = createMockApi({ registrationMode: "full" });
    plugin.register(api as any);
    expect(api.logger.info).toHaveBeenCalledWith(
      expect.stringContaining("mode: full"),
    );
  });
});

// ─── before_agent_reply hook ────────────────────────────────────────

describe("before_agent_reply hook", () => {
  let hookHandler: (event: unknown) => Promise<unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    const api = createMockApi();
    plugin.register(api as any);
    // Extract the hook handler that was registered
    hookHandler = api.registerHook.mock.calls[0][1];
  });

  it("returns undefined for non-string cleanedBody", async () => {
    expect(await hookHandler({ cleanedBody: 123 })).toBeUndefined();
    expect(await hookHandler({ cleanedBody: null })).toBeUndefined();
    expect(await hookHandler({ cleanedBody: undefined })).toBeUndefined();
    expect(await hookHandler({})).toBeUndefined();
  });

  it("returns undefined for empty string", async () => {
    expect(await hookHandler({ cleanedBody: "" })).toBeUndefined();
  });

  it("returns undefined for non-matching commands", async () => {
    expect(await hookHandler({ cleanedBody: "hello world" })).toBeUndefined();
    expect(
      await hookHandler({ cleanedBody: "/other command" }),
    ).toBeUndefined();
    expect(await hookHandler({ cleanedBody: "/commune" })).toBeUndefined();
    expect(
      await hookHandler({ cleanedBody: "/communeeffects" }),
    ).toBeUndefined();
  });

  it("handles /commune effects", async () => {
    const result = await hookHandler({ cleanedBody: "/commune effects" });
    expect(result).toEqual({
      handled: true,
      reply: { text: expect.stringContaining("fireworks") },
      reason: "commune-plugin-slash-command",
    });
  });

  it("handles /commune status", async () => {
    const result = await hookHandler({ cleanedBody: "/commune status" });
    expect(result).toEqual({
      handled: true,
      reply: { text: expect.stringContaining("active") },
      reason: "commune-plugin-slash-command",
    });
  });

  it("is case insensitive", async () => {
    const result = await hookHandler({ cleanedBody: "/COMMUNE EFFECTS" });
    expect(result).toEqual(expect.objectContaining({ handled: true }));
  });

  it("respects word boundary — /commune effectsmore does not match", async () => {
    expect(
      await hookHandler({ cleanedBody: "/commune effectsmore" }),
    ).toBeUndefined();
  });

  it("handles extra whitespace between command and subcommand", async () => {
    const result = await hookHandler({
      cleanedBody: "/commune   effects",
    });
    expect(result).toEqual(expect.objectContaining({ handled: true }));
  });
});
