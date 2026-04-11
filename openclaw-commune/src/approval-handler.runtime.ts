/**
 * Centralized approval lifecycle runtime adapter for the Commune channel plugin.
 *
 * Implements the ChannelApprovalNativeRuntimeAdapter pattern introduced in
 * OpenClaw v2026.4.11, unifying availability checks, presentation (pending /
 * resolved / expired payloads), transport (deliver / update / delete), and
 * observability into a single adapter object.
 *
 * The existing approval-native.ts, approval-delivery.ts, and approval-render.ts
 * remain backward-compatible — this file is additive.
 */
import type {
  ChannelApprovalNativeRuntimeAdapter,
  ChannelApprovalCapabilityHandlerContext,
  ApprovalRequest,
  ApprovalResolved,
  PendingApprovalView,
  ResolvedApprovalView,
  ExpiredApprovalView,
  ChannelApprovalNativePlannedTarget,
  PreparedChannelNativeApprovalTarget,
  ChannelApprovalNativeFinalAction,
} from "./types/sdk/approval-handler-runtime.js";
import type { ReplyPayload } from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";
import { getCommuneRuntime } from "./runtime.js";
import { parseTarget } from "./target-utils.js";
import { sendText } from "./outbound.js";
import { editMessage, deleteMessage } from "./actions.js";

// ─── Commune-Specific Generic Parameters ──────────────────────────

/** Prepared target for sending an approval message via Commune. */
type CommunePreparedTarget = {
  to: string;
  threadId?: string | number | null;
};

/** Entry tracking a delivered pending approval message. */
type CommunePendingEntry = {
  messageId: string;
  target: CommunePreparedTarget;
};

const APPROVE_ACTION = "approval-approve";
const DENY_ACTION = "approval-deny";

function formatDecisionLabel(decision: string): {
  label: string;
  allowed: boolean;
} {
  switch (decision) {
    case "allow-once":
      return { label: "Allowed (once)", allowed: true };
    case "allow-always":
      return { label: "Allowed (always)", allowed: true };
    default:
      return { label: "Denied", allowed: false };
  }
}

// ─── Adapter Implementation ───────────────────────────────────────

export const communeApprovalNativeRuntime: ChannelApprovalNativeRuntimeAdapter<
  ReplyPayload,
  CommunePreparedTarget,
  CommunePendingEntry,
  unknown, // TBinding — Commune doesn't need interactive binding yet
  ReplyPayload
> = {
  eventKinds: ["exec", "plugin"],

  // ── Availability ──────────────────────────────────────────────────

  availability: {
    isConfigured({ cfg }) {
      try {
        const config = getChannelConfig(cfg);
        const accounts = config.accounts ?? {};
        return Object.values(accounts).some((a: unknown) => {
          const acct = a as { enabled?: boolean; token?: string };
          return acct.enabled !== false && !!acct.token;
        });
      } catch {
        return false;
      }
    },

    shouldHandle({ cfg, request }) {
      // Handle if Commune is the turn source channel
      const turnChannel = request.request.turnSourceChannel;
      return turnChannel === "commune";
    },
  },

  // ── Presentation ──────────────────────────────────────────────────

  presentation: {
    buildPendingPayload({ request, approvalKind, view }) {
      const isExec = approvalKind === "exec";
      const action = view.action;

      const title = isExec
        ? "Command Approval Required"
        : `Plugin Approval: ${action.pluginTitle ?? "Unknown"}`;

      const description = isExec
        ? `\`${action.commandPreview ?? action.label}\``
        : (action.pluginDescription ?? action.label);

      const blocks: unknown[] = [
        {
          type: "approval",
          title,
          description,
          requestId: request.id,
          approvalKind,
          approveAction: APPROVE_ACTION,
          rejectAction: DENY_ACTION,
          metadata: {
            agentId: view.metadata.agentId,
            sessionKey: view.metadata.sessionKey,
            expiresInMs: view.metadata.expiresInMs,
          },
        },
      ];

      if (isExec && action.cwd) {
        blocks.push({
          type: "text",
          text: `Working directory: \`${action.cwd}\``,
        });
      }

      if (isExec && action.security) {
        blocks.push({ type: "text", text: `Security: ${action.security}` });
      }

      return {
        text: `${title}: ${description}`,
        components: {
          container: { variant: "approval" },
          blocks,
        },
      };
    },

    buildResolvedResult({ resolved, view }) {
      const decision = resolved.decision;
      const resolvedBy = resolved.resolvedBy ?? "unknown";
      const action = view.action;

      const { label: decisionLabel, allowed } = formatDecisionLabel(decision);
      const statusEmoji = allowed ? "\u2705" : "\u274C";

      const payload: ReplyPayload = {
        text: `${statusEmoji} ${decisionLabel} by ${resolvedBy}: \`${action.commandPreview ?? action.label}\``,
        components: {
          container: { variant: "approval-resolved" },
          blocks: [
            {
              type: "approval",
              title: decisionLabel,
              description: action.commandPreview ?? action.label,
              requestId: resolved.id,
              resolved: true,
              decision,
              resolvedBy,
            },
          ],
        },
      };

      return { kind: "update", payload };
    },

    buildExpiredResult({ request, view }) {
      const action = view.action;

      const payload: ReplyPayload = {
        text: `\u23F1\uFE0F Expired: \`${action.commandPreview ?? action.label}\``,
        components: {
          container: { variant: "approval-expired" },
          blocks: [
            {
              type: "approval",
              title: "Expired",
              description: action.commandPreview ?? action.label,
              requestId: request.id,
              resolved: true,
              decision: "expired",
            },
          ],
        },
      };

      return { kind: "update", payload };
    },
  },

  // ── Transport ─────────────────────────────────────────────────────

  transport: {
    prepareTarget({ plannedTarget }) {
      return {
        planned: plannedTarget,
        prepared: {
          to: plannedTarget.to,
          threadId: plannedTarget.threadId,
        },
      };
    },

    async deliverPending({ preparedTarget, pendingPayload }) {
      try {
        const runtime = getCommuneRuntime();
        const result = await sendText(runtime, {
          target: parseTarget(preparedTarget.to),
          content: pendingPayload.text,
        });
        return {
          messageId: result.messageId,
          target: preparedTarget,
        };
      } catch {
        return null;
      }
    },

    async updateEntry({ entry, payload }) {
      try {
        const runtime = getCommuneRuntime();
        await editMessage(runtime, {
          messageId: entry.messageId,
          content: payload.text,
          components: payload.components?.blocks,
        });
      } catch (err) {
        getCommuneRuntime().api.logger.warn(
          `[commune] Failed to update approval message ${entry.messageId}: ${String(err)}`,
        );
      }
    },

    async deleteEntry({ entry }) {
      try {
        const runtime = getCommuneRuntime();
        await deleteMessage(runtime, entry.messageId);
      } catch (err) {
        getCommuneRuntime().api.logger.warn(
          `[commune] Failed to delete approval message ${entry.messageId}: ${String(err)}`,
        );
      }
    },
  },

  // ── Observe ───────────────────────────────────────────────────────

  observe: {
    onDeliveryError({ error, plannedTarget, request }) {
      const runtime = getCommuneRuntime();
      runtime.api.logger.error(
        `[commune] Approval delivery failed for ${request.id} to ${plannedTarget.to}: ${String(error)}`,
      );
    },
  },
};
