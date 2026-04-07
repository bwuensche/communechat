import { describe, it, expect } from "vitest";
import { communeApprovalDelivery } from "../src/approval-delivery.js";
import type { OpenClawConfig } from "../src/types/plugin-sdk.js";

describe("approval-delivery", () => {
  it("should report DM route configured when DM policy is not disabled", () => {
    const result = communeApprovalDelivery.hasConfiguredDmRoute!({
      cfg: {
        channels: { commune: { dm: { policy: "open" } } },
      } as unknown as OpenClawConfig,
    });
    expect(result).toBe(true);
  });

  it("should report no DM route when DM policy is disabled", () => {
    const result = communeApprovalDelivery.hasConfiguredDmRoute!({
      cfg: {
        channels: { commune: { dm: { policy: "disabled" } } },
      } as unknown as OpenClawConfig,
    });
    expect(result).toBe(false);
  });

  it("should not suppress forwarding fallback", () => {
    const result = communeApprovalDelivery.shouldSuppressForwardingFallback!({
      cfg: {} as OpenClawConfig,
      target: { channel: "commune", to: "channel:ch-1" },
      request: {
        id: "apr-1",
        request: { command: "ls" },
        createdAtMs: Date.now(),
        expiresAtMs: Date.now() + 300_000,
      },
    });
    expect(result).toBe(false);
  });
});
