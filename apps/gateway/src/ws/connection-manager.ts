// WebSocket connection manager (F004b)
// Tracks connected users and their server subscriptions

import type { ServerWebSocket } from "bun";
import { wsLog } from "../platform/logger";
import {
  subscribeToServer,
  subscribeToUserDM,
  type RedisMessageEvent,
  type DMEvent,
} from "../platform/pubsub";
import {
  getViewableChannelIds,
  checkPermission,
  getUserServerPermissions,
  getCategoryPermissions,
  hasPermission,
} from "../platform/permissions";
import { Permissions } from "@commune/types";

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

// ARCH-004b: Maximum WebSocket connections (prevents memory exhaustion).
// Configurable via MAX_WS_CONNECTIONS env var, defaults to 10,000.
const MAX_CONNECTIONS = parseInt(process.env.MAX_WS_CONNECTIONS || "10000", 10);

// Map: userId -> connection
const connections = new Map<string, UserConnection>();

// Map: serverId -> Set of userIds
const serverUsers = new Map<string, Set<string>>();

// Map: channelId -> Set of userIds (for more targeted broadcasts)
const channelUsers = new Map<string, Set<string>>();

// Server-level subscriptions (ONE per server, not per user)
// This prevents duplicate broadcasts when multiple users are in the same server
const serverSubscriptions = new Map<string, () => void>();

// Channel permission cache for filtered broadcasts
// Key: `${userId}:${serverId}`, Value: set of viewable channelIds + expiry
interface ChannelPermCacheEntry {
  channelIds: Set<string>;
  expiresAt: number;
}
const channelPermCache = new Map<string, ChannelPermCacheEntry>();
const CHANNEL_PERM_CACHE_TTL = 30_000; // 30 seconds

// ARCH-002: Cache whether a channel has permission overrides.
// Channels without overrides are visible to all server members,
// so we can skip per-user permission checks entirely (fast-path).
const channelOverrideCache = new Map<
  string,
  { hasOverrides: boolean; expiresAt: number }
>();

/**
 * Check if a channel has any permission overrides (with caching).
 * Returns true if the channel has overrides, false if all members can view it.
 */
async function channelHasOverrides(channelId: string): Promise<boolean> {
  const now = Date.now();
  const cached = channelOverrideCache.get(channelId);
  if (cached && cached.expiresAt > now) {
    return cached.hasOverrides;
  }

  // Import inline to avoid circular dependency at module load time
  const { db, channelPermissionOverrides } = await import("@commune/db");
  const { eq } = await import("drizzle-orm");

  const override = await db.query.channelPermissionOverrides.findFirst({
    where: eq(channelPermissionOverrides.channelId, channelId),
    columns: { roleId: true },
  });

  const hasOverrides = !!override;
  channelOverrideCache.set(channelId, {
    hasOverrides,
    expiresAt: now + CHANNEL_PERM_CACHE_TTL,
  });

  return hasOverrides;
}

/**
 * Invalidate the channel override cache for a specific channel or all channels.
 */
export function invalidateChannelOverrideCache(channelId?: string): void {
  if (channelId) {
    channelOverrideCache.delete(channelId);
  } else {
    channelOverrideCache.clear();
  }
}

/**
 * Get viewable channel IDs for a user, with short-TTL caching
 */
async function getCachedViewableChannels(
  userId: string,
  serverId: string,
): Promise<Set<string>> {
  const cacheKey = `${userId}:${serverId}`;
  const cached = channelPermCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.channelIds;
  }

  const result = await getViewableChannelIds(userId, serverId);
  if (!result.ok) {
    return new Set(); // Not a member or error — don't send anything
  }

  const channelIds = new Set(result.value);
  channelPermCache.set(cacheKey, {
    channelIds,
    expiresAt: Date.now() + CHANNEL_PERM_CACHE_TTL,
  });

  return channelIds;
}

