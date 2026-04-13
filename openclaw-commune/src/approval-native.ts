/**
 * Native approval adapter — resolves delivery targets for approval messages.
 */
import type {
  ChannelApprovalNativeAdapter,
  ChannelApprovalNativeDeliveryCapabilities,
  ChannelApprovalNativeTarget,
  ChannelApprovalKind,
  ChannelApprovalNativeRequest,
  OpenClawConfig,
} from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";

export const communeApprovalNative: ChannelApprovalNativeAdapter = {
  describeDeliveryCapabilities(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeDeliveryCapabilities {
    const config = getChannelConfig(params.cfg);
    const hasDm = config.dm.policy !== "disabled";

    return {
      enabled: true,
      preferredSurface: hasDm ? "both" : "origin",
      supportsOriginSurface: true,
      supportsApproverDmSurface: hasDm,
      notifyOriginWhenDmOnly: true,
    };
  },

  resolveOriginTarget(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeTarget | null {
    // Extract origin from the request's turnSource fields
    const payload = params.request.request;
    const to = payload.turnSourceTo;
    if (!to) return null;

    const threadId = payload.turnSourceThreadId ?? undefined;
    if (threadId) {
      return { to: `thread:${threadId}`, threadId };
    }
    // OpenClaw core populates `turnSourceTo` from `runContext.currentChannelId`
    // which can arrive as a bare UUID with no `channel:` / `dm:` / `thread:`
    // prefix (see MEDIUM-3 follow-up). The ChannelApprovalNativeTarget.to field
    // must be a prefixed target string — Discord normalizes the same way in
    // `extensions/discord/src/approval-native.ts`. Without this, the plugin
    // only works by accident because `parseTarget` silently defaults bare
    // strings to `channel:<id>`, and any future caller that does not use
    // `parseTarget` would mis-dispatch.
    const normalizedTo = to.includes(":") ? to : `channel:${to}`;
    return { to: normalizedTo };
  },

  resolveApproverDmTargets(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeTarget[] {
    const config = getChannelConfig(params.cfg);

    // Collect unique users across all configured servers as potential approvers.
    const seen = new Set<string>();
    const targets: ChannelApprovalNativeTarget[] = [];
    for (const serverEntry of Object.values(config.servers)) {
      if (!serverEntry.users?.length) continue;
      for (const userId of serverEntry.users) {
        if (seen.has(userId)) continue;
        seen.add(userId);
        targets.push({ to: `dm:${userId}` });
      }
    }
    return targets;
  },
};
