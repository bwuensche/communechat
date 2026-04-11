/**
 * Commune Channel Plugin — Adapter-based ChannelPlugin definition.
 *
 * Exports a `communePlugin` const (not a factory) conforming to the
 * OpenClaw SDK v2026.4.11 adapter interface.
 */
import type {
  ChannelPlugin,
  ChannelAccountSnapshot,
  ChannelOutboundContext,
  ChannelGatewayContext,
  ChannelSecurityContext,
  ChannelDirectoryListParams,
  ChannelMessageActionContext,
  ChannelMessageActionDiscoveryContext,
  ChannelMessageActionName,
  ChannelGroupContext,
  OutboundDeliveryResult,
  AgentToolResult,
  MessageTarget,
  SendOptions,
} from "./types/plugin-sdk.js";
import {
  communeConfigAdapter,
  communeConfigSchema,
  type ResolvedCommuneAccount,
  getChannelConfig,
} from "./config.js";
import { getCommuneRuntime, validateUrl } from "./runtime.js";
import { connectGateway, disconnectGateway } from "./gateway.js";
import { sendText, sendMedia } from "./outbound.js";
import { self as selfLookup, listPeers, listGroups } from "./directory.js";
import {
  addReaction,
  removeReaction,
  editMessage,
  deleteMessage,
  pinMessage,
  unpinMessage,
} from "./actions.js";
import { createThread, replyToThread, listThreads } from "./threading.js";
import { triggerEffect } from "./effects.js";
import { parseCommuneAcpBindings } from "./acp.js";
import { communeApprovalDelivery } from "./approval-delivery.js";
import { communeApprovalRender } from "./approval-render.js";
import { communeApprovalNative } from "./approval-native.js";

// ─── Target parsing helpers ──────────────────────────────────────────

/**
 * Parse an adapter "to" string like "channel:123", "dm:userId", "thread:456"
 * into a MessageTarget for the existing outbound functions.
 */
function parseTarget(to: string): MessageTarget {
  const colonIdx = to.indexOf(":");
  if (colonIdx === -1) {
    // Assume bare ID is a channel
    return { type: "channel", id: to };
  }

  const prefix = to.slice(0, colonIdx);
  const id = to.slice(colonIdx + 1);

  switch (prefix) {
    case "dm":
      return { type: "dm", id, userId: id };
    case "thread":
      return { type: "thread", id };
    case "channel":
    default:
      return { type: "channel", id };
  }
}

// ─── Supported Actions ──────────────────────────────────────────────

const SUPPORTED_ACTIONS: ReadonlySet<ChannelMessageActionName> = new Set([
  "send",
  "reply",
  "edit",
  "delete",
  "react",
  "unreact",
  "pin",
  "unpin",
  "sendWithEffect",
  "thread-create",
  "thread-list",
  "thread-reply",
]);

// ─── The Plugin ──────────────────────────────────────────────────────