/**
 * Invalidate channel permission cache entries.
 * Call when permissions change (role updates, channel override changes).
 */
export function invalidateChannelPermissionCache(userId?: string): void {
  if (userId) {
    for (const key of channelPermCache.keys()) {
      if (key.startsWith(`${userId}:`)) {
        channelPermCache.delete(key);
      }
    }
  } else {
    channelPermCache.clear();
  }
}

/**
 * Ensure Redis pub/sub subscriptions exist for a server.
 * One subscription pair is shared by all connected users in that server.
 */
async function ensureServerSubscriptions(serverId: string): Promise<void> {
  if (serverSubscriptions.has(serverId)) {
    return;
  }

  const unsubscribe = await subscribeToServer(serverId, (event) => {
    handleRedisEvent(serverId, event);
  });

  serverSubscriptions.set(serverId, unsubscribe);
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
      wsLog.error("Error unsubscribing from server", { error: err, serverId });
    }
    serverSubscriptions.delete(serverId);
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
 * Add a new WebSocket connection.
 * ARCH-004b: Returns false if the server is at capacity (MAX_CONNECTIONS)
 * and this is a new user (not replacing an existing connection).
 */
export async function addConnection(
  userId: string,
  username: string,
  ws: ServerWebSocket<WSData>,
  serverIds: string[],
): Promise<boolean> {
  const isReconnect = connections.has(userId);

  // ARCH-004b: Reject new connections when at capacity
  if (!isReconnect && connections.size >= MAX_CONNECTIONS) {
    wsLog.warn("Connection rejected: server at capacity", {
      userId,
      currentConnections: connections.size,
      max: MAX_CONNECTIONS,
    });
    return false;
  }

  // Single-connection-per-user is intentional, and eviction here is
  // strictly same-user (gated on `connections.has(userId)`) — User A's
  // `addConnection` cannot reach User B's entry. Not a cross-user DoS vector.
  if (isReconnect) {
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
        wsLog.error("Failed to subscribe to server", { error, serverId });
        throw error;
      }
    }
  }

  // Subscribe to user's DM channel (F013)
  const dmUnsubscribe = await subscribeToUserDM(userId, (event: DMEvent) => {
    handleDMEvent(userId, event);
  });
  conn.dmUnsubscribe = dmUnsubscribe;

  wsLog.info("User connected, subscribed to servers and DM channel", {
    username,
    userId,
    serverCount: serverIds.length,
  });

  return true;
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

  // Clean up channel permission cache for this user
  invalidateChannelPermissionCache(userId);

  connections.delete(userId);
  wsLog.info("User disconnected", { username: conn.username, userId });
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
        wsLog.error("Failed to send message to user", { error: err, userId });
      }
    }
  }
}

/**
 * Broadcast event to users who can view a specific channel.
 * ARCH-002: Fast-path for channels without permission overrides — skips
 * per-user permission checks (the common case) and broadcasts to all
 * server members directly. Falls back to per-user filtering when overrides exist.
 */
