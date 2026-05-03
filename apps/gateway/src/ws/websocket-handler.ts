/**
 * WebSocket handler for Bun (F004b).
 *
 * Implements the WebSocket lifecycle (open/message/close) for the gateway.
 * All incoming messages are validated via Zod schemas (ws-validation.ts), then
 * dispatched to domain-specific handlers. Success results are typically broadcast
 * via Redis pub/sub (not direct WS reply); only errors are sent back directly.
 *
 * Connection lifecycle:
 * 1. HTTP upgrade authenticated via cookie or API token (upgradeToWebSocket)
 * 2. On open: register connection, subscribe to servers, set presence online
 * 3. On message: validate with Zod, dispatch to handler, record activity
 * 4. On close: unregister, clear typing/voice state, set presence offline
 *
 * @module websocket-handler
 */

import type { ServerWebSocket } from "bun";
import { verifyToken } from "../platform/jwt";
import { AUDIENCES, isAccessTokenDenylisted } from "@commune/gateway-shared";
import { ACCESS_TOKEN_COOKIE } from "../platform/cookies";
import { verifyToken as verifyApiToken } from "../modules/tokens/service";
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
  handleEffectTrigger,
  type EffectTriggerPayload,
} from "./effect-handlers";
import { handleSoundPlay, type SoundPlayPayload } from "./soundboard-handlers";
import { handleComponentInteraction } from "./component-handlers";
import type { ComponentInteractionPayload } from "@commune/types";
// F063: Artifact edit lock heartbeat handler
import {
  handleArtifactHeartbeat,
  type ArtifactHeartbeatPayload,
} from "./handlers/artifact-heartbeat";
// F066: Whiteboard realtime handlers
import {
  handleWbSubscribe,
  handleWbUnsubscribe,
  handleWbOp,
  handleWbAwareness,
  handleWbSyncRequest,
  clearWhiteboardPermCacheForUser,
  type WbSubscribePayload,
  type WbUnsubscribePayload,
  type WbOpPayload,
  type WbAwarenessPayload,
  type WbSyncRequestPayload,
} from "./handlers/whiteboard-handlers";
import { validateWSMessage } from "./ws-validation";
import { withRequestCache } from "../platform/request-cache";
import { wsLog } from "../platform/logger";
import { applyRateLimit, markConnectionClosed } from "./rate-limiter";
import type { MetricsCounter } from "@commune/gateway-shared";

// Injected from index.ts to avoid circular dependency
let wsMessageCounter: MetricsCounter | null = null;

export function setWsMetricsCounter(counter: MetricsCounter): void {
  wsMessageCounter = counter;
}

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
 * Bun WebSocket handler configuration.
 *
 * Exports open/message/close handlers that Bun calls for each WebSocket lifecycle event.
 * The handler is registered with `Bun.serve({ websocket: websocketHandler })` in the
 * gateway's main entry point.
 */
