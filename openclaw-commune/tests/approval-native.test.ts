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

    // MEDIUM-3 (code review follow-up): OpenClaw core populates `turnSourceTo`
    // from `runContext.currentChannelId` which may be a BARE UUID without a
    // `channel:` / `dm:` / `thread:` prefix. Commune's outbound adapter parses
    // targets through `parseTarget` which silently defaults bare strings to
    // `{ type: "channel", id }`, so the plugin "worked by accident". The real
    // contract is that `ChannelApprovalNativeTarget.to` must be a prefixed
    // target string — Discord does this explicitly in
    // `openclaw/extensions/discord/src/approval-native.ts:100-106`. Ensure
    // the plugin normalizes the same way.
    it("normalizes a bare UUID turnSourceTo to channel:<id>", () => {
      const bareRequest = {
        ...mockRequest,
        request: {
          command: "ls",
          turnSourceTo: "ch-1", // bare UUID, no prefix
        },
      };
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: bareRequest,
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("channel:ch-1");
    });

    it("passes already-prefixed channel target through unchanged", () => {
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: {
          ...mockRequest,
          request: { command: "ls", turnSourceTo: "channel:ch-xyz" },
        },
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("channel:ch-xyz");
    });

    it("passes already-prefixed dm target through unchanged", () => {
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: {
          ...mockRequest,
          request: { command: "ls", turnSourceTo: "dm:user-z" },
        },
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("dm:user-z");
    });

    it("threadId branch still takes precedence over bare-UUID normalization", () => {
      // When turnSourceThreadId is present, the thread: form wins regardless
      // of whether turnSourceTo was prefixed or bare.
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: {
          ...mockRequest,
          request: {
            command: "ls",
            turnSourceTo: "ch-1", // bare; should still yield thread:thr-9
            turnSourceThreadId: "thr-9",
          },
        },
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("thread:thr-9");
      expect(target!.threadId).toBe("thr-9");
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
