/**
 * Inbound WebSocket event normalization and policy filtering.
 */
import type {
  PluginAPI,
  InboundMessage,
  OpenClawConfig,
  ArtifactEvent,
  ArtifactLockAcquiredEvent,
  ArtifactLockReleasedEvent,
  ArtifactUpdatedEvent,
} from "./types/plugin-sdk.js";
import {
  getChannelConfig,
  checkServerPolicy,
  checkDmPolicy,
  type CommuneChannelConfig,
} from "./config.js";
import { parseCommuneAcpBindings, resolveAcpBinding } from "./acp.js";
import { validateUrl } from "./runtime.js";

// ─── Runtime Type Guards ─────────────────────────────────────────────

function asString(val: unknown): string {
  return typeof val === "string" ? val : String(val ?? "");
}

function asBool(val: unknown): boolean {
  return val === true;
}

// ─── WS Event Types ─────────────────────────────────────────────────

interface WsEvent {
  type: string;
  [key: string]: unknown;
}

interface WsMessageEvent extends WsEvent {
  message?: {
    id: string;
    channelId: string;
    serverId?: string;
    threadId?: string;
    authorId: string;
    authorName?: string;
    author?: { username?: string; displayName?: string };
    content: string;
    createdAt?: string;
    attachments?: Array<{
      id: string;
      filename: string;
      contentType: string;
      size: number;
      url: string;
    }>;
    nonce?: string;
    replyTo?: string;
  };
  // Some events put fields at the top level
  id?: string;
  channelId?: string;
  serverId?: string;
  threadId?: string;
  authorId?: string;
  content?: string;
  conversationId?: string;
  userId?: string;
  mentionsAgent?: boolean;
  // Reaction event fields
  messageId?: string;
  emoji?: string;
}

// ─── F063 artifact event normalization ──────────────────────────────

/**
 * If the given raw WS event is an F063 artifact event, return the typed
 * variant. Returns `null` for anything else (including message events,
 * which are handled by `normalizeWsEvent`).
 *
 * Artifact events are dispatched through a separate channel — the
 * module-level bus in `artifact-events.ts` — because they don't fit the
 * `InboundMessage` contract and don't need to flow through the channel
 * adapter's onMessage callback.
 */
export function tryNormalizeArtifactEvent(
  event: WsEvent,
): ArtifactEvent | null {
  switch (event.type) {
    case "artifact:lock_acquired": {
      const artifactId = asString(event.artifactId);
      const editorId = asString(event.editorId);
      const acquiredAt = asString(event.acquiredAt);
      const pttl =
        typeof event.pttl === "number" ? event.pttl : Number(event.pttl ?? 0);
      if (!artifactId || !editorId || !acquiredAt) return null;
      const normalized: ArtifactLockAcquiredEvent = {
        type: "artifact:lock_acquired",
        artifactId,
        serverId:
          typeof event.serverId === "string" ? event.serverId : undefined,
        channelId:
          typeof event.channelId === "string"
            ? event.channelId
            : event.channelId === null
              ? null
              : undefined,
        editorId,
        acquiredAt,
        pttl: Number.isFinite(pttl) ? pttl : 0,
      };
      return normalized;
    }
    case "artifact:lock_released": {
      const artifactId = asString(event.artifactId);
      const editorId = asString(event.editorId);
      if (!artifactId) return null;
      const normalized: ArtifactLockReleasedEvent = {
        type: "artifact:lock_released",
        artifactId,
        serverId:
          typeof event.serverId === "string" ? event.serverId : undefined,
        channelId:
          typeof event.channelId === "string"
            ? event.channelId
            : event.channelId === null
              ? null
              : undefined,
        editorId,
      };
      return normalized;
    }
    case "artifact:updated": {
      const artifactId = asString(event.artifactId);
      const updatedAt = asString(event.updatedAt);
      const editorId = asString(event.editorId);
      const versionNumber =
        typeof event.versionNumber === "number"
          ? event.versionNumber
          : Number(event.versionNumber ?? 0);
      if (!artifactId || !updatedAt || !Number.isFinite(versionNumber)) {
        return null;
      }
      const normalized: ArtifactUpdatedEvent = {
        type: "artifact:updated",
        artifactId,
        serverId:
          typeof event.serverId === "string" ? event.serverId : undefined,
        channelId:
          typeof event.channelId === "string"
            ? event.channelId
            : event.channelId === null
              ? null
              : undefined,
        versionNumber,
        updatedAt,
        editorId,
        contentChanged: event.contentChanged === true,
      };
      return normalized;
    }
    default:
      return null;
  }
}