export const communePlugin: ChannelPlugin<ResolvedCommuneAccount> = {
  id: "commune",

  meta: {
    id: "commune",
    label: "Commune",
    selectionLabel: "Commune (self-hosted)",
    docsPath: "/channels/commune",
    blurb:
      "Connect to Commune community servers with channels, DMs, threads, reactions, artifacts, and visual effects.",
    aliases: ["cm"],
  },

  capabilities: {
    chatTypes: ["direct", "channel", "thread"],
    reactions: true,
    threads: true,
    media: true,
    effects: true,
    edit: true,
    reply: true,
    blockStreaming: true,
  },

  reload: {
    configPrefixes: ["channels.commune"],
  },

  configSchema: communeConfigSchema,

  // ─── Config Adapter ──────────────────────────────────────────────

  config: communeConfigAdapter,

  // ─── Outbound Adapter ────────────────────────────────────────────

  outbound: {
    deliveryMode: "direct",
    textChunkLimit: 4000,

    shouldTreatDeliveredTextAsVisible(params: {
      kind: "tool" | "block" | "final";
      text?: string;
    }): boolean {
      // Treat ACP block text as visible output so approval blocks don't appear as silent deliveries
      return (
        params.kind === "block" &&
        typeof params.text === "string" &&
        params.text.trim().length > 0
      );
    },

    async sendText(
      ctx: ChannelOutboundContext,
    ): Promise<OutboundDeliveryResult> {
      try {
        const runtime = getCommuneRuntime();
        const target = parseTarget(ctx.to);
        const options: SendOptions = {
          target,
          content: ctx.text,
        };

        const result = await sendText(runtime, options);
        return {
          ok: true,
          channel: "commune",
          messageId: result.messageId,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async sendMedia(
      ctx: ChannelOutboundContext,
    ): Promise<OutboundDeliveryResult> {
      try {
        const runtime = getCommuneRuntime();
        const target = parseTarget(ctx.to);

        // If we have a mediaUrl, download it to a File object for the existing sendMedia
        if (ctx.mediaUrl) {
          validateUrl(ctx.mediaUrl);
          const response = await fetch(ctx.mediaUrl);
          if (!response.ok) {
            return {
              ok: false,
              error: `Failed to fetch media: ${response.status}`,
            };
          }

          // Content-Type validation
          const contentType = response.headers.get("content-type") ?? "";
          const ALLOWED_MEDIA_PREFIXES = [
            "image/",
            "video/",
            "audio/",
            "application/pdf",
          ];
          if (!ALLOWED_MEDIA_PREFIXES.some((p) => contentType.startsWith(p))) {
            return {
              ok: false,
              error: `Unsupported media type: ${contentType}`,
            };
          }

          // Size cap: reject before buffering if Content-Length is available
          const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
          const contentLength = response.headers.get("content-length");
          if (contentLength && parseInt(contentLength, 10) > MAX_MEDIA_BYTES) {
            return { ok: false, error: "Media file exceeds 25MB limit" };
          }

          // Stream with byte counter to enforce limit even without Content-Length
          let mediaBlob: Blob;
          if (response.body) {
            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let totalBytes = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              totalBytes += value.byteLength;
              if (totalBytes > MAX_MEDIA_BYTES) {
                await reader.cancel();
                return { ok: false, error: "Media file exceeds 25MB limit" };
              }
              chunks.push(value);
            }
            mediaBlob = new Blob(chunks as BlobPart[], { type: contentType });
          } else {
            mediaBlob = await response.blob();
            if (mediaBlob.size > MAX_MEDIA_BYTES) {
              return { ok: false, error: "Media file exceeds 25MB limit" };
            }
          }

          const filename = ctx.mediaUrl.split("/").pop() ?? "attachment";
          const file = new File([mediaBlob], filename, {
            type: mediaBlob.type,
          });

          const result = await sendMedia(runtime, {
            target,
            content: ctx.text ?? "",
            files: [file],
          });
          return {
            ok: true,
            channel: "commune",
            messageId: result.messageId,
          };
        }

        // No media URL — fall back to text-only
        const result = await sendText(runtime, {
          target,
          content: ctx.text,
        });
        return {
          ok: true,
          channel: "commune",
          messageId: result.messageId,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  },

  // ─── Gateway Adapter ─────────────────────────────────────────────

  gateway: {
    async startAccount(
      ctx: ChannelGatewayContext<ResolvedCommuneAccount>,
    ): Promise<void> {
      const runtime = getCommuneRuntime();

      ctx.setStatus({
        ...ctx.getStatus(),
        running: true,
        lastStartAt: Date.now(),
      });

      await connectGateway(runtime, ctx.accountId, (_msg) => {
        // Inbound messages are handled by the OpenClaw runtime message router.
        // The gateway adapter just needs to keep the connection alive.
      });

      ctx.setStatus({
        ...ctx.getStatus(),
        connected: true,
        lastConnectedAt: Date.now(),
        reconnectAttempts: 0,
      });
    },

    async stopAccount(
      ctx: ChannelGatewayContext<ResolvedCommuneAccount>,
    ): Promise<void> {
      const runtime = getCommuneRuntime();

      await disconnectGateway(runtime, ctx.accountId);

      ctx.setStatus({
        ...ctx.getStatus(),
        running: false,
        connected: false,
        lastStopAt: Date.now(),
      });
    },
  },

  // ─── Streaming Adapter ───────────────────────────────────────────

  streaming: {
    blockStreamingCoalesceDefaults: {
      minChars: 1500,
      idleMs: 1000,
    },
  },

  // ─── Threading Adapter ───────────────────────────────────────────

  threading: {
    resolveReplyToMode(_params): "off" | "first" | "all" {
      return "off";
    },
  },

  // ─── Messaging Adapter ───────────────────────────────────────────

  messaging: {
    normalizeTarget(raw: string): string | undefined {
      // Accept formats: "dm:userId", "channel:id", "thread:id"
      if (/^(dm|channel|thread):/.test(raw)) {
        return raw;
      }
      // Bare UUIDs treated as channel IDs
      if (/^[0-9a-f-]{36}$/i.test(raw)) {
        return `channel:${raw}`;
      }
      return undefined;
    },

    targetResolver: {
      looksLikeId(raw: string): boolean {
        return /^(dm|channel|thread):[0-9a-f-]+$/i.test(raw);
      },
      hint: "Use dm:<userId>, channel:<channelId>, or thread:<threadId>",
    },
  },

  // ─── Directory Adapter ───────────────────────────────────────────

  directory: {
    async self(params) {
      try {
        const runtime = getCommuneRuntime();
        const accountId = params.accountId ?? "default";
        return await selfLookup(runtime, accountId);
      } catch {
        return null;
      }
    },

    async listPeers(params: ChannelDirectoryListParams) {
      const runtime = getCommuneRuntime();
      return listPeers(runtime, params.cfg, {
        limit: params.limit ?? undefined,
      });
    },

    async listGroups(params: ChannelDirectoryListParams) {
      const runtime = getCommuneRuntime();
      return listGroups(runtime, params.cfg, {
        limit: params.limit ?? undefined,
      });
    },

    async listPeersLive(params: ChannelDirectoryListParams) {
      const runtime = getCommuneRuntime();
      return listPeers(runtime, params.cfg, {
        limit: params.limit ?? undefined,
      });
    },

    async listGroupsLive(params: ChannelDirectoryListParams) {
      const runtime = getCommuneRuntime();
      return listGroups(runtime, params.cfg, {
        limit: params.limit ?? undefined,
      });
    },
  },

  // ─── Conversation Bindings ─────────────────────────────────────────

  conversationBindings: {
    supportsCurrentConversationBinding: true,
  },

  // ─── Approval Adapter ──────────────────────────────────────────────

  approval: {
    delivery: communeApprovalDelivery,
    render: communeApprovalRender,
    native: communeApprovalNative,
  },

  // ─── Actions Adapter ─────────────────────────────────────────────

  actions: {
    describeMessageTool(_params: ChannelMessageActionDiscoveryContext) {
      return {
        actions: [...SUPPORTED_ACTIONS],
        capabilities: ["blocks", "components", "interactive"] as const,
      };
    },

    supportsAction({ action }: { action: ChannelMessageActionName }) {
      return SUPPORTED_ACTIONS.has(action);
    },

    async handleAction(
      ctx: ChannelMessageActionContext,
    ): Promise<AgentToolResult> {
      const runtime = getCommuneRuntime();
      const { action, params } = ctx;

      try {
        switch (action) {
          case "react":
            await addReaction(runtime, {
              messageId: params.messageId as string,
              emoji: params.emoji as string,
            });
            return { content: [{ type: "text", text: "Reaction added." }] };

          case "unreact":
            await removeReaction(runtime, {
              messageId: params.messageId as string,
              emoji: params.emoji as string,
            });
            return { content: [{ type: "text", text: "Reaction removed." }] };

          case "edit":
            await editMessage(runtime, {
              messageId: params.messageId as string,
              content: params.content as string,
            });
            return { content: [{ type: "text", text: "Message edited." }] };

          case "delete":
            await deleteMessage(runtime, params.messageId as string);
            return { content: [{ type: "text", text: "Message deleted." }] };

          case "pin":
            await pinMessage(runtime, params.messageId as string);
            return { content: [{ type: "text", text: "Message pinned." }] };

          case "unpin":
            await unpinMessage(runtime, params.messageId as string);
            return { content: [{ type: "text", text: "Message unpinned." }] };

          case "send": {
            const target = parseTarget(params.to as string);
            await sendText(runtime, {
              target,
              content: params.content as string,
            });
            return { content: [{ type: "text", text: "Message sent." }] };
          }

          case "reply": {
            const target = parseTarget(params.to as string);
            await sendText(runtime, {
              target,
              content: params.content as string,
              threadId: params.threadId as string | undefined,
            });
            return { content: [{ type: "text", text: "Reply sent." }] };
          }

          case "sendWithEffect": {
            const target = parseTarget(params.to as string);
            const effectType = params.effect as string | undefined;
            const serverId = params.serverId as string | undefined;

            // Send the message first
            const result = await sendText(runtime, {
              target,
              content: params.content as string,
            });

            // Trigger the visual effect if serverId and effectType are provided
            if (serverId && effectType) {
              try {
                triggerEffect(
                  runtime,
                  serverId,
                  effectType as import("./types/plugin-sdk.js").EffectType,
                );
              } catch {
                // Effect trigger is best-effort — don't fail the send
              }
            }

            return {
              content: [
                {
                  type: "text",
                  text: `Message sent${effectType ? ` with ${effectType} effect` : ""}.`,
                },
              ],
            };
          }

          case "thread-create": {
            const result = await createThread(runtime, {
              channelId: params.channelId as string,
              messageId: params.messageId as string,
              content: params.content as string,
              name: params.name as string | undefined,
            });
            return {
              content: [
                {
                  type: "text",
                  text: `Thread created (threadId: ${result.threadId}).`,
                },
              ],
            };
          }

          case "thread-list": {
            const threads = await listThreads(runtime, {
              channelId: params.channelId as string,
              limit: params.limit as number | undefined,
              includeArchived: params.includeArchived as boolean | undefined,
            });
            if (threads.length === 0) {
              return {
                content: [
                  { type: "text", text: "No threads found in this channel." },
                ],
              };
            }
            const summary = threads
              .map(
                (t) =>
                  `- ${t.id}: ${t.replyCount} replies, last activity ${t.lastReplyAt ?? "unknown"}`,
              )
              .join("\n");
            return {
              content: [
                {
                  type: "text",
                  text: `Found ${threads.length} thread(s):\n${summary}`,
                },
              ],
            };
          }

          case "thread-reply": {
            await replyToThread(runtime, {
              threadId: params.threadId as string,
              content: params.content as string,
            });
            return {
              content: [{ type: "text", text: "Thread reply sent." }],
            };
          }

          default:
            return {
              content: [
                { type: "text", text: `Unsupported action: ${action}` },
              ],
            };
        }
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Action "${action}" failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  },

  // ─── Security Adapter ────────────────────────────────────────────

  security: {
    resolveDmPolicy(ctx: ChannelSecurityContext<ResolvedCommuneAccount>) {
      const channelCfg = ctx.account.config;
      const { dm } = channelCfg;

      if (dm.policy === "disabled") return null;

      return {
        policy: dm.policy,
        allowFrom: dm.allowFrom ?? null,
        policyPath: `channels.commune.dm.policy`,
        allowFromPath: `channels.commune.dm.allowFrom`,
        approveHint:
          'Add the user ID to channels.commune.dm.allowFrom or set dm.policy to "open".',
      };
    },

    collectWarnings(
      ctx: ChannelSecurityContext<ResolvedCommuneAccount>,
    ): string[] {
      const warnings: string[] = [];
      const channelCfg = ctx.account.config;

      if (channelCfg.dm.policy === "open") {
        warnings.push(
          "DM policy is set to 'open' — any user can send DMs to this bot. " +
            "Consider using 'allowlist' or 'pairing' for production.",
        );
      }

      if (channelCfg.serverPolicy === "open") {
        warnings.push(
          "Server policy is set to 'open' — the bot will respond in any server. " +
            "Consider using 'allowlist' for production.",
        );
      }

      return warnings;
    },
  },

  // ─── Groups Adapter ──────────────────────────────────────────────

  groups: {
    resolveRequireMention(params: ChannelGroupContext): boolean | undefined {
      if (!params.groupId || !params.cfg) return undefined;

      const channelCfg = getChannelConfig(params.cfg);
      const serverEntry = channelCfg.servers[params.groupId];
      if (!serverEntry) return undefined;

      return serverEntry.requireMention;
    },
  },

  // ─── Agent Prompt Adapter ────────────────────────────────────────

  agentPrompt: {
    messageToolHints(params): string[] {
      const hints = [
        "Commune supports rich artifacts (HTML, Markdown, JSON) that render inline in the chat.",
        "You can trigger visual effects like fireworks, confetti, hearts, and sparkles.",
        "Use sendWithEffect to send a message and trigger a visual effect simultaneously (requires serverId and effect params).",
        "Commune supports GenUI (generative UI) components via SSE/NDJSON streaming with block streaming coalescing.",
        "Thread replies are supported — use thread:<threadId> as the target.",
        "Use thread-create to start a thread on a message, thread-list to list threads in a channel, and thread-reply to reply.",
        "Reactions can be added/removed on messages using emoji shortcodes.",
        "Messages can be edited and deleted after sending.",
      ];

      // Add ACP binding hints if configured
      if (params.cfg) {
        const bindings = parseCommuneAcpBindings(params.cfg);
        if (bindings.length > 0) {
          hints.push(
            `This Commune instance has ${bindings.length} ACP-bound conversation(s). ` +
              `Messages in bound channels are routed to dedicated agent sessions.`,
          );
        }
      }

      return hints;
    },

    messageToolCapabilities(_params) {
      // Commune supports interactive GenUI components (buttons, selects, etc.)
      // and block streaming
      return ["interactive", "blocks", "components"];
    },

    reactionGuidance(_params) {
      // Commune has full emoji reactions — agents can react freely
      return {
        level: "extensive",
        channelLabel: "Commune",
      };
    },
  },

  // ─── Status Adapter ──────────────────────────────────────────────

  status: {
    defaultRuntime: {
      accountId: "default",
      running: false,
      connected: false,
      configured: false,
    },

    buildAccountSnapshot(params): ChannelAccountSnapshot {
      const { account, runtime } = params;
      return {
        accountId: account.accountId,
        name: account.name,
        enabled: account.enabled,
        configured: !!account.token,
        baseUrl: account.baseUrl,
        running: runtime?.running ?? false,
        connected: runtime?.connected ?? false,
        lastConnectedAt: runtime?.lastConnectedAt ?? null,
        lastStopAt: runtime?.lastStopAt ?? null,
        lastStartAt: runtime?.lastStartAt ?? null,
        lastError: runtime?.lastError ?? null,
        reconnectAttempts: runtime?.reconnectAttempts ?? 0,
      };
    },
  },
};
