/**
 * Approval delivery adapter — routing decisions for approval messages.
 */
import type {
  ChannelApprovalDeliveryAdapter,
  ChannelApprovalForwardTarget,
  ExecApprovalRequest,
  OpenClawConfig,
} from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";

export const communeApprovalDelivery: ChannelApprovalDeliveryAdapter = {
  hasConfiguredDmRoute(params: { cfg: OpenClawConfig }): boolean {
    const config = getChannelConfig(params.cfg);
    return config.dm.policy !== "disabled";
  },

  shouldSuppressForwardingFallback(_params: {
    cfg: OpenClawConfig;
    target: ChannelApprovalForwardTarget;
    request: ExecApprovalRequest;
  }): boolean {
    // Commune supports native delivery — no need for forwarding fallback
    return false;
  },
};
