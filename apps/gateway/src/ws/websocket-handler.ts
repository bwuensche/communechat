// WebSocket handler for Bun (F004b)

import type { ServerWebSocket } from 'bun';
import { verifyToken } from '../lib/jwt';
import { db, members } from '@commune/db';
import { eq } from 'drizzle-orm';
import {
  addConnection,
  removeConnection,
  type WSData,
} from './connection-manager';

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
} from './message-handlers';
import { removeUserFromAllTyping } from './typing-service';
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
} from './voice-handlers';
import {
  handlePresenceOnline,
  handlePresenceOffline,
  handlePresenceUpdate,
  handleActivityRecord,
  type PresenceUpdatePayload,
} from './presence-handlers';
import {
  handleReactionAdd,
  handleReactionRemove,
  type ReactionAddPayload,
  type ReactionRemovePayload,
} from './reaction-handlers';
import {
  handleThreadCreate,
  handleThreadReply,
  type ThreadCreatePayload,
  type ThreadReplyPayload,
} from './thread-handlers';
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
} from './dm-handlers';
import { removeUserFromAllDMTyping } from './dm-typing-service';

// Incoming WebSocket message types
interface WSMessage {
  type: string;
  [key: string]: unknown;
}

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
  return user?.username || 'unknown';
}

/**
 * WebSocket handler configuration for Bun
 */
export const websocketHandler = {
  /**
   * Called when a WebSocket connection is opened
   */
  async open(ws: ServerWebSocket<WSData>) {
    console.log(`WebSocket opened for user: ${ws.data?.userId || 'unknown'}`);

    if (!ws.data?.userId) {
      ws.close(4001, 'Not authenticated');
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
        type: 'connected',
        userId,
        serverCount: serverIds.length,
      })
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
          type: 'error',
          code: 'NOT_AUTHENTICATED',
          message: 'Not authenticated',
        })
      );
      return;
    }

    try {
      const data = JSON.parse(
        typeof message === 'string' ? message : message.toString()
      ) as WSMessage;

      // Record activity for presence idle detection (F008)
      // Fire and forget - don't await to avoid latency
      handleActivityRecord(userId).catch((err) =>
        console.error('Error recording activity:', err)
      );

      let response;

      switch (data.type) {
        case 'message:send':
          response = await handleMessageSend(
            userId,
            username,
            data as unknown as MessageSendPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'message:edit':
          response = await handleMessageEdit(
            userId,
            data as unknown as MessageEditPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'message:delete':
          response = await handleMessageDelete(
            userId,
            data as unknown as MessageDeletePayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'typing:start':
          await handleTypingStart(
            userId,
            username,
            data as unknown as TypingPayload
          );
          // No response needed for typing
          break;

        case 'typing:stop':
          await handleTypingStop(userId, data as unknown as TypingPayload);
          // No response needed for typing
          break;

        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;

        // Voice events (F006)
        case 'voice:join':
          response = await handleVoiceJoin(
            userId,
            data as unknown as VoiceJoinPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'voice:leave':
          response = await handleVoiceLeave(
            userId,
            data as unknown as VoiceLeavePayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'voice:mute':
          response = await handleVoiceMute(
            userId,
            data as unknown as VoiceMutePayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'voice:deafen':
          response = await handleVoiceDeafen(
            userId,
            data as unknown as VoiceDeafenPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'voice:state_update':
          response = await handleVoiceStateUpdate(
            userId,
            data as unknown as VoiceStateUpdatePayload
          );
          ws.send(JSON.stringify(response));
          break;

        // Screen share events (F007)
        case 'voice:screen_start':
          response = await handleScreenShareStart(
            userId,
            data as unknown as ScreenShareStartPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'voice:screen_stop':
          response = await handleScreenShareStop(
            userId,
            data as unknown as ScreenShareStopPayload
          );
          ws.send(JSON.stringify(response));
          break;

        // Presence events (F008)
        case 'presence:update':
          response = await handlePresenceUpdate(
            userId,
            data as unknown as PresenceUpdatePayload
          );
          ws.send(JSON.stringify(response));
          break;

        // Reaction events (F012)
        case 'reaction:add':
          response = await handleReactionAdd(
            userId,
            username,
            data as unknown as ReactionAddPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'reaction:remove':
          response = await handleReactionRemove(
            userId,
            data as unknown as ReactionRemovePayload
          );
          ws.send(JSON.stringify(response));
          break;

        // Thread events (F011)
        case 'thread:create':
          response = await handleThreadCreate(
            userId,
            username,
            data as unknown as ThreadCreatePayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'thread:reply':
          response = await handleThreadReply(
            userId,
            username,
            data as unknown as ThreadReplyPayload
          );
          ws.send(JSON.stringify(response));
          break;

        // DM events (F013)
        case 'dm:send':
          response = await handleDMSend(
            userId,
            username,
            data as unknown as DMSendPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'dm:edit':
          response = await handleDMEdit(
            userId,
            data as unknown as DMEditPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'dm:delete':
          response = await handleDMDelete(
            userId,
            data as unknown as DMDeletePayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'dm:typing':
          await handleDMTyping(
            userId,
            username,
            data as unknown as DMTypingPayload
          );
          // No response needed for typing
          break;

        case 'dm:reaction:add':
          response = await handleDMReactionAdd(
            userId,
            username,
            data as unknown as DMReactionAddPayload
          );
          ws.send(JSON.stringify(response));
          break;

        case 'dm:reaction:remove':
          response = await handleDMReactionRemove(
            userId,
            data as unknown as DMReactionRemovePayload
          );
          ws.send(JSON.stringify(response));
          break;

        default:
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'UNKNOWN_EVENT',
              message: `Unknown event type: ${data.type}`,
            })
          );
      }
    } catch (err) {
      console.error('Error processing WebSocket message:', err);
      ws.send(
        JSON.stringify({
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Failed to process message',
        })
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
export async function upgradeToWebSocket(
  request: Request
): Promise<WSData | null> {
  const url = new URL(request.url);
  const token = url.searchParams.get('token');

  if (!token) {
    return null;
  }

  // Verify token
  const result = await verifyToken(token);
  if (!result.ok) {
    return null;
  }

  // Ensure it's an access token
  if (result.value.type !== 'access') {
    return null;
  }

  const userId = result.value.userId;
  const username = await getUsername(userId);

  return { userId, username };
}