// ─── Normalization ──────────────────────────────────────────────────

/**
 * Normalize a raw WS event into an InboundMessage.
 * Returns null if the event type is unrecognized or should be filtered.
 */
export function normalizeWsEvent(
  event: WsEvent,
  api: PluginAPI,
): InboundMessage | null {
  const msg = extractMessage(event);
  if (!msg) return null;

  // Check policies
  if (!shouldProcess(api, msg)) {
    return null;
  }

  return msg;
}

function extractMessage(event: WsEvent): InboundMessage | null {
  switch (event.type) {
    case "message:new":
      return extractChannelMessage(event as WsMessageEvent, false);

    case "message:updated":
      return extractChannelMessage(event as WsMessageEvent, true);

    case "message:deleted":
      return extractDeletedMessage(event as WsMessageEvent);

    case "dm:message:new":
      return extractDmMessage(event as WsMessageEvent);

    case "thread:created":
    case "thread:reply":
      return extractThreadMessage(event as WsMessageEvent);

    case "reaction:added":
    case "reaction:removed":
      return extractReactionEvent(
        event as WsMessageEvent,
        event.type === "reaction:added",
      );

    case "component:interaction":
      return extractComponentInteraction(event as WsMessageEvent);

    default:
      return null;
  }
}

// TODO: _isEdit should set an `isEdit` flag on InboundMessage once the type supports it
function extractChannelMessage(
  event: WsMessageEvent,
  _isEdit: boolean,
): InboundMessage | null {
  const m = event.message ?? event;
  const id = asString(m.id);
  const channelId = asString(m.channelId);
  if (!id || !channelId) return null;

  const author = (event.message?.author ?? {}) as Record<string, string>;

  return {
    id,
    channelId,
    serverId: typeof m.serverId === "string" ? m.serverId : undefined,
    authorId: asString(m.authorId),
    authorName:
      (typeof m.authorName === "string" ? m.authorName : null) ??
      author.displayName ??
      author.username ??
      "unknown",
    content: asString(m.content),
    timestamp:
      (typeof m.createdAt === "string" ? m.createdAt : null) ??
      (typeof event.timestamp === "string" ? event.timestamp : null) ??
      new Date().toISOString(),
    isDM: false,
    isThread: false,
    mentionsAgent: asBool(event.mentionsAgent),
    attachments: normalizeAttachments(event.message?.attachments),
    nonce: typeof m.nonce === "string" ? m.nonce : undefined,
    replyTo: typeof m.replyTo === "string" ? m.replyTo : undefined,
  };
}

function extractDeletedMessage(event: WsMessageEvent): InboundMessage | null {
  const m = event.message ?? event;
  const id = asString(m.id ?? event.id);
  if (!id) return null;

  return {
    id,
    channelId: asString(m.channelId ?? event.channelId),
    serverId: typeof m.serverId === "string" ? m.serverId : undefined,
    authorId: asString(m.authorId),
    authorName: "",
    content: "",
    timestamp: new Date().toISOString(),
    isDM: false,
    isThread: false,
    mentionsAgent: false,
  };
}

