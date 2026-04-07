import { describe, it, expect } from "vitest";
import { communeApprovalRender } from "../src/approval-render.js";
import type { OpenClawConfig } from "../src/types/plugin-sdk.js";

describe("approval-render", () => {
  const mockCfg = {} as OpenClawConfig;
  const mockTarget = { channel: "commune", to: "channel:ch-1" };

  describe("exec.buildPendingPayload", () => {
    it("should emit ApprovalBlock with pending status", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.exec!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-1",
          request: { command: "ls -la", commandPreview: "ls -la" },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 300_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload).not.toBeNull();
      const block = payload!.components!.blocks[0] as any;
      expect(block.type).toBe("approval");
      expect(block.status).toBe("pending");
      expect(block.codePreview).toBe("ls -la");
      expect(block.approveAction).toBe("approval-approve");
      expect(block.rejectAction).toBe("approval-deny");
      // No colons in action IDs
      expect(block.approveAction).not.toContain(":");
      expect(block.rejectAction).not.toContain(":");
    });

    it("should set warning container variant", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.exec!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-2",
          request: { command: "bash" },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 300_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload!.components!.container).toEqual({ variant: "warning" });
    });

    it("should include fallback text with escaped backticks", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.exec!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-3",
          request: { command: "echo `whoami`" },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 300_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload!.text).toContain("\\`whoami\\`");
    });
  });

  describe("exec.buildResolvedPayload", () => {
    it("should show approved status for allow-once", () => {
      const payload = communeApprovalRender.exec!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-1",
          decision: "allow-once",
          resolvedBy: "alice",
          ts: Date.now(),
          request: { command: "bash" },
        },
        target: mockTarget,
      });

      const block = payload!.components!.blocks[0] as any;
      expect(block.status).toBe("approved");
      expect(block.approvedBy).toEqual(["alice"]);
      expect(block.rejectedBy).toBeUndefined();
    });

    it("should show approved status for allow-always", () => {
      const payload = communeApprovalRender.exec!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-2",
          decision: "allow-always",
          resolvedBy: "charlie",
          ts: Date.now(),
          request: { command: "npm test" },
        },
        target: mockTarget,
      });

      const block = payload!.components!.blocks[0] as any;
      expect(block.status).toBe("approved");
      expect(block.approvedBy).toEqual(["charlie"]);
    });

    it("should show rejected status for deny", () => {
      const payload = communeApprovalRender.exec!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-3",
          decision: "deny",
          resolvedBy: "bob",
          ts: Date.now(),
          request: { command: "rm -rf /" },
        },
        target: mockTarget,
      });

      const block = payload!.components!.blocks[0] as any;
      expect(block.status).toBe("rejected");
      expect(block.rejectedBy).toEqual(["bob"]);
      expect(block.approvedBy).toBeUndefined();
    });
  });

  describe("plugin.buildPendingPayload", () => {
    it("should emit ApprovalBlock with title and description", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.plugin!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-10",
          request: {
            title: "deploy-production",
            description: "Deploy v2.1.0 to production cluster",
            severity: "critical",
          },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 120_000,
        },
        target: mockTarget,
        nowMs,
      });

      const block = payload!.components!.blocks[0] as any;
      expect(block.type).toBe("approval");
      expect(block.title).toBe("deploy-production");
      expect(block.summary).toBe("Deploy v2.1.0 to production cluster");
      expect(block.status).toBe("pending");
      expect(payload!.components!.container).toEqual({ variant: "error" });
    });

    it("should map warning severity to warning variant", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.plugin!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-11",
          request: { title: "test", description: "test", severity: "warning" },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 120_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload!.components!.container).toEqual({ variant: "warning" });
    });
  });

  describe("plugin.buildResolvedPayload", () => {
    it("should show approved plugin resolution", () => {
      const payload = communeApprovalRender.plugin!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-20",
          decision: "allow-once",
          resolvedBy: "alice",
          ts: Date.now(),
          request: { title: "deploy-staging", description: "Deploy" },
        },
        target: mockTarget,
      });

      const block = payload!.components!.blocks[0] as any;
      expect(block.status).toBe("approved");
      expect(block.title).toBe("deploy-staging");
      expect(block.approvedBy).toEqual(["alice"]);
    });

    it("should show denied plugin resolution", () => {
      const payload = communeApprovalRender.plugin!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-21",
          decision: "deny",
          resolvedBy: "bob",
          ts: Date.now(),
          request: { title: "delete-prod-db", description: "Drop all" },
        },
        target: mockTarget,
      });

      const block = payload!.components!.blocks[0] as any;
      expect(block.status).toBe("rejected");
      expect(block.rejectedBy).toEqual(["bob"]);
    });
  });
});
