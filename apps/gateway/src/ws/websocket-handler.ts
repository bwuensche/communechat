// WebSocket handler for Bun (F004b)

import type { ServerWebSocket } from "bun";
import { verifyToken } from "../lib/jwt";
import { verifyToken as verifyApiToken } from "../services/token-service";
import { db, members } from "@commune/db";
import { eq } from "drizzle-orm";
import {
  addConnection,
  removeConnection,
  type WSData,
} from "./connection-manager";

// Re-export WSData for use in index.ts
export type { WSData };
import {
  handleMessageSend,
  handleMessageEdit,
  handleMessageDelete,
  handleTypingStart,
  handleTypingStop,
  type MessageSendPayload,
  type MessageEditPayload,
  type MessageDeletePayload,
  type TypingPayload,
} from "./message-handlers";
import { removeUserFromAllTyping } from "./typing-service";
import {
  handleVoiceJoin,
  handleVoiceLeave,
  handleVoiceMute,
  handleVoiceDeafen,
  handleVoiceStateUpdate,
  handleVoiceDisconnect,
  handleScreenShareStart,
  handleScreenShareStop,
  type VoiceJoinPayload,
  type VoiceLeavePayload,
  type VoiceMutePayload,
  type VoiceDeafenPayload,
  type VoiceStateUpdatePayload,
  type ScreenShareStartPayload,
  type ScreenShareStopPayload,
} from "./voice-handlers";
import {
  handlePresenceOnline,
  handlePresenceOffline,
  handlePresenceUpdate,
  handleActivityRecord,
  type PresenceUpdatePayload,
} from "./presence-handlers";
import {
  handleReactionAdd,
  handleReactionRemove,
  type ReactionAddPayload,
  type ReactionRemovePayload,
} from "./reaction-handlers";
import {
  handleMessagePin,
  handleMessageUnpin,
  type MessagePinPayload,
  type MessageUnpinPayload,
} from "./pin-handlers";
import {
  handleThreadCreate,
  handleThreadReply,
  type ThreadCreatePayload,
  type ThreadReplyPayload,
} from "./thread-handlers";
import {
  handleDMSend,
  handleDMEdit,
  handleDMDelete,
  handleDMTyping,
  handleDMReactionAdd,
  handleDMReactionRemove,
  type DMSendPayload,
  type DMEditPayload,
  type DMDeletePayload,
  type DMTypingPayload,
  type DMReactionAddPayload,
  type DMReactionRemovePayload,
} from "./dm-handlers";
import { removeUserFromAllDMTyping } from "./dm-typing-service";
import {
  handleStreamStart,
  handleStreamEnd,
  handleStreamJoin,
  handleStreamLeave,
  handleStreamChat,
  type StreamStartPayload,
  type StreamEndPayload,
  type StreamJoinPayload,
  type StreamLeavePayload,
  type StreamChatPayload,
} from "./stream-handlers";
import {
  handleEffectTrigger,
  type EffectTriggerPayload,
} from "./effect-handlers";
import { handleSoundPlay, type SoundPlayPayload } from "./soundboard-handlers";
import { handleComponentInteraction } from "./component-handlers";
import type { ComponentInteractionPayload } from "@commune/types";
import { validateWSMessage } from "./ws-validation";

// Maximum message size to prevent memory exhaustion
const MAX_MESSAGE_SIZE = 256 * 1024; // 256KB

/**
 * Get all server IDs for a user
 */
async function getUserServerIds(userId: string): Promise<string[]> {
  const memberRecords = await db
    .select({ serverId: members.serverId })
    .from(members)
    .where(eq(members.userId, userId));

  return memberRecords.map((m) => m.serverId);
}

/**
 * Get username for a user
 */
async function getUsername(userId: string): Promise<string> {
  const user = await db.query.users.findFirst({
    where: (users, { eq }) => eq(users.id, userId),
  });
  return user?.username || "unknown";
}

/**
 * WebSocket handler configuration for Bun
 */
