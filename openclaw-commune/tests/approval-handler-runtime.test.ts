import { describe, it, expect, vi } from "vitest";
import { communeApprovalNativeRuntime } from "../src/approval-handler.runtime.js";

// Mock runtime dependencies
vi.mock("../src/runtime.js", () => ({
  getCommuneRuntime: () => ({
    api: {
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      config: {},
    },
    ws: new Map(),
  }),
}));

vi.mock("../src/config.js", () => ({
  getChannelConfig: (cfg: Record<string, unknown>) => {
    const commune = (cfg as any)?.channels?.commune ?? {};
    return {
      accounts: commune.accounts ?? {},
      servers: commune.servers ?? {},
      dm: commune.dm ?? { policy: "disabled" },
      serverPolicy: commune.serverPolicy ?? "allowlist",
    };
  },
  getAccountConfig: () => ({
    token: "test-token",
    baseUrl: "http://localhost",
    enabled: true,
  }),
}));

vi.mock("../src/outbound.js", () => ({
  sendText: vi.fn(async () => ({
    messageId: "msg-1",
    channelId: "ch-1",
    timestamp: new Date().toISOString(),
  })),
}));

vi.mock("../src/actions.js", () => ({
  editMessage: vi.fn(async () => {}),
  deleteMessage: vi.fn(async () => {}),
}));

function makeConfig(overrides: Record<string, unknown> = {}) {
  return {
    channels: {
      commune: {
        accounts: {
          default: { token: "t", baseUrl: "http://localhost", enabled: true },
        },
        serverPolicy: "allowlist",
        servers: {},
        dm: { policy: "allowlist", allowFrom: [] },
        ...overrides,
      },
    },
  };
}

const mockExecRequest = {
  id: "apr-1",
  request: {
    command: "ls -la",
    commandPreview: "ls -la",
    turnSourceChannel: "commune",
    turnSourceTo: "channel:ch-1",
  },
  createdAtMs: Date.now(),
  expiresAtMs: Date.now() + 300_000,
} as any;

const mockPluginRequest = {
  id: "apr-2",
  request: {
    title: "File Access",
    description: "Read /etc/passwd",
    severity: "warning",
    pluginId: "test-plugin",
    turnSourceChannel: "commune",
    turnSourceTo: "channel:ch-1",
  },
  createdAtMs: Date.now(),
  expiresAtMs: Date.now() + 300_000,
} as any;

