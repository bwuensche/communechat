import { describe, it, expect } from "vitest";
import { communeApprovalRender } from "../src/approval-render.js";
import type {
  ExecApprovalRequest,
  ExecApprovalResolved,
  OpenClawConfig,
} from "../src/types/plugin-sdk.js";

describe("approval integration", () => {
  it("should produce a valid pending → resolved flow with ApprovalBlock", () => {
    const nowMs = Date.now();
    const mockCfg = {} as OpenClawConfig;
    const mockTarget = { channel: "commune", to: "channel:ch-1" };

    const request: ExecApprovalRequest = {
      id: "apr-flow-1",
      request: {
        command: "npm run build",
        commandPreview: "npm run build",
      },
      createdAtMs: nowMs,
      expiresAtMs: nowMs + 300_000,
    };

    // Step 1: Build pending card
    const pending = communeApprovalRender.exec!.buildPendingPayload!({
      cfg: mockCfg,
      request,
      target: mockTarget,
      nowMs,
    });
    expect(pending).not.toBeNull();

    const pendingBlock = pending!.components!.blocks[0] as any;
    expect(pendingBlock.type).toBe("approval");
    expect(pendingBlock.status).toBe("pending");
    expect(pendingBlock.codePreview).toBe("npm run build");

    // Verify action IDs are simple strings (no colons)
    expect(pendingBlock.approveAction).toBe("approval-approve");
    expect(pendingBlock.rejectAction).toBe("approval-deny");
    expect(pendingBlock.approveAction).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(pendingBlock.rejectAction).toMatch(/^[a-zA-Z0-9_-]+$/);

    // Step 2: Build resolved card
    const resolved: ExecApprovalResolved = {
      id: request.id,
      decision: "allow-once",
      resolvedBy: "alice",
      ts: Date.now(),
      request: { command: "npm run build", commandPreview: "npm run build" },
    };

    const resolvedPayload = communeApprovalRender.exec!.buildResolvedPayload!({
      cfg: mockCfg,
      resolved,
      target: mockTarget,
    });
    expect(resolvedPayload).not.toBeNull();

    const resolvedBlock = resolvedPayload!.components!.blocks[0] as any;
    expect(resolvedBlock.type).toBe("approval");
    expect(resolvedBlock.status).toBe("approved");
    expect(resolvedBlock.approvedBy).toEqual(["alice"]);
  });
});