export async function broadcastToChannel(
  channelId: string,
  serverId: string,
  event: unknown,
  excludeUserId?: string,
): Promise<void> {
  const userIds = serverUsers.get(serverId);
  if (!userIds || userIds.size === 0) return;

  const message = JSON.stringify(event);

  // Fast-path: if channel has no overrides, check server-level VIEW_CHANNELS
  // A server-level role could still deny VIEW_CHANNELS, so we must verify
  const hasOverrides = await channelHasOverrides(channelId);
  if (!hasOverrides) {
    const sendPromises: Promise<void>[] = [];
    for (const userId of userIds) {
      if (userId === excludeUserId) continue;
      const conn = connections.get(userId);
      if (!conn) continue;
      sendPromises.push(
        getUserServerPermissions(userId, serverId).then((permResult) => {
          if (!permResult.ok) return;
          if (
            !hasPermission(
              permResult.value.permissions,
              Permissions.VIEW_CHANNELS,
            )
          )
            return;
          try {
            conn.ws.send(message);
          } catch (err) {
            wsLog.error("Failed to send message to user", {
              error: err,
              userId,
            });
          }
        }),
      );
    }
    await Promise.all(sendPromises);
    return;
  }

  // Slow path: check per-user channel visibility
  const sendPromises: Promise<void>[] = [];

  for (const userId of userIds) {
    if (userId === excludeUserId) continue;

    sendPromises.push(
      getCachedViewableChannels(userId, serverId).then((viewable) => {
        if (!viewable.has(channelId)) return;
        const conn = connections.get(userId);
        if (conn) {
          try {
            conn.ws.send(message);
          } catch (err) {
            wsLog.error("Failed to send message to user", {
              error: err,
              userId,
            });
          }
        }
      }),
    );
  }

  await Promise.all(sendPromises);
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
      wsLog.error("Failed to send to user", { userId, error: err });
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

// Event types that are scoped to a channel and should be filtered by VIEW_CHANNELS
const CHANNEL_SCOPED_TYPES = new Set([
  "message:new",
  "message:updated",
  "message:deleted",
  "typing:update",
  "reaction:added",
  "reaction:removed",
  "message:pinned",
  "message:unpinned",
  "message:streaming:update",
  "message:streaming:end",
  "message:streaming:component:start",
  "message:streaming:block",
  "channel:override_updated",
  "channel:override_deleted",
  "component:interaction",
  "agent:status:update",
  // Thread events (published by chat service, not in gateway type union)
  "thread:created",
  "thread:reply",
  "thread:archived",
]);

// Event types whose arrival means permissions may have changed
const PERMISSION_CHANGE_TYPES = new Set([
  "channel:override_updated",
  "channel:override_deleted",
  "role:updated",
  "role:deleted",
  "roles:reordered",
  "member:roles_updated",
]);

/**
 * F065: Broadcast a category-scoped event (artifact:* for an artifact whose
 * categoryId is set) only to connected server members who have
 * VIEW_ARTIFACTS at the category scope. Mirrors REST dispatch via
 * `checkCategoryViewArtifacts` so WS delivery and HTTP permission checks
 * stay in sync — prevents server-wide leak of category-gated artifacts.
 *
 * Iterates the server member list once (no per-channel fan-out) to avoid
 * duplicate deliveries for users subscribed to multiple channels under
 * the category. `getCategoryPermissions` is request-cached, so concurrent
 * callers in the same request share a single resolution.
 */
export async function broadcastToCategoryArtifactViewers(
  categoryId: string,
  serverId: string,
  event: unknown,
  excludeUserId?: string,
): Promise<void> {
  const userIds = serverUsers.get(serverId);
  if (!userIds || userIds.size === 0) return;

  const message = JSON.stringify(event);
  const sendPromises: Promise<void>[] = [];

  for (const userId of userIds) {
    if (userId === excludeUserId) continue;
    sendPromises.push(
      getCategoryPermissions(userId, categoryId).then((permResult) => {
        if (!permResult.ok) return;
        if (!hasPermission(permResult.value, Permissions.VIEW_ARTIFACTS))
          return;
        const conn = connections.get(userId);
        if (!conn) return;
        try {
          conn.ws.send(message);
        } catch (err) {
          wsLog.error("Failed to send category artifact event to user", {
            error: err,
            userId,
            categoryId,
          });
        }
      }),
    );
  }

  await Promise.all(sendPromises);
}

/**
 * Broadcast audit log entries only to users with VIEW_AUDIT_LOG permission
 */
async function broadcastToAuditLogViewers(
  serverId: string,
  event: unknown,
): Promise<void> {
  const userIds = serverUsers.get(serverId);
  if (!userIds || userIds.size === 0) return;

  const message = JSON.stringify(event);
  const sendPromises: Promise<void>[] = [];

  for (const userId of userIds) {
    sendPromises.push(
      checkPermission(userId, serverId, Permissions.VIEW_AUDIT_LOG, "").then(
        (result) => {
          if (!result.ok) return;
          const conn = connections.get(userId);
          if (conn) {
            try {
              conn.ws.send(message);
            } catch (err) {
              wsLog.error("Failed to send audit log to user", {
                userId,
                error: err,
              });
            }
          }
        },
      ),
    );
  }

  await Promise.all(sendPromises);
}

/**
 * Handle Redis pub/sub event
 */
function handleRedisEvent(serverId: string, event: RedisMessageEvent): void {
  // F066: whiteboard ops carry a Yjs update that every gateway with a local
  // replica needs to apply BEFORE forwarding to subscribers. Y.applyUpdate is
  // idempotent so the originating gateway's own pub/sub-loopback is a no-op
  // for state but still drives the coordinator-only Redis snapshot refresh
  // and idle-timer reset. Forwarding to clients then proceeds via the normal
  // scope-aware broadcast path below (channel / category / server).
  if (
    (event as { type?: string }).type === "artifact:wb_op" ||
    (event as { type?: string }).type === "artifact:wb_awareness"
  ) {
    void import("../modules/whiteboard/realtime-pubsub-bridge")
      .then((mod) => mod.applyWhiteboardPubsubEvent(event))
      .catch((error) => {
        wsLog.warn("Whiteboard pubsub bridge apply failed", { error });
      });
    // fall through to broadcast
  }

  // Step 1: Invalidate caches if permissions changed
  if (PERMISSION_CHANGE_TYPES.has(event.type)) {
    invalidateChannelPermissionCache();
    // ARCH-002: Also invalidate channel override cache on override changes
    if (
      event.type === "channel:override_updated" ||
      event.type === "channel:override_deleted"
    ) {
      const channelId = (event as unknown as { channelId?: string }).channelId;
      invalidateChannelOverrideCache(channelId);
    }
    // F066: invalidate the whiteboard handler's per-(user, artifact) perm
    // cache for everyone on this server. Otherwise a user whose role was
    // just changed could keep editing whiteboards via the cached canEdit
    // for up to 60s. Lazy-imported to avoid circular module init.
    const userIds = serverUsers.get(serverId);
    if (userIds && userIds.size > 0) {
      void import("./handlers/whiteboard-handlers")
        .then((mod) => {
          for (const userId of userIds) {
            mod.invalidateWhiteboardPermCacheForUser(userId);
          }
        })
        .catch((error) => {
          wsLog.warn("Whiteboard perm cache invalidation failed", { error });
        });
    }
  }

  // Step 2: Route event to appropriate broadcast method

  // Presence events carry a privacy audience list — filter per recipient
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
        wsLog.error("Failed to send message to user", { error: err, userId });
      }
    }
    return;
  }

  // Audit log events: filter to users with VIEW_AUDIT_LOG permission
  if (event.type === "audit:log_entry") {
    broadcastToAuditLogViewers(serverId, event).catch((err) => {
      wsLog.error("Error broadcasting audit log to server", {
        error: err,
        serverId,
      });
    });
    return;
  }

  // Channel-scoped events: filter by channel view permission
  if (CHANNEL_SCOPED_TYPES.has(event.type)) {
    const channelId = (event as unknown as { channelId?: string }).channelId;
    if (channelId) {
      broadcastToChannel(channelId, serverId, event).catch((err) => {
        wsLog.error("Error broadcasting to channel", {
          error: err,
          channelId,
          serverId,
        });
      });
      return;
    }
  }

  // Server-wide events (roles, channels CRUD, voice, etc.)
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
 * Get connection stats
 */
export function getStats(): {
  totalConnections: number;
  maxConnections: number;
  serverCount: number;
  channelCount: number;
} {
  return {
    totalConnections: connections.size,
    maxConnections: MAX_CONNECTIONS,
    serverCount: serverUsers.size,
    channelCount: channelUsers.size,
  };
}
