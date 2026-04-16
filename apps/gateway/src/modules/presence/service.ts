// Presence service for user online/idle/dnd/offline status (F008)

import {
  db,
  users,
  members,
  dmConversations,
  dmParticipants,
} from "@commune/db";
import { getRedis } from "@commune/utils/redis";
import { getLogger } from "@commune/utils/logger";
import { and, eq, inArray } from "drizzle-orm";
import type {
  PresenceStatus,
  PresenceData,
  PresenceActivity,
  SubagentInfo,
} from "@commune/types";
import type { MetricsCounter } from "@commune/gateway-shared";
import { type Result, ok, err } from "../../platform/result";

const log = getLogger(["commune", "gateway", "presence"]);

let presenceCounter: MetricsCounter | null = null;
export function setPresenceMetrics(c: MetricsCounter) {
  presenceCounter = c;
}

// Constants
const PRESENCE_TTL_SECONDS = 60 * 60; // 60 minutes
const ACTIVITY_TTL_SECONDS = 30 * 60; // 30 minutes for idle detection
const OFFLINE_PRESENCE_TTL_SECONDS = 30 * 60; // Keep lastSeen/privacy state

export type PresenceVisibility = "everyone" | "friends" | "nobody";
const DEFAULT_PRESENCE_VISIBILITY: PresenceVisibility = "everyone";

// Error types
export type PresenceErrorCode =
  | "USER_NOT_FOUND"
  | "INVALID_STATUS"
  | "CUSTOM_STATUS_TOO_LONG";

export type PresenceResult<T> = Result<T, PresenceErrorCode>;

function normalizeVisibility(
  value: string | null | undefined,
): PresenceVisibility {
  if (value === "friends" || value === "nobody" || value === "everyone") {
    return value;
  }
  return DEFAULT_PRESENCE_VISIBILITY;
}

// Redis key helpers
function presenceKey(userId: string): string {
  return `presence:${userId}`;
}

function activityKey(userId: string): string {
  return `activity:${userId}`;
}

/**
 * Set user as online when they connect to WebSocket
 */
export async function setOnline(userId: string): Promise<void> {
  const redis = getRedis();
  const key = presenceKey(userId);
  const now = Date.now();

  // Get existing custom status from DB (persisted)
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { customStatus: true },
  });

  const presenceData: Record<string, string> = {
    status: "online",
    lastSeen: now.toString(),
    connectedAt: now.toString(),
  };

  if (user?.customStatus) {
    presenceData.customStatus = user.customStatus;
  }

  await redis.hset(key, presenceData);
  await redis.expire(key, PRESENCE_TTL_SECONDS);

  // Set activity timestamp for idle detection
  await redis.set(
    activityKey(userId),
    now.toString(),
    "EX",
    ACTIVITY_TTL_SECONDS,
  );
}

/**
 * Set user as offline when they disconnect from WebSocket
 */
export async function setOffline(userId: string): Promise<void> {
  const redis = getRedis();
  const key = presenceKey(userId);
  const now = Date.now();

  // Update to offline status but keep lastSeen for display
  await redis.hset(key, {
    status: "offline",
    lastSeen: now.toString(),
  });

  // Keep presence data for a short time for "last seen" display
  await redis.expire(key, OFFLINE_PRESENCE_TTL_SECONDS);

  // Remove activity key
  await redis.del(activityKey(userId));
}

/**
 * Update user's presence status manually
 */
