/**
 * Inbound WebSocket event normalization and policy filtering.
 */
import type { PluginAPI, InboundMessage } from "./types/plugin-sdk.js";
import {
  getChannelConfig,
  checkServerPolicy,
  checkDmPolicy,
  type CommuneChannelConfig,
} from "./config.js";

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

    default:
      return null;
  }
}

function extractChannelMessage(
  event: WsMessageEvent,
  _isEdit: boolean,
): InboundMessage | null {
  const m = event.message ?? event;
  const id = (m.id ?? "") as string;
  const channelId = (m.channelId ?? "") as string;
  if (!id || !channelId) return null;

  const author = (event.message?.author ?? {}) as Record<string, string>;

  return {
    id,
    channelId,
    serverId: (m.serverId as string) ?? undefined,
    authorId: (m.authorId ?? "") as string,
    authorName:
      (m.authorName as string) ??
      author.displayName ??
      author.username ??
      "unknown",
    content: (m.content ?? "") as string,
    timestamp:
      (m.createdAt as string) ??
      (event.timestamp as string) ??
      new Date().toISOString(),
    isDM: false,
    isThread: false,
    mentionsAgent: (event.mentionsAgent as boolean) ?? false,
    attachments: normalizeAttachments(event.message?.attachments),
    nonce: (m.nonce as string) ?? undefined,
    replyTo: (m.replyTo as string) ?? undefined,
  };
}

function extractDeletedMessage(event: WsMessageEvent): InboundMessage | null {
  const m = event.message ?? event;
  const id = (m.id ?? event.id ?? "") as string;
  if (!id) return null;

  return {
    id,
    channelId: (m.channelId ?? event.channelId ?? "") as string,
    serverId: (m.serverId as string) ?? undefined,
    authorId: (m.authorId ?? "") as string,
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
  const id = (m.id ?? "") as string;
  if (!id) return null;

  const author = (event.message?.author ?? {}) as Record<string, string>;

  return {
    id,
    channelId:
      (m.channelId as string) ?? (event.conversationId as string) ?? "",
    authorId: (m.authorId ?? event.userId ?? "") as string,
    authorName:
      (m.authorName as string) ??
      author.displayName ??
      author.username ??
      "unknown",
    content: (m.content ?? "") as string,
    timestamp: (m.createdAt as string) ?? new Date().toISOString(),
    isDM: true,
    isThread: false,
    mentionsAgent: true, // DMs always mention the agent
    attachments: normalizeAttachments(event.message?.attachments),
    nonce: (m.nonce as string) ?? undefined,
  };
}

function extractThreadMessage(event: WsMessageEvent): InboundMessage | null {
  const m = event.message ?? event;
  const id = (m.id ?? "") as string;
  if (!id) return null;

  const author = (event.message?.author ?? {}) as Record<string, string>;

  return {
    id,
    channelId: (m.channelId ?? "") as string,
    serverId: (m.serverId as string) ?? undefined,
    threadId: (m.threadId ?? event.threadId ?? "") as string,
    authorId: (m.authorId ?? "") as string,
    authorName:
      (m.authorName as string) ??
      author.displayName ??
      author.username ??
      "unknown",
    content: (m.content ?? "") as string,
    timestamp: (m.createdAt as string) ?? new Date().toISOString(),
    isDM: false,
    isThread: true,
    mentionsAgent: (event.mentionsAgent as boolean) ?? false,
    attachments: normalizeAttachments(event.message?.attachments),
    nonce: (m.nonce as string) ?? undefined,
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
  return raw.map((a) => ({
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
 * based on server/channel/DM policy and mention requirements.
 */
export function shouldProcess(api: PluginAPI, msg: InboundMessage): boolean {
  const config = getChannelConfig(api);

  // DM messages: check DM policy
  if (msg.isDM) {
    return checkDmPolicy(config, msg.authorId);
  }

  // Server/channel messages: check server policy
  if (msg.serverId) {
    if (!checkServerPolicy(config, msg.serverId, msg.channelId, msg.authorId)) {
      return false;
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
 */
export function sessionKeyFor(msg: InboundMessage, agentId: string): string {
  if (msg.isDM) {
    return `commune:dm:${msg.authorId}:${agentId}`;
  }
  if (msg.isThread && msg.threadId) {
    return `commune:thread:${msg.threadId}:${agentId}`;
  }
  if (msg.serverId) {
    return `commune:channel:${msg.serverId}:${msg.channelId}:${agentId}`;
  }
  return `commune:channel:${msg.channelId}:${agentId}`;
}

// ─── Handler Registration (used by channel.ts import) ───────────────

/**
 * Register inbound event handlers. This is a no-op in the current architecture
 * since channel.ts wires the onMessage callback through connectGateway directly.
 * Exported for API compatibility.
 */
export function registerInboundHandlers(
  _api: PluginAPI,
  _onMessage: (msg: InboundMessage) => void,
): void {
  // Handlers are registered via connectGateway's onMessage callback.
  // This function exists for forward compatibility.
}