function extractDmMessage(event: WsMessageEvent): InboundMessage | null {
  const m = event.message ?? event;
  const id = asString(m.id);
  if (!id) return null;

  const author = (event.message?.author ?? {}) as Record<string, string>;

  return {
    id,
    channelId:
      (typeof m.channelId === "string" ? m.channelId : null) ??
      (typeof event.conversationId === "string"
        ? event.conversationId
        : null) ??
      "",
    authorId: asString(m.authorId ?? event.userId),
    authorName:
      (typeof m.authorName === "string" ? m.authorName : null) ??
      author.displayName ??
      author.username ??
      "unknown",
    content: asString(m.content),
    timestamp:
      (typeof m.createdAt === "string" ? m.createdAt : null) ??
      new Date().toISOString(),
    isDM: true,
    isThread: false,
    mentionsAgent: true, // DMs always mention the agent
    attachments: normalizeAttachments(event.message?.attachments),
    nonce: typeof m.nonce === "string" ? m.nonce : undefined,
  };
}

function extractThreadMessage(event: WsMessageEvent): InboundMessage | null {
  const m = event.message ?? event;
  const id = asString(m.id);
  if (!id) return null;

  const author = (event.message?.author ?? {}) as Record<string, string>;

  return {
    id,
    channelId: asString(m.channelId),
    serverId: typeof m.serverId === "string" ? m.serverId : undefined,
    threadId: asString(m.threadId ?? event.threadId),
    authorId: asString(m.authorId),
    authorName:
      (typeof m.authorName === "string" ? m.authorName : null) ??
      author.displayName ??
      author.username ??
      "unknown",
    content: asString(m.content),
    timestamp:
      (typeof m.createdAt === "string" ? m.createdAt : null) ??
      new Date().toISOString(),
    isDM: false,
    isThread: true,
    mentionsAgent: asBool(event.mentionsAgent),
    attachments: normalizeAttachments(event.message?.attachments),
    nonce: typeof m.nonce === "string" ? m.nonce : undefined,
  };
}

function extractReactionEvent(
  event: WsMessageEvent,
  isAdd: boolean,
): InboundMessage | null {
  const messageId = asString(event.messageId ?? event.id);
  const channelId = asString(event.channelId);
  if (!messageId || !channelId) return null;

  const emoji = asString(event.emoji);

  return {
    id: messageId,
    channelId,
    serverId: typeof event.serverId === "string" ? event.serverId : undefined,
    authorId: asString(event.userId ?? event.authorId),
    authorName: "",
    content: emoji,
    timestamp: new Date().toISOString(),
    isDM: false,
    isThread: false,
    mentionsAgent: false,
    isReaction: true,
    reactionAdded: isAdd,
  };
}

function extractComponentInteraction(
  event: WsMessageEvent,
): InboundMessage | null {
  const messageId = asString(event.messageId);
  const channelId = asString(event.channelId);
  const action = asString((event as Record<string, unknown>).action);
  if (!messageId || !channelId || !action) return null;

  const kind = asString((event as Record<string, unknown>).kind) as
    | "button"
    | "select"
    | "modal-submit"
    | "text-input"
    | "checkbox"
    | "button-group";
  const values = Array.isArray((event as Record<string, unknown>).values)
    ? ((event as Record<string, unknown>).values as string[])
    : undefined;
  const fields =
    typeof (event as Record<string, unknown>).fields === "object" &&
    (event as Record<string, unknown>).fields !== null
      ? ((event as Record<string, unknown>).fields as Record<string, string>)
      : undefined;

  return {
    id: messageId,
    channelId,
    serverId: typeof event.serverId === "string" ? event.serverId : undefined,
    authorId: asString(event.userId),
    authorName: asString((event as Record<string, unknown>).username),
    content: action,
    timestamp: new Date().toISOString(),
    isDM: false,
    isThread: false,
    mentionsAgent:
      typeof (event as Record<string, unknown>).messageAuthorId === "string", // Only bypass mention check when gateway provides validated messageAuthorId
    isComponentInteraction: true,
    interactionAction: action,
    interactionKind: kind,
    interactionValues: values,
    interactionFields: fields,
    interactionMessageId: messageId,
  };
}

