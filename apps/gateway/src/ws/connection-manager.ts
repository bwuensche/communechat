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
 * Ensure Redis pub/sub subscriptions exist for a server.
 * One subscription pair is shared by all connected users in that server.
 */
async function ensureServerSubscriptions(serverId: string): Promise<void> {
  if (
    serverSubscriptions.has(serverId) &&
    serverGameSubscriptions.has(serverId)
  ) {
    return;
  }

  const [unsubscribe, gameUnsubscribe] = await Promise.all([
    subscribeToServer(serverId, (event) => {
      handleRedisEvent(serverId, event);
    }),
    subscribeToGameEvents(serverId, (event) => {
      handleGameEvent(serverId, event);
    }),
  ]);

  serverSubscriptions.set(serverId, unsubscribe);
  serverGameSubscriptions.set(serverId, gameUnsubscribe);
}

/**
 * Remove Redis pub/sub subscriptions for a server if present.
 */
function removeServerSubscriptions(serverId: string): void {
  const unsubscribe = serverSubscriptions.get(serverId);
  if (unsubscribe) {
    try {
      unsubscribe();
    } catch (err) {
      console.error(`Error unsubscribing from server ${serverId}:`, err);
    }
    serverSubscriptions.delete(serverId);
  }

  const gameUnsubscribe = serverGameSubscriptions.get(serverId);
  if (gameUnsubscribe) {
    try {
      gameUnsubscribe();
    } catch (err) {
      console.error(`Error unsubscribing from game events ${serverId}:`, err);
    }
    serverGameSubscriptions.delete(serverId);
  }
}

/**
 * Remove a user from a server's connection tracking and clean up
 * server-level subscriptions if no users remain.
 */
function removeUserFromServerTracking(userId: string, serverId: string): void {
  serverUsers.get(serverId)?.delete(userId);

  if (serverUsers.get(serverId)?.size === 0) {
    serverUsers.delete(serverId);
    removeServerSubscriptions(serverId);
  }
}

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
    // Initialize server set if needed
    if (!serverUsers.has(serverId)) {
      serverUsers.set(serverId, new Set());
    }

    // Atomic check-and-add: determine if we need to subscribe BEFORE adding user,
    // but add user BEFORE async work to prevent race conditions
    const wasEmpty = serverUsers.get(serverId)!.size === 0;
    serverUsers.get(serverId)!.add(userId);

    // Only subscribe if this is the first user in the server
    // This ensures ONE subscription per server, not one per user
    if (wasEmpty) {
      try {
        await ensureServerSubscriptions(serverId);
      } catch (error) {
        // Rollback: remove user from server tracking on subscription failure
        serverUsers.get(serverId)?.delete(userId);
        if (serverUsers.get(serverId)?.size === 0) {
          serverUsers.delete(serverId);
        }
        // Also remove the connection we added earlier
        connections.delete(userId);
        console.error(`Failed to subscribe to server ${serverId}:`, error);
        throw error;
      }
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
    removeUserFromServerTracking(userId, serverId);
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
 * Add an already-connected user to a server subscription.
 * Used when membership changes after WebSocket connection was established.
 */
export async function addUserToServer(
  userId: string,
  serverId: string,
): Promise<void> {
  const conn = connections.get(userId);
  if (!conn || conn.serverIds.has(serverId)) {
    return;
  }

  // Initialize server set if needed
  if (!serverUsers.has(serverId)) {
    serverUsers.set(serverId, new Set());
  }

  const users = serverUsers.get(serverId)!;
  const wasEmpty = users.size === 0;

  users.add(userId);
  conn.serverIds.add(serverId);

  if (!wasEmpty) return;

  try {
    await ensureServerSubscriptions(serverId);
  } catch (error) {
    // Rollback server membership tracking for this connection on failure
    users.delete(userId);
    conn.serverIds.delete(serverId);
    if (users.size === 0) {
      serverUsers.delete(serverId);
    }
    throw error;
  }
}

/**
 * Remove an already-connected user from a server subscription.
 * Used when membership is revoked/left while socket remains connected.
 */
export function removeUserFromServer(userId: string, serverId: string): void {
  const conn = connections.get(userId);
  if (!conn || !conn.serverIds.has(serverId)) {
    return;
  }

  conn.serverIds.delete(serverId);
  removeUserFromServerTracking(userId, serverId);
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
  // Presence events can carry a privacy audience list. Filter per recipient.
  if (event.type === "presence:update" && Array.isArray(event.allowedUserIds)) {
    const userIds = serverUsers.get(serverId);
    if (!userIds || userIds.size === 0) return;

    const allowed = new Set(event.allowedUserIds);
    const clientEvent = { ...event };
    delete (clientEvent as { allowedUserIds?: string[] }).allowedUserIds;
    const payload = JSON.stringify(clientEvent);

    for (const userId of userIds) {
      if (!allowed.has(userId)) continue;
      const conn = connections.get(userId);
      if (!conn) continue;
      try {
        conn.ws.send(payload);
      } catch (err) {
        console.error(`Failed to send to user ${userId}:`, err);
      }
    }
    return;
  }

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
