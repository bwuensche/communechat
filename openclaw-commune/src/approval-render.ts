/**
 * Approval render adapter — builds ApprovalBlock payloads for the Commune web app.
 *
 * Emits ComponentMessage-shaped components with `type: "approval"` blocks
 * matching the Commune web app's ApprovalBlock type definition.
 */
import type {
  ChannelApprovalRenderAdapter,
  ChannelApprovalForwardTarget,
  ExecApprovalRequest,
  ExecApprovalResolved,
  PluginApprovalRequest,
  PluginApprovalResolved,
  ReplyPayload,
  OpenClawConfig,
} from "./types/plugin-sdk.js";

// ─── Helpers ──────────────────────────────────────────────────────────

function escapeBackticks(s: string): string {
  return s.replace(/`/g, "\\`");
}

function containerVariant(severity?: string | null): string {
  switch (severity) {
    case "critical":
      return "error";
    case "warning":
      return "warning";
    default:
      return "info";
  }
}

// ─── Exec Render ──────────────────────────────────────────────────────

function buildExecPendingPayload(params: {
  cfg: OpenClawConfig;
  request: ExecApprovalRequest;
  target: ChannelApprovalForwardTarget;
  nowMs: number;
}): ReplyPayload | null {
  const { request } = params;
  const payload = request.request;
  const preview = payload.commandPreview ?? payload.command;

  return {
    text: `Approval required: \`${escapeBackticks(preview)}\``,
    components: {
      container: { variant: "warning" },
      blocks: [
        {
          type: "approval",
          title: "Command Execution",
          summary: payload.agentId
            ? `Agent ${payload.agentId} wants to run a command`
            : "Agent wants to run a command",
          codePreview: preview,
          status: "pending",
          approveAction: "approval-approve",
          rejectAction: "approval-deny",
        },
      ],
    },
  };
}

function buildExecResolvedPayload(params: {
  cfg: OpenClawConfig;
  resolved: ExecApprovalResolved;
  target: ChannelApprovalForwardTarget;
}): ReplyPayload | null {
  const { resolved } = params;
  const isAllowed =
    resolved.decision === "allow-once" || resolved.decision === "allow-always";
  const label = isAllowed ? "Approved" : "Denied";
  const resolvedBy = resolved.resolvedBy ?? "system";
  const preview = resolved.request?.commandPreview ?? resolved.request?.command;

  return {
    text: `${label} by ${resolvedBy}`,
    components: {
      blocks: [
        {
          type: "approval",
          title: "Command Execution",
          ...(preview ? { codePreview: preview } : {}),
          status: isAllowed ? "approved" : "rejected",
          ...(isAllowed
            ? { approvedBy: [resolvedBy] }
            : { rejectedBy: [resolvedBy] }),
          approveAction: "approval-approve",
          rejectAction: "approval-deny",
        },
      ],
    },
  };
}

// ─── Plugin Render ────────────────────────────────────────────────────

function buildPluginPendingPayload(params: {
  cfg: OpenClawConfig;
  request: PluginApprovalRequest;
  target: ChannelApprovalForwardTarget;
  nowMs: number;
}): ReplyPayload | null {
  const { request } = params;
  const payload = request.request;

  return {
    text: `Approval required: ${payload.title}`,
    components: {
      container: { variant: containerVariant(payload.severity) },
      blocks: [
        {
          type: "approval",
          title: payload.title,
          summary: payload.description || undefined,
          status: "pending",
          approveAction: "approval-approve",
          rejectAction: "approval-deny",
        },
      ],
    },
  };
}

function buildPluginResolvedPayload(params: {
  cfg: OpenClawConfig;
  resolved: PluginApprovalResolved;
  target: ChannelApprovalForwardTarget;
}): ReplyPayload | null {
  const { resolved } = params;
  const isAllowed =
    resolved.decision === "allow-once" || resolved.decision === "allow-always";
  const label = isAllowed ? "Approved" : "Denied";
  const resolvedBy = resolved.resolvedBy ?? "system";

  return {
    text: `${label} by ${resolvedBy}`,
    components: {
      blocks: [
        {
          type: "approval",
          title: resolved.request?.title ?? "Plugin Action",
          status: isAllowed ? "approved" : "rejected",
          ...(isAllowed
            ? { approvedBy: [resolvedBy] }
            : { rejectedBy: [resolvedBy] }),
          approveAction: "approval-approve",
          rejectAction: "approval-deny",
        },
      ],
    },
  };
}

// ─── Export ────────────────────────────────────────────────────────────

export const communeApprovalRender: ChannelApprovalRenderAdapter = {
  exec: {
    buildPendingPayload: (params) => buildExecPendingPayload(params),
    buildResolvedPayload: (params) => buildExecResolvedPayload(params),
  },
  plugin: {
    buildPendingPayload: (params) => buildPluginPendingPayload(params),
    buildResolvedPayload: (params) => buildPluginResolvedPayload(params),
  },
};