export const websocketHandler = {
  /**
   * Called when a WebSocket connection is opened
   */
  async open(ws: ServerWebSocket<WSData>) {
    console.log(`WebSocket opened for user: ${ws.data?.userId || "unknown"}`);

    if (!ws.data?.userId) {
      ws.close(4001, "Not authenticated");
      return;
    }

    const { userId, username } = ws.data;

    // Get user's servers
    const serverIds = await getUserServerIds(userId);

    // Add connection to manager
    await addConnection(userId, username, ws, serverIds);

    // Set user as online (F008)
    await handlePresenceOnline(userId);

    // Send welcome message
    ws.send(
      JSON.stringify({
        type: "connected",
        userId,
        serverCount: serverIds.length,
      }),
    );
  },

  /**
   * Called when a message is received
   */
  async message(ws: ServerWebSocket<WSData>, message: string | Buffer) {
    const userId = ws.data?.userId;
    const username = ws.data?.username;

    if (!userId || !username) {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "NOT_AUTHENTICATED",
          message: "Not authenticated",
        }),
      );
      return;
    }

    // Security: Check message size to prevent memory exhaustion
    const messageStr =
      typeof message === "string" ? message : message.toString();
    if (messageStr.length > MAX_MESSAGE_SIZE) {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "MESSAGE_TOO_LARGE",
          message: "Message exceeds maximum size",
        }),
      );
      return;
    }

    try {
      const rawData = JSON.parse(messageStr);

      // Security: Validate message structure with Zod
      const validation = validateWSMessage(rawData);
      if (!validation.ok) {
        ws.send(
          JSON.stringify({
            type: "error",
            code: "VALIDATION_ERROR",
            message: validation.error,
          }),
        );
        return;
      }

      const data = validation.value;

      // Record activity for presence idle detection (F008)
      // Fire and forget - don't await to avoid latency
      handleActivityRecord(userId).catch((err) =>
        console.error("Error recording activity:", err),
      );

      let response;

      switch (data.type) {
        case "message:send":
          response = await handleMessageSend(
            userId,
            username,
            data as MessageSendPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        case "message:edit":
          response = await handleMessageEdit(
            userId,
            data as MessageEditPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        case "message:delete":
          response = await handleMessageDelete(
            userId,
            data as MessageDeletePayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        case "typing:start":
          await handleTypingStart(userId, username, data as TypingPayload);
          // No response needed for typing
          break;

        case "typing:stop":
          await handleTypingStop(userId, data as TypingPayload);
          // No response needed for typing
          break;

        case "ping":
          ws.send(JSON.stringify({ type: "pong" }));
          break;

        // Voice events (F006)
        case "voice:join":
          response = await handleVoiceJoin(userId, data as VoiceJoinPayload);
          ws.send(JSON.stringify(response));
          break;

        case "voice:leave":
          response = await handleVoiceLeave(userId, data as VoiceLeavePayload);
          ws.send(JSON.stringify(response));
          break;

        case "voice:mute":
          response = await handleVoiceMute(userId, data as VoiceMutePayload);
          ws.send(JSON.stringify(response));
          break;

        case "voice:deafen":
          response = await handleVoiceDeafen(
            userId,
            data as VoiceDeafenPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        case "voice:state_update":
          response = await handleVoiceStateUpdate(
            userId,
            data as VoiceStateUpdatePayload,
          );
          ws.send(JSON.stringify(response));
          break;

        // Screen share events (F007)
        case "voice:screen_start":
          response = await handleScreenShareStart(
            userId,
            data as ScreenShareStartPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        case "voice:screen_stop":
          response = await handleScreenShareStop(
            userId,
            data as ScreenShareStopPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        // Presence events (F008)
        case "presence:update":
          response = await handlePresenceUpdate(
            userId,
            data as PresenceUpdatePayload,
          );
          ws.send(JSON.stringify(response));
          break;

        // Reaction events (F012)
        case "reaction:add":
          response = await handleReactionAdd(
            userId,
            username,
            data as ReactionAddPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        case "reaction:remove":
          response = await handleReactionRemove(
            userId,
            data as ReactionRemovePayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        // Pin events (F016)
        case "message:pin":
          response = await handleMessagePin(
            userId,
            username,
            data as MessagePinPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        case "message:unpin":
          response = await handleMessageUnpin(
            userId,
            data as MessageUnpinPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        // Thread events (F011)
        case "thread:create":
          response = await handleThreadCreate(
            userId,
            username,
            data as ThreadCreatePayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        case "thread:reply":
          response = await handleThreadReply(
            userId,
            username,
            data as ThreadReplyPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        // DM events (F013)
        case "dm:send":
          response = await handleDMSend(
            userId,
            username,
            data as DMSendPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast to dm:user:{userId}
          break;

        case "dm:edit":
          response = await handleDMEdit(userId, data as DMEditPayload);
          ws.send(JSON.stringify(response));
          break;

        case "dm:delete":
          response = await handleDMDelete(userId, data as DMDeletePayload);
          ws.send(JSON.stringify(response));
          break;

        case "dm:typing":
          await handleDMTyping(userId, username, data as DMTypingPayload);
          // No response needed for typing
          break;

        case "dm:reaction:add":
          response = await handleDMReactionAdd(
            userId,
            username,
            data as DMReactionAddPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        case "dm:reaction:remove":
          response = await handleDMReactionRemove(
            userId,
            data as DMReactionRemovePayload,
          );
          ws.send(JSON.stringify(response));
          break;

        // Stream events (F014)
        case "stream:start":
          response = await handleStreamStart(
            userId,
            data as StreamStartPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        case "stream:end":
          response = await handleStreamEnd(userId, data as StreamEndPayload);
          ws.send(JSON.stringify(response));
          break;

        case "stream:join":
          response = await handleStreamJoin(userId, data as StreamJoinPayload);
          ws.send(JSON.stringify(response));
          break;

        case "stream:leave":
          response = await handleStreamLeave(
            userId,
            data as StreamLeavePayload,
          );
          ws.send(JSON.stringify(response));
          break;

        case "stream:chat":
          response = await handleStreamChat(userId, data as StreamChatPayload);
          ws.send(JSON.stringify(response));
          break;

        // Visual effects events (F028)
        case "effect:trigger":
          response = await handleEffectTrigger(
            userId,
            username,
            data as EffectTriggerPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        // Soundboard events (F027 - broadcasting)
        case "sound:play":
          response = await handleSoundPlay(
            userId,
            username,
            data as SoundPlayPayload,
          );
          ws.send(JSON.stringify(response));
          break;

        // Component interaction events (GenUI)
        case "component:interaction":
          response = await handleComponentInteraction(
            userId,
            username,
            data as ComponentInteractionPayload,
          );
          if (response.type === "error") {
            ws.send(JSON.stringify(response));
          }
          // Success: event arrives via Redis pub/sub broadcast
          break;

        // Note: default case should never be reached due to Zod validation
        // but TypeScript needs it for exhaustiveness
        default: {
          // This should never happen as the message was validated
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const _exhaustive: never = data;
          ws.send(
            JSON.stringify({
              type: "error",
              code: "UNKNOWN_EVENT",
              message: "Unknown event type",
            }),
          );
        }
      }
    } catch (err) {
      console.error("Error processing WebSocket message:", err);
      ws.send(
        JSON.stringify({
          type: "error",
          code: "INVALID_MESSAGE",
          message: "Failed to process message",
        }),
      );
    }
  },

  /**
   * Called when the WebSocket connection is closed
   */
  async close(ws: ServerWebSocket<WSData>) {
    const userId = ws.data?.userId;

    if (userId) {
      // Remove from connection manager
      await removeConnection(userId);

      // Remove from all typing indicators
      await removeUserFromAllTyping(userId);

      // Remove from all DM typing indicators (F013)
      await removeUserFromAllDMTyping(userId);

      // Remove from all voice channels (F006)
      await handleVoiceDisconnect(userId);

      // Set user as offline (F008)
      await handlePresenceOffline(userId);

      console.log(`WebSocket closed for user: ${userId}`);
    }
  },
};

/**
 * Upgrade HTTP request to WebSocket
 * Returns the WSData if authentication succeeds, null otherwise
 */
// Parse cookies from request header
function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};

  const cookies: Record<string, string> = {};
  const pairs = cookieHeader.split(";");

  for (const pair of pairs) {
    const [name, ...rest] = pair.split("=");
    const trimmedName = name?.trim();
    const value = rest.join("=").trim();

    if (trimmedName && value) {
      cookies[trimmedName] = decodeURIComponent(value);
    }
  }

  return cookies;
}

export async function upgradeToWebSocket(
  request: Request,
): Promise<WSData | null> {
  // F045b: Check for API token auth (cmc_ prefix)
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer cmc_")) {
    const rawToken = authHeader.slice(7);
    const tokenResult = await verifyApiToken(rawToken);
    if (tokenResult.ok) {
      // Check ws:connect scope
      if (!tokenResult.value.scopes.includes("ws:connect")) {
        return null;
      }
      const username = await getUsername(tokenResult.value.userId);
      return { userId: tokenResult.value.userId, username };
    }
    return null;
  }

  // Get token from httpOnly cookie only (secure - tokens should never be in URLs)
  const cookieHeader = request.headers.get("cookie");
  const cookies = parseCookies(cookieHeader);
  const token = cookies["access_token"];

  // Query parameter auth removed for security - tokens in URLs are logged
  // in browser history, server logs, proxy logs, and referer headers

  if (!token) {
    return null;
  }

  // Verify token
  const result = await verifyToken(token);
  if (!result.ok) {
    return null;
  }

  // Ensure it's an access token
  if (result.value.type !== "access") {
    return null;
  }

  const userId = result.value.userId;
  const username = await getUsername(userId);

  return { userId, username };
}