export const websocketHandler = {
  /**
   * Called when a WebSocket connection is successfully opened (after HTTP upgrade).
   *
   * Performs the following setup:
   * 1. Validates the connection has authenticated user data (set during upgrade)
   * 2. Queries the user's server memberships from the database
   * 3. Registers the connection in the connection manager (subscribes to Redis pub/sub channels)
   * 4. Sets the user's presence to "online" and broadcasts to their servers
   * 5. Sends a "connected" welcome message with userId and server count
   *
   * Closes the connection with code 4001 if authentication data is missing.
   */
  /**
   * Idle timeout in seconds. Bun will close connections that receive no
   * messages (including pong frames) within this window. Combined with
   * sendPings: true, this provides transport-level keepalive.
   */
  idleTimeout: 60, // 60 seconds
  sendPings: true, // Bun sends automatic ping frames to keep connections alive

  async open(ws: ServerWebSocket<WSData>) {
    wsLog.info("WebSocket connection opened", { userId: ws.data?.userId });

    if (!ws.data?.userId) {
      ws.close(4001, "Not authenticated");
      return;
    }

    const { userId, username } = ws.data;

    // Get user's servers
    const serverIds = await getUserServerIds(userId);

    // Add connection to manager (ARCH-004b: may reject if at capacity)
    const accepted = await addConnection(userId, username, ws, serverIds);
    if (!accepted) {
      ws.close(4013, "Server at capacity");
      return;
    }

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
   * Called when a WebSocket message is received from the client.
   *
   * Processing pipeline:
   * 1. Verifies the connection is authenticated
   * 2. Enforces a 256KB max message size to prevent memory exhaustion
   * 3. Parses JSON and validates the message structure with Zod (ws-validation.ts)
   * 4. Records user activity for presence idle detection (fire-and-forget)
   * 5. Dispatches to the appropriate domain handler based on the `type` field
   *
   * For most events (messages, reactions, threads), success results are broadcast
   * via Redis pub/sub and only errors are sent back directly on the WebSocket.
   * For some events (voice, presence), the response is always sent directly.
   *
   * The switch statement is exhaustive over the ValidatedWSMessage discriminated union;
   * the default case should never be reached due to Zod validation.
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

    await withRequestCache(async () => {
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

        // F061: ping is a transport-level keepalive — respond immediately
        // without consuming any rate-limit bucket slot.
        if (data.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
          return;
        }

        // F061: per-connection rate limit. Soft bucket (20/s) for
        // typing/presence (and dm:typing) drops silently; hard bucket (10/s)
        // for writes emits an error frame, and 5 hard-bucket violations within
        // 30s close the connection with 1008.
        if (!applyRateLimit(ws, userId, data.type)) {
          return;
        }

        if (wsMessageCounter) {
          wsMessageCounter.inc({ type: data.type });
        }

        // Record activity for presence idle detection (F008)
        // Fire and forget - don't await to avoid latency
        handleActivityRecord(userId).catch((err) =>
          wsLog.error("Error recording activity", { error: err, userId }),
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

          // Voice events (F006)
          case "voice:join":
            response = await handleVoiceJoin(userId, data as VoiceJoinPayload);
            ws.send(JSON.stringify(response));
            break;

          case "voice:leave":
            response = await handleVoiceLeave(
              userId,
              data as VoiceLeavePayload,
            );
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

          // F063: Artifact edit lock heartbeat (fire-and-forget).
          // Success silently extends the Redis lock TTL; non-holder
          // heartbeats are silently dropped per spec I-003.
          case "artifact:heartbeat":
            await handleArtifactHeartbeat(
              userId,
              data as ArtifactHeartbeatPayload,
            );
            break;

          // F066: Whiteboard realtime events
          case "artifact:wb_subscribe":
            await handleWbSubscribe(ws, data as WbSubscribePayload);
            break;
          case "artifact:wb_unsubscribe":
            handleWbUnsubscribe(ws, data as WbUnsubscribePayload);
            break;
          case "artifact:wb_op":
            await handleWbOp(ws, data as WbOpPayload);
            break;
          case "artifact:wb_awareness":
            await handleWbAwareness(ws, data as WbAwarenessPayload);
            break;
          case "artifact:wb_sync_request":
            await handleWbSyncRequest(ws, data as WbSyncRequestPayload);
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
        wsLog.error("Error processing WebSocket message", {
          error: err,
          userId,
        });
        ws.send(
          JSON.stringify({
            type: "error",
            code: "INVALID_MESSAGE",
            message: "Failed to process message",
          }),
        );
      }
    });
  },

  /**
   * Called when the WebSocket connection is closed (client disconnect or server close).
   *
   * Performs cleanup in order:
   * 1. Removes the connection from the connection manager (unsubscribes Redis pub/sub)
   * 2. Removes the user from all channel typing indicators
   * 3. Removes the user from all DM typing indicators (F013)
   * 4. Disconnects the user from all voice channels (F006)
   * 5. Sets the user's presence to "offline" and broadcasts to their servers (F008)
   */
  async close(ws: ServerWebSocket<WSData>) {
    const userId = ws.data?.userId;

    // F061: mark the rate-limiter state as closed so any messages buffered
    // before the TCP FIN lands are silently dropped without growing the
    // violation counter.
    markConnectionClosed(ws);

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

      // F066: drop whiteboard permission cache for this user
      clearWhiteboardPermCacheForUser(userId);

      wsLog.info("WebSocket connection closed", { userId });
    }
  },
};

/**
 * Parses a Cookie header string into a key-value record.
 * Handles URL-encoded values and multi-value cookies (takes the first value).
 */
function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};

  const cookies: Record<string, string> = {};
  const pairs = cookieHeader.split(";");

  for (const pair of pairs) {
    const [name, ...rest] = pair.split("=");
    const trimmedName = name?.trim();
    const value = rest.join("=").trim();

    if (trimmedName && value) {
      // eslint-disable-next-line security/detect-object-injection -- writing to a locally constructed fresh object; trimmedName is a parsed cookie key
      cookies[trimmedName] = decodeURIComponent(value);
    }
  }

  return cookies;
}

/**
 * Authenticates an HTTP request for WebSocket upgrade.
 *
 * Supports two authentication methods (checked in order):
 * 1. **API token** (F045b): Bearer token with `cmc_` prefix in Authorization header.
 *    Must have the `ws:connect` scope.
 * 2. **Session cookie**: JWT access token from the `access_token` httpOnly cookie.
 *    Query parameter auth is intentionally not supported (tokens in URLs leak via
 *    browser history, server logs, proxy logs, and referer headers).
 *
 * @param request - The HTTP upgrade request
 * @returns WSData with userId and username if authenticated, null otherwise
 */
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
  // eslint-disable-next-line security/detect-object-injection -- ACCESS_TOKEN_COOKIE is a module-level constant, not user input
  const token = cookies[ACCESS_TOKEN_COOKIE];

  // Query parameter auth removed for security - tokens in URLs are logged
  // in browser history, server logs, proxy logs, and referer headers

  if (!token) {
    return null;
  }

  // Verify token — pin audience to main-gateway so admin-audience tokens
  // cannot open a public-WS connection even if stolen.
  const result = await verifyToken(token, {
    expectedAudience: AUDIENCES.main,
  });
  if (!result.ok) {
    return null;
  }

  // Ensure it's an access token
  if (result.value.type !== "access") {
    return null;
  }

  // Emergency revocation (JWT-HARDEN-005): denylist check at connect time.
  // Already-open WS sessions survive revocation until the next reconnect —
  // acceptable since the access token itself expires ≤15m later.
  if (await isAccessTokenDenylisted(result.value.jti)) {
    return null;
  }

  const userId = result.value.userId;
  const username = await getUsername(userId);

  return { userId, username };
}
