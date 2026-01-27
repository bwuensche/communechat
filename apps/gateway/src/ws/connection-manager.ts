// WebSocket connection manager (F004b)
// Tracks connected users and their server subscriptions

import type { ServerWebSocket } from "bun";
import type { GameEvent } from "@commune/types";
import {
  subscribeToServer,
  subscribeToUserDM,
  subscribeToGameEvents,
  type RedisMessageEvent,
  type DMEvent,
} from "../lib/pubsub";

// WebSocket data attached to each connection
export interface WSData {
  userId: string;
  username: string;
}

// User connection info
interface UserConnection {
  ws: ServerWebSocket<WSData>;
  userId: string;
  username: string;
  serverIds: Set<string>;
  dmUnsubscribe?: () => void; // DM channel unsubscribe function (F013)
}

// Map: userId -> connection
const connections = new Map<string, UserConnection>();

// Map: serverId -> Set of userIds
const serverUsers = new Map<string, Set<string>>();

// Map: channelId -> Set of userIds (for more targeted broadcasts)
const channelUsers = new Map<string, Set<string>>();

// Server-level subscriptions (ONE per server, not per user)
// This prevents duplicate broadcasts when multiple users are in the same server
const serverSubscriptions = new Map<string, () => void>();
const serverGameSubscriptions = new Map<string, () => void>();

/**
 * Add a new WebSocket connection
 */
export async function addConnection(
  userId: string,
  username: string,
  ws: ServerWebSocket<WSData>,
  serverIds: string[],
): Promise<void> {
  // Remove existing connection for this user (force single connection)
  if (connections.has(userId)) {
    await removeConnection(userId);
  }

  const conn: UserConnection = {
    ws,
    userId,
    username,
    serverIds: new Set(serverIds),
  };

  connections.set(userId, conn);

  // Track user in each server and subscribe to Redis (one subscription per server)
  for (const serverId of serverIds) {
    const isFirstUserInServer =
      !serverUsers.has(serverId) || serverUsers.get(serverId)!.size === 0;

    if (!serverUsers.has(serverId)) {
      serverUsers.set(serverId, new Set());
    }
    serverUsers.get(serverId)!.add(userId);

    // Only subscribe if this is the first user in the server
    // This ensures ONE subscription per server, not one per user
    if (isFirstUserInServer) {
      // Subscribe to Redis for this server (chat/general messages)
      const unsubscribe = await subscribeToServer(serverId, (event) => {
        handleRedisEvent(serverId, event);
      });
      serverSubscriptions.set(serverId, unsubscribe);

      // Subscribe to game events for this server (F029 Bomberman)
      const gameUnsubscribe = await subscribeToGameEvents(serverId, (event) => {
        handleGameEvent(serverId, event);
      });
      serverGameSubscriptions.set(serverId, gameUnsubscribe);
    }
  }

  // Subscribe to user's DM channel (F013)
  const dmUnsubscribe = await subscribeToUserDM(userId, (event: DMEvent) => {
    handleDMEvent(userId, event);
  });
  conn.dmUnsubscribe = dmUnsubscribe;

  console.log(
    `User ${username} connected. Subscribed to ${serverIds.length} servers and DM channel.`,
  );
}

/**
 * Remove a WebSocket connection
 */
export async function removeConnection(userId: string): Promise<void> {
  const conn = connections.get(userId);
  if (!conn) return;

  // Unsubscribe from DM channel (F013)
  if (conn.dmUnsubscribe) {
    conn.dmUnsubscribe();
  }

  // Remove user from server tracking and clean up server subscriptions
  for (const serverId of conn.serverIds) {
    serverUsers.get(serverId)?.delete(userId);

    // If this was the last user in the server, unsubscribe from Redis
    if (serverUsers.get(serverId)?.size === 0) {
      serverUsers.delete(serverId);

      // Unsubscribe from server chat/messages
      const unsubscribe = serverSubscriptions.get(serverId);
      if (unsubscribe) {
        unsubscribe();
        serverSubscriptions.delete(serverId);
      }

      // Unsubscribe from game events (F029)
      const gameUnsubscribe = serverGameSubscriptions.get(serverId);
      if (gameUnsubscribe) {
        gameUnsubscribe();
        serverGameSubscriptions.delete(serverId);
      }
    }
  }

  // Remove from channel tracking
  for (const [channelId, users] of channelUsers) {
    users.delete(userId);
    if (users.size === 0) {
      channelUsers.delete(channelId);
    }
  }

  connections.delete(userId);
  console.log(`User ${conn.username} disconnected.`);
}

/**
 * Join a channel (for typing indicators and targeted broadcasts)
 */
export function joinChannel(userId: string, channelId: string): void {
  if (!channelUsers.has(channelId)) {
    channelUsers.set(channelId, new Set());
  }
  channelUsers.get(channelId)!.add(userId);
}

/**
 * Leave a channel
 */
export function leaveChannel(userId: string, channelId: string): void {
  channelUsers.get(channelId)?.delete(userId);
  if (channelUsers.get(channelId)?.size === 0) {
    channelUsers.delete(channelId);
  }
}

/**
 * Broadcast event to all users in a server
 */
export function broadcastToServer(
  serverId: string,
  event: unknown,
  excludeUserId?: string,
): void {
  const userIds = serverUsers.get(serverId);
  if (!userIds) return;

  const message = JSON.stringify(event);
  for (const userId of userIds) {
    if (userId === excludeUserId) continue;
    const conn = connections.get(userId);
    if (conn) {
      try {
        conn.ws.send(message);
      } catch (err) {
        console.error(`Failed to send to user ${userId}:`, err);
      }
    }
  }
}

/**
 * Broadcast event to users in a specific channel
 */
export function broadcastToChannel(
  channelId: string,
  serverId: string,
  event: unknown,
  excludeUserId?: string,
): void {
  // For now, broadcast to all server users
  // Channel-specific filtering will be added in F005 with permission overrides
  broadcastToServer(serverId, event, excludeUserId);
}

/**
 * Send event to a specific user
 */
export function sendToUser(userId: string, event: unknown): void {
  const conn = connections.get(userId);
  if (conn) {
    try {
      conn.ws.send(JSON.stringify(event));
    } catch (err) {
      console.error(`Failed to send to user ${userId}:`, err);
    }
  }
}

/**
 * Get connection info for a user
 */
export function getConnection(userId: string): UserConnection | undefined {
  return connections.get(userId);
}

/**
 * Get all users in a channel
 */
export function getChannelUsers(channelId: string): string[] {
  return Array.from(channelUsers.get(channelId) || []);
}

/**
 * Check if a user is connected
 */
export function isConnected(userId: string): boolean {
  return connections.has(userId);
}

/**
 * Handle Redis pub/sub event
 */
function handleRedisEvent(serverId: string, event: RedisMessageEvent): void {
  // Broadcast the event to all connected users in this server
  broadcastToServer(serverId, event);
}

/**
 * Handle DM Redis pub/sub event (F013)
 * Forward DM events directly to the user
 */
function handleDMEvent(userId: string, event: DMEvent): void {
  sendToUser(userId, event);
}

/**
 * Handle game Redis pub/sub event (F029 Bomberman)
 * Broadcast game events to all connected users in this server
 */
function handleGameEvent(serverId: string, event: GameEvent): void {
  broadcastToServer(serverId, event);
}

/**
 * Get connection stats
 */
export function getStats(): {
  totalConnections: number;
  serverCount: number;
  channelCount: number;
} {
  return {
    totalConnections: connections.size,
    serverCount: serverUsers.size,
    channelCount: channelUsers.size,
  };
}