describe("communeApprovalNativeRuntime", () => {
  describe("eventKinds", () => {
    it("handles both exec and plugin events", () => {
      expect(communeApprovalNativeRuntime.eventKinds).toEqual([
        "exec",
        "plugin",
      ]);
    });
  });

  describe("availability", () => {
    it("reports configured when account has token and is enabled", () => {
      const result = communeApprovalNativeRuntime.availability.isConfigured({
        cfg: makeConfig(),
      });
      expect(result).toBe(true);
    });

    it("reports not configured when no accounts", () => {
      const result = communeApprovalNativeRuntime.availability.isConfigured({
        cfg: makeConfig({ accounts: {} }),
      });
      expect(result).toBe(false);
    });

    it("should handle requests from commune channel", () => {
      const result = communeApprovalNativeRuntime.availability.shouldHandle({
        cfg: makeConfig(),
        request: mockExecRequest,
      });
      expect(result).toBe(true);
    });

    it("should not handle requests from other channels", () => {
      const otherChannelRequest = {
        ...mockExecRequest,
        request: { ...mockExecRequest.request, turnSourceChannel: "discord" },
      };
      const result = communeApprovalNativeRuntime.availability.shouldHandle({
        cfg: makeConfig(),
        request: otherChannelRequest,
      });
      expect(result).toBe(false);
    });
  });

  describe("presentation", () => {
    const baseContext = { cfg: makeConfig() };

    it("builds pending exec approval payload", () => {
      const payload =
        communeApprovalNativeRuntime.presentation.buildPendingPayload({
          ...baseContext,
          request: mockExecRequest,
          approvalKind: "exec",
          nowMs: Date.now(),
          view: {
            action: {
              label: "ls -la",
              commandPreview: "ls -la",
              cwd: "/home/user",
            },
            metadata: {
              agentId: "main",
              sessionKey: "session-1",
              expiresInMs: 300_000,
            },
          },
        });

      expect(payload).toBeDefined();
      expect(payload.text).toContain("Command Approval Required");
      expect(payload.text).toContain("ls -la");
      expect(payload.components).toBeDefined();
      expect(payload.components!.blocks.length).toBeGreaterThan(0);
    });

    it("builds pending plugin approval payload", () => {
      const payload =
        communeApprovalNativeRuntime.presentation.buildPendingPayload({
          ...baseContext,
          request: mockPluginRequest,
          approvalKind: "plugin",
          nowMs: Date.now(),
          view: {
            action: {
              label: "File Access",
              pluginTitle: "File Access",
              pluginDescription: "Read /etc/passwd",
            },
            metadata: { agentId: "main" },
          },
        });

      expect(payload.text).toContain("Plugin Approval");
      expect(payload.text).toContain("File Access");
    });

    it("builds resolved result with allow-once decision", () => {
      const result =
        communeApprovalNativeRuntime.presentation.buildResolvedResult({
          ...baseContext,
          request: mockExecRequest,
          resolved: {
            id: "apr-1",
            decision: "allow-once",
            resolvedBy: "user-a",
            ts: Date.now(),
          },
          view: {
            action: { label: "ls -la", commandPreview: "ls -la" },
            metadata: {},
            decision: "allow-once",
            resolvedBy: "user-a",
          },
          entry: { messageId: "msg-1", target: { to: "channel:ch-1" } },
        });

      expect(result).toEqual(expect.objectContaining({ kind: "update" }));
      if (result.kind === "update") {
        expect(result.payload.text).toContain("Allowed (once)");
        expect(result.payload.text).toContain("user-a");
      }
    });

    it("builds resolved result with deny decision", () => {
      const result =
        communeApprovalNativeRuntime.presentation.buildResolvedResult({
          ...baseContext,
          request: mockExecRequest,
          resolved: {
            id: "apr-1",
            decision: "deny",
            resolvedBy: "user-b",
            ts: Date.now(),
          },
          view: {
            action: { label: "rm -rf /", commandPreview: "rm -rf /" },
            metadata: {},
            decision: "deny",
            resolvedBy: "user-b",
          },
          entry: { messageId: "msg-1", target: { to: "channel:ch-1" } },
        });

      expect(result.kind).toBe("update");
      if (result.kind === "update") {
        expect(result.payload.text).toContain("Denied");
      }
    });

    it("builds expired result", () => {
      const result =
        communeApprovalNativeRuntime.presentation.buildExpiredResult({
          ...baseContext,
          request: mockExecRequest,
          view: {
            action: { label: "ls -la", commandPreview: "ls -la" },
            metadata: {},
          },
          entry: { messageId: "msg-1", target: { to: "channel:ch-1" } },
        });

      expect(result.kind).toBe("update");
      if (result.kind === "update") {
        expect(result.payload.text).toContain("Expired");
      }
    });
  });

  describe("transport", () => {
    const baseContext = { cfg: makeConfig() };

    it("prepares target from planned target", () => {
      const result = communeApprovalNativeRuntime.transport.prepareTarget({
        ...baseContext,
        plannedTarget: {
          surface: "origin",
          to: "channel:ch-1",
          threadId: null,
        },
        request: mockExecRequest,
        approvalKind: "exec",
        view: {
          action: { label: "ls" },
          metadata: {},
        },
        pendingPayload: { text: "test", components: undefined },
      });

      expect(result).not.toBeNull();
      expect(result!.prepared.to).toBe("channel:ch-1");
      expect(result!.planned.surface).toBe("origin");
    });

    it("delivers pending message via outbound", async () => {
      const entry = await communeApprovalNativeRuntime.transport.deliverPending(
        {
          ...baseContext,
          plannedTarget: {
            surface: "origin",
            to: "channel:ch-1",
          },
          preparedTarget: { to: "channel:ch-1" },
          request: mockExecRequest,
          approvalKind: "exec",
          view: {
            action: { label: "ls" },
            metadata: {},
          },
          pendingPayload: { text: "Approval required: ls" },
        },
      );

      expect(entry).not.toBeNull();
      expect(entry!.messageId).toBe("msg-1");
      expect(entry!.target.to).toBe("channel:ch-1");
    });
  });
});
