import { describe, it, expect } from "vitest";
import { communeApprovalNative } from "../src/approval-native.js";
import type {
  OpenClawConfig,
  ExecApprovalRequest,
} from "../src/types/plugin-sdk.js";

function makeConfig(overrides: Record<string, unknown> = {}): OpenClawConfig {
  return {
    channels: {
      commune: {
        accounts: {
          default: { token: "t", baseUrl: "http://localhost", enabled: true },
        },
        serverPolicy: "allowlist",
        servers: {
          "server-1": {
            requireMention: false,
            users: ["user-a", "user-b"],
            channels: {},
          },
        },
        dm: { policy: "allowlist", allowFrom: ["user-a"] },
        ...overrides,
      },
    },
  };
}

const mockRequest: ExecApprovalRequest = {
  id: "apr-1",
  request: {
    command: "ls",
    turnSourceTo: "channel:ch-1",
  },
  createdAtMs: Date.now(),
  expiresAtMs: Date.now() + 300_000,
};

describe("approval-native", () => {
  describe("describeDeliveryCapabilities", () => {
    it("should report both surfaces when DM is enabled", () => {
      const caps = communeApprovalNative.describeDeliveryCapabilities({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(caps.enabled).toBe(true);
      expect(caps.preferredSurface).toBe("both");
      expect(caps.supportsApproverDmSurface).toBe(true);
    });

    it("should report origin-only when DM is disabled", () => {
      const caps = communeApprovalNative.describeDeliveryCapabilities({
        cfg: makeConfig({ dm: { policy: "disabled" } }),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(caps.preferredSurface).toBe("origin");
      expect(caps.supportsApproverDmSurface).toBe(false);
    });
  });

  describe("resolveOriginTarget", () => {
    it("should return target from turnSourceTo", () => {
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("channel:ch-1");
    });

    it("should return thread target when turnSourceThreadId is present", () => {
      const threadRequest = {
        ...mockRequest,
        request: {
          ...mockRequest.request,
          turnSourceTo: "channel:ch-1",
          turnSourceThreadId: "thr-1",
        },
      };
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: threadRequest,
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("thread:thr-1");
      expect(target!.threadId).toBe("thr-1");
    });

    it("should return null when turnSourceTo is missing", () => {
      const noSourceRequest = {
        ...mockRequest,
        request: { command: "ls" },
      };
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: noSourceRequest,
      });
      expect(target).toBeNull();
    });
  });

  describe("resolveApproverDmTargets", () => {
    it("should return DM targets for configured server users", () => {
      const targets = communeApprovalNative.resolveApproverDmTargets!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(targets).toHaveLength(2);
      expect(targets[0].to).toBe("dm:user-a");
      expect(targets[1].to).toBe("dm:user-b");
    });

    it("should deduplicate users across multiple servers", () => {
      const cfg = {
        channels: {
          commune: {
            accounts: {},
            serverPolicy: "allowlist",
            servers: {
              "server-1": {
                requireMention: false,
                users: ["user-a", "user-b"],
                channels: {},
              },
              "server-2": {
                requireMention: false,
                users: ["user-b", "user-c"],
                channels: {},
              },
            },
            dm: { policy: "open" },
          },
        },
      };
      const targets = communeApprovalNative.resolveApproverDmTargets!({
        cfg,
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(targets).toHaveLength(3);
      expect(targets.map((t) => t.to)).toEqual([
        "dm:user-a",
        "dm:user-b",
        "dm:user-c",
      ]);
    });

    it("should return empty array when no servers configured", () => {
      const cfg = {
        channels: {
          commune: {
            accounts: {},
            serverPolicy: "allowlist",
            servers: {},
            dm: { policy: "open" },
          },
        },
      };
      const targets = communeApprovalNative.resolveApproverDmTargets!({
        cfg,
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(targets).toHaveLength(0);
    });

    it("should return empty array when users lists are empty", () => {
      const cfg = {
        channels: {
          commune: {
            accounts: {},
            serverPolicy: "allowlist",
            servers: {
              "server-1": { requireMention: false, users: [], channels: {} },
            },
            dm: { policy: "open" },
          },
        },
      };
      const targets = communeApprovalNative.resolveApproverDmTargets!({
        cfg,
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(targets).toHaveLength(0);
    });
  });
});