function normalizeAttachments(
  raw?: Array<{
    id: string;
    filename: string;
    contentType: string;
    size: number;
    url: string;
  }>,
) {
  if (!raw?.length) return undefined;
  return raw
    .filter((a) => {
      try {
        validateUrl(a.url);
        return true;
      } catch {
        return false;
      }
    })
    .map((a) => ({
      id: a.id,
      filename: a.filename,
      contentType: a.contentType,
      size: a.size,
      url: a.url,
    }));
}

// ─── Policy Checks ──────────────────────────────────────────────────

/**
 * Determine whether an inbound message should be processed,
 * based on server/channel/DM policy, mention requirements,
 * and ACP binding status.
 *
 * @param accountId — The Commune account ID processing this message.
 *   Defaults to "default" for backward compatibility.
 */
export function shouldProcess(
  api: PluginAPI,
  msg: InboundMessage,
  accountId: string = "default",
): boolean {
  const config = getChannelConfig(api);

  // DM messages: check DM policy (ACP-bound DMs still need DM policy pass)
  if (msg.isDM) {
    return checkDmPolicy(config, msg.authorId);
  }

  // Server/channel messages: check server policy
  if (msg.serverId) {
    if (!checkServerPolicy(config, msg.serverId, msg.channelId, msg.authorId)) {
      return false;
    }

    // ACP-bound conversations bypass requireMention
    const bindings = parseCommuneAcpBindings(api.config);
    if (bindings.length > 0) {
      const kind: "channel" | "dm" | "thread" =
        msg.isThread && msg.threadId ? "thread" : "channel";
      const conversationId =
        msg.isThread && msg.threadId ? msg.threadId : msg.channelId;
      const result = resolveAcpBinding(
        bindings,
        accountId,
        conversationId,
        kind,
      );
      if (result.bound) {
        return true;
      }
    }

    // Check requireMention for the server
    const serverEntry = config.servers[msg.serverId];
    if (serverEntry?.requireMention && !msg.mentionsAgent) {
      return false;
    }
  }

  return true;
}

// ─── Session Keys ───────────────────────────────────────────────────

/**
 * Generate a deterministic session key for a message.
 * Used by the OpenClaw session manager to route conversations.
 *
 * When `cfg` is provided, ACP bindings are checked first. If the conversation
 * is ACP-bound, the ACP session key is returned instead of the standard key.
 *
 * @param accountId — The Commune account ID. Defaults to "default".
 *
 * Format (standard): agent:{agentId}:commune:{scope}:{id}
 * Format (ACP):      agent:{agentId}:acp:binding:commune:{accountId}:{hash16}
 */
export function sessionKeyFor(
  msg: InboundMessage,
  agentId: string,
  cfg?: OpenClawConfig,
  accountId: string = "default",
): string {
  // Check ACP binding first (if config available)
  if (cfg) {
    const bindings = parseCommuneAcpBindings(cfg);
    if (bindings.length > 0) {
      const kind: "channel" | "dm" | "thread" = msg.isDM
        ? "dm"
        : msg.isThread && msg.threadId
          ? "thread"
          : "channel";
      const conversationId = msg.isDM
        ? msg.authorId
        : msg.isThread && msg.threadId
          ? msg.threadId
          : msg.channelId;
      const result = resolveAcpBinding(
        bindings,
        accountId,
        conversationId,
        kind,
      );
      if (result.bound) {
        return result.sessionKey;
      }
    }
  }

  // Standard session key — encode variable parts to prevent colon-injection
  if (msg.isDM) {
    return `agent:${agentId}:commune:dm:${encodeURIComponent(msg.authorId)}`;
  }
  if (msg.isThread && msg.threadId) {
    return `agent:${agentId}:commune:thread:${encodeURIComponent(msg.threadId)}`;
  }
  return `agent:${agentId}:commune:channel:${encodeURIComponent(msg.channelId)}`;
}