export async function updateStatus(
  userId: string,
  status: PresenceStatus,
  customStatus?: string | null,
): Promise<PresenceResult<PresenceData>> {
  // Validate custom status length
  if (customStatus && customStatus.length > 128) {
    return err(
      "CUSTOM_STATUS_TOO_LONG",
      "Custom status must be at most 128 characters",
    );
  }

  const redis = getRedis();
  const key = presenceKey(userId);
  const now = Date.now();

  // Update Redis presence
  const updates: Record<string, string> = {
    status,
    lastSeen: now.toString(),
  };

  if (customStatus !== undefined) {
    if (customStatus === null || customStatus === "") {
      // Clear custom status
      await redis.hdel(key, "customStatus");
    } else {
      updates.customStatus = customStatus;
    }
  }

  await redis.hset(key, updates);
  await redis.expire(key, PRESENCE_TTL_SECONDS);

  // Persist custom status to database if changed
  if (customStatus !== undefined) {
    await db
      .update(users)
      .set({
        customStatus: customStatus || null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }

  // Refresh activity if going online
  if (status === "online") {
    await redis.set(
      activityKey(userId),
      now.toString(),
      "EX",
      ACTIVITY_TTL_SECONDS,
    );
  }

  presenceCounter?.inc({ type: status });

  return ok(
    (await getPresenceInternal(userId, key)) ?? {
      status,
      customStatus: customStatus ?? undefined,
      lastSeen: now,
    },
  );
}

/**
 * Get presence data for a single user
 */
export async function getPresence(
  userId: string,
): Promise<PresenceData | null> {
  const key = presenceKey(userId);
  return getPresenceInternal(userId, key);
}

/**
 * Internal helper to get presence from Redis
 */
async function getPresenceInternal(
  userId: string,
  key: string,
): Promise<PresenceData | null> {
  const redis = getRedis();
  const data = await redis.hgetall(key);

  if (!data || Object.keys(data).length === 0) {
    return null;
  }

  const presence: PresenceData = {
    status: (data.status as PresenceStatus) || "offline",
    lastSeen:
      (data.lastSeen ? parseInt(data.lastSeen, 10) : null) || Date.now(),
  };

  if (data.customStatus) {
    presence.customStatus = data.customStatus;
  }

  if (data.connectedAt) {
    presence.connectedAt = parseInt(data.connectedAt, 10);
  }

  if (data.activity) {
    try {
      presence.activity = JSON.parse(data.activity);
    } catch (error) {
      log.error("Failed to parse presence activity data", { error, userId });
    }
  }

  // F045: Agent-specific presence fields
  if (data.agentActivity) {
    presence.agentActivity = data.agentActivity;
  }
  if (data.agentActivityDetail) {
    presence.agentActivityDetail = data.agentActivityDetail;
  }
  if (data.agentChannelId) {
    presence.agentChannelId = data.agentChannelId;
  }

  return presence;
}

/**
 * Get presence data for multiple users
 */
export async function getUsersPresence(
  userIds: string[],
): Promise<Map<string, PresenceData>> {
  const result = new Map<string, PresenceData>();

  if (userIds.length === 0) {
    return result;
  }

  const redis = getRedis();

  // Batch fetch all presence data using pipeline
  const pipeline = redis.pipeline();
  for (const userId of userIds) {
    pipeline.hgetall(presenceKey(userId));
  }

  const responses = await pipeline.exec();

  if (!responses) {
    return result;
  }

  for (let i = 0; i < userIds.length; i++) {
    // eslint-disable-next-line security/detect-object-injection -- pipeline result array indexed by loop counter
    const [err, data] = responses[i] as [
      Error | null,
      Record<string, string> | null,
    ];

    if (err || !data || Object.keys(data).length === 0) {
      continue;
    }

    const presence: PresenceData = {
      status: (data.status as PresenceStatus) || "offline",
      lastSeen:
        (data.lastSeen ? parseInt(data.lastSeen, 10) : null) || Date.now(),
    };

    if (data.customStatus) {
      presence.customStatus = data.customStatus;
    }

    if (data.connectedAt) {
      presence.connectedAt = parseInt(data.connectedAt, 10);
    }

    if (data.activity) {
      try {
        presence.activity = JSON.parse(data.activity);
      } catch (error) {
        log.error("Failed to parse presence activity data in batch", {
          error,
          // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
          userId: userIds[i],
        });
      }
    }

    // F045: Agent-specific presence fields
    if (data.agentActivity) {
      presence.agentActivity = data.agentActivity;
    }
    if (data.agentActivityDetail) {
      presence.agentActivityDetail = data.agentActivityDetail;
    }
    if (data.agentChannelId) {
      presence.agentChannelId = data.agentChannelId;
    }

    // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
    const userId = userIds[i];
    if (userId) {
      result.set(userId, presence);
    }
  }

  return result;
}

/**
 * Record user activity to prevent idle transition
 */
export async function recordActivity(
  userId: string,
): Promise<{ becameOnline: boolean }> {
  const redis = getRedis();
  const key = presenceKey(userId);
  const now = Date.now();

  // Check current status
  const currentStatus = await redis.hget(key, "status");
  let becameOnline = false;

  // If status is missing/offline/idle while socket activity exists, restore online.
  if (
    currentStatus === "idle" ||
    currentStatus === "offline" ||
    currentStatus === null
  ) {
    await redis.hset(key, {
      status: "online",
      lastSeen: now.toString(),
    });
    becameOnline = true;
  } else {
    // Just update lastSeen
    await redis.hset(key, "lastSeen", now.toString());
  }

  // Refresh presence TTL
  await redis.expire(key, PRESENCE_TTL_SECONDS);

  // Refresh activity timestamp for idle detection
  await redis.set(
    activityKey(userId),
    now.toString(),
    "EX",
    ACTIVITY_TTL_SECONDS,
  );

  return { becameOnline };
}

/**
 * Update user's activity (e.g., "In #general voice")
 */
export async function updateActivity(
  userId: string,
  activity: PresenceActivity | null,
): Promise<void> {
  const redis = getRedis();
  const key = presenceKey(userId);

  if (activity === null) {
    await redis.hdel(key, "activity");
  } else {
    await redis.hset(key, "activity", JSON.stringify(activity));
  }

  await redis.expire(key, PRESENCE_TTL_SECONDS);
}

/**
 * Check for users who should transition to idle
 * Returns list of userIds that became idle
 * Uses SCAN instead of KEYS for O(1) operations per iteration (better for large deployments)
 */
export async function checkIdleUsers(): Promise<string[]> {
  const redis = getRedis();
  const idleUsers: string[] = [];

  // Use SCAN to iterate over presence keys without blocking Redis
  let cursor = "0";
  do {
    const [nextCursor, keys] = await redis.scan(
      cursor,
      "MATCH",
      "presence:*",
      "COUNT",
      100,
    );
    cursor = nextCursor;

    // Process keys in this batch
    if (keys.length > 0) {
      // Use pipeline to batch the hget operations
      const pipeline = redis.pipeline();
      for (const key of keys) {
        pipeline.hget(key, "status");
      }
      const statuses = await pipeline.exec();

      // Collect online users that need activity check
      const onlineKeys: string[] = [];
      if (statuses) {
        for (let i = 0; i < keys.length; i++) {
          // eslint-disable-next-line security/detect-object-injection -- pipeline result array indexed by loop counter
          const [err, status] = statuses[i] as [Error | null, string | null];
          if (!err && status === "online") {
            // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
            onlineKeys.push(keys[i] as string);
          }
        }
      }

      // Check activity for online users
      if (onlineKeys.length > 0) {
        const activityPipeline = redis.pipeline();
        for (const key of onlineKeys) {
          const userId = key.replace("presence:", "");
          activityPipeline.exists(activityKey(userId));
        }
        const activityResults = await activityPipeline.exec();

        if (activityResults) {
          for (let i = 0; i < onlineKeys.length; i++) {
            // eslint-disable-next-line security/detect-object-injection -- pipeline result array indexed by loop counter
            const [err, exists] = activityResults[i] as [Error | null, number];
            if (!err && exists === 0) {
              // User has been inactive for 5+ minutes, transition to idle
              // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
              const userId = (onlineKeys[i] as string).replace("presence:", "");
              idleUsers.push(userId);
            }
          }
        }
      }
    }
  } while (cursor !== "0");

  return idleUsers;
}

/**
 * Transition a user to idle status
 */
export async function transitionToIdle(userId: string): Promise<void> {
  const redis = getRedis();
  const key = presenceKey(userId);
  await redis.hset(key, { status: "idle" });

  await redis.expire(key, PRESENCE_TTL_SECONDS);
}

/**
 * Get all server IDs for a user (for broadcasting presence updates)
 */
export async function getUserServerIds(userId: string): Promise<string[]> {
  const userMembers = await db.query.members.findMany({
    where: eq(members.userId, userId),
    columns: { serverId: true },
  });

  return userMembers.map((m) => m.serverId);
}

/**
 * Get per-user activity status visibility preference.
 */
export async function getUsersPresenceVisibility(
  userIds: string[],
): Promise<Map<string, PresenceVisibility>> {
  const map = new Map<string, PresenceVisibility>();
  if (userIds.length === 0) return map;

  const rows = await db
    .select({
      id: users.id,
      showActivityStatus: users.showActivityStatus,
    })
    .from(users)
    .where(inArray(users.id, userIds));

  for (const row of rows) {
    map.set(row.id, normalizeVisibility(row.showActivityStatus));
  }

  return map;
}

/**
 * Returns subset of target user IDs that share at least one server with requester.
 */
export async function getSharedServerUserIdsForRequester(
  requestingUserId: string,
  targetUserIds: string[],
): Promise<Set<string>> {
  const result = new Set<string>();
  if (targetUserIds.length === 0) return result;

  const requesterServerIds = new Set(await getUserServerIds(requestingUserId));
  if (requesterServerIds.size === 0) return result;

  const targetMemberships = await db
    .select({ userId: members.userId, serverId: members.serverId })
    .from(members)
    .where(inArray(members.userId, targetUserIds));

  for (const membership of targetMemberships) {
    if (requesterServerIds.has(membership.serverId)) {
      result.add(membership.userId);
    }
  }

  return result;
}

/**
 * Returns subset of target IDs that have a direct (non-group) DM with requester.
 */
export async function getDirectDmUserIdsForRequester(
  requestingUserId: string,
  targetUserIds: string[],
): Promise<Set<string>> {
  const result = new Set<string>();
  if (targetUserIds.length === 0) return result;

  const directConversations = await db
    .select({ conversationId: dmParticipants.conversationId })
    .from(dmParticipants)
    .innerJoin(
      dmConversations,
      eq(dmParticipants.conversationId, dmConversations.id),
    )
    .where(
      and(
        eq(dmParticipants.userId, requestingUserId),
        eq(dmConversations.isGroup, false),
      ),
    );

  const conversationIds = directConversations.map((row) => row.conversationId);
  if (conversationIds.length === 0) return result;

  const participants = await db
    .select({ userId: dmParticipants.userId })
    .from(dmParticipants)
    .where(
      and(
        inArray(dmParticipants.conversationId, conversationIds),
        inArray(dmParticipants.userId, targetUserIds),
      ),
    );

  for (const participant of participants) {
    result.add(participant.userId);
  }

  return result;
}

/**
 * Compute all allowed viewer IDs for a target user's presence.
 * Used for privacy-aware real-time presence event fanout.
 */
export async function getAllowedPresenceViewerIds(
  targetUserId: string,
): Promise<string[]> {
  const visibilityMap = await getUsersPresenceVisibility([targetUserId]);
  const visibility =
    visibilityMap.get(targetUserId) ?? DEFAULT_PRESENCE_VISIBILITY;

  const allowed = new Set<string>([targetUserId]);

  if (visibility === "nobody") {
    return Array.from(allowed);
  }

  if (visibility === "friends") {
    const directConversations = await db
      .select({ conversationId: dmParticipants.conversationId })
      .from(dmParticipants)
      .innerJoin(
        dmConversations,
        eq(dmParticipants.conversationId, dmConversations.id),
      )
      .where(
        and(
          eq(dmParticipants.userId, targetUserId),
          eq(dmConversations.isGroup, false),
        ),
      );

    const conversationIds = directConversations.map(
      (row) => row.conversationId,
    );
    if (conversationIds.length === 0) {
      return Array.from(allowed);
    }

    const participants = await db
      .select({ userId: dmParticipants.userId })
      .from(dmParticipants)
      .where(inArray(dmParticipants.conversationId, conversationIds));

    for (const participant of participants) {
      allowed.add(participant.userId);
    }

    return Array.from(allowed);
  }

  // everyone
  const serverIds = await getUserServerIds(targetUserId);
  if (serverIds.length === 0) {
    return Array.from(allowed);
  }

  const serverMembers = await db
    .select({ userId: members.userId })
    .from(members)
    .where(inArray(members.serverId, serverIds));

  for (const member of serverMembers) {
    allowed.add(member.userId);
  }

  return Array.from(allowed);
}

/**
 * Refresh presence TTL (called periodically to keep presence alive)
 */
export async function refreshPresence(userId: string): Promise<void> {
  const redis = getRedis();
  const key = presenceKey(userId);

  // Check if presence exists
  const exists = await redis.exists(key);
  if (exists) {
    await redis.expire(key, PRESENCE_TTL_SECONDS);
  }
}

// ============ F045: Agent Status Functions ============

/**
 * Update agent-specific status fields in presence.
 * If activity is provided, sets status to 'busy'.
 * If activity is empty/null, clears agent fields and sets status to 'online'.
 */
export async function updateAgentStatus(
  userId: string,
  activity?: string,
  activityDetail?: string,
  channelId?: string,
): Promise<void> {
  const redis = getRedis();
  const key = presenceKey(userId);
  const now = Date.now();

  if (activity) {
    // Set agent fields and transition to busy
    const updates: Record<string, string> = {
      status: "busy",
      lastSeen: now.toString(),
      agentActivity: activity,
    };
    if (activityDetail) {
      updates.agentActivityDetail = activityDetail;
    }
    if (channelId) {
      updates.agentChannelId = channelId;
    }
    await redis.hset(key, updates);
  } else {
    // Clear agent fields and transition to online
    await redis.hdel(
      key,
      "agentActivity",
      "agentActivityDetail",
      "agentChannelId",
    );
    await redis.hset(key, {
      status: "online",
      lastSeen: now.toString(),
    });
  }

  await redis.expire(key, PRESENCE_TTL_SECONDS);
}

/**
 * Get subagent info for an agent user.
 */
export async function getSubagents(userId: string): Promise<SubagentInfo[]> {
  const redis = getRedis();
  const raw = await redis.get(`agent:subagents:${userId}`);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as SubagentInfo[];
  } catch (error) {
    log.error("Failed to parse subagent data", { error, userId });
    return [];
  }
}

/**
 * Set subagent info for an agent user.
 */
export async function setSubagents(
  userId: string,
  subagents: SubagentInfo[],
): Promise<void> {
  const redis = getRedis();
  await redis.set(
    `agent:subagents:${userId}`,
    JSON.stringify(subagents),
    "EX",
    PRESENCE_TTL_SECONDS,
  );
}
