// Read State business logic (F035: Unread Messages Separator)
// Tracks per-user read position in channels

import { db, channelReadState, channels, messages, members } from "@commune/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { checkMembership } from "../lib/permissions";

// Error types
export type ReadStateErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "INVALID_INPUT";

export interface ReadStateError {
  code: ReadStateErrorCode;
  message: string;
}

export type ReadStateResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ReadStateError };

// Public read state type
export interface ChannelReadStateInfo {
  channelId: string;
  userId: string;
  lastReadAt: Date;
  lastReadMessageId: string | null;
}

// Unread count for a channel (F035 + F036)
export interface UnreadCount {
  channelId: string;
  unreadCount: number;
  hasUnread: boolean;
  // F036: Mention counts
  mentionCount: number;
  hasMention: boolean;
}

/**
 * Get channel with server info
 */
async function getChannelWithServer(
  channelId: string,
): Promise<ReadStateResult<{ channelId: string; serverId: string }>> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  return {
    ok: true,
    value: { channelId: channel.id, serverId: channel.serverId },
  };
}

/**
 * Wrapper for membership check
 */
async function checkMemberAccess(
  userId: string,
  serverId: string,
): Promise<ReadStateResult<true>> {
  const result = await checkMembership(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

// ============ Read State Operations ============

/**
 * Get channel read state for a user
 */
export async function getChannelReadState(
  channelId: string,
  userId: string,
): Promise<ReadStateResult<ChannelReadStateInfo | null>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check membership
    const memberCheck = await checkMemberAccess(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Get read state
    const readState = await db.query.channelReadState.findFirst({
      where: and(
        eq(channelReadState.channelId, channelId),
        eq(channelReadState.userId, userId),
      ),
    });

    if (!readState) {
      return { ok: true, value: null };
    }

    return {
      ok: true,
      value: {
        channelId: readState.channelId,
        userId: readState.userId,
        lastReadAt: readState.lastReadAt,
        lastReadMessageId: readState.lastReadMessageId,
      },
    };
  } catch (error) {
    console.error("Failed to get channel read state:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get read state",
      },
    };
  }
}

/**
 * Mark channel as read (update read position)
 * If upToMessageId is provided, marks up to that message
 * Otherwise marks up to the latest message
 */
export async function markChannelAsRead(
  channelId: string,
  userId: string,
  upToMessageId?: string,
): Promise<ReadStateResult<ChannelReadStateInfo>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check membership
    const memberCheck = await checkMemberAccess(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Use INSERT...SELECT to keep timestamps within Postgres and preserve
    // microsecond precision. Reading a timestamp into JS Date and writing it
    // back loses sub-millisecond precision, causing getUnreadCountsForServer's
    // "created_at > last_read_at" to incorrectly count the last-read message.
    type ReadStateRow = {
      channel_id: string;
      user_id: string;
      last_read_at: Date;
      last_read_message_id: string | null;
    };

    let rows: ReadStateRow[];

    if (upToMessageId) {
      // Mark up to specific message
      const result = await db.execute(sql`
        INSERT INTO channel_read_state (channel_id, user_id, last_read_at, last_read_message_id)
        SELECT ${channelId}, ${userId}, m.created_at, m.id
        FROM messages m
        WHERE m.id = ${upToMessageId}
        ON CONFLICT (channel_id, user_id) DO UPDATE SET
          last_read_at = EXCLUDED.last_read_at,
          last_read_message_id = EXCLUDED.last_read_message_id
        RETURNING channel_id, user_id, last_read_at, last_read_message_id
      `);
      rows = result as unknown as ReadStateRow[];
    } else {
      // Mark up to latest channel message
      const result = await db.execute(sql`
        INSERT INTO channel_read_state (channel_id, user_id, last_read_at, last_read_message_id)
        SELECT ${channelId}, ${userId}, m.created_at, m.id
        FROM messages m
        WHERE m.channel_id = ${channelId} AND m.thread_id IS NULL
        ORDER BY m.created_at DESC
        LIMIT 1
        ON CONFLICT (channel_id, user_id) DO UPDATE SET
          last_read_at = EXCLUDED.last_read_at,
          last_read_message_id = EXCLUDED.last_read_message_id
        RETURNING channel_id, user_id, last_read_at, last_read_message_id
      `);
      rows = result as unknown as ReadStateRow[];
    }

    if (rows.length > 0 && rows[0]) {
      return {
        ok: true,
        value: {
          channelId: rows[0].channel_id,
          userId: rows[0].user_id,
          lastReadAt: rows[0].last_read_at,
          lastReadMessageId: rows[0].last_read_message_id,
        },
      };
    }

    // No messages found (empty channel or invalid messageId) — use current time
    const now = new Date();
    const [readState] = await db
      .insert(channelReadState)
      .values({
        channelId,
        userId,
        lastReadAt: now,
        lastReadMessageId: null,
      })
      .onConflictDoUpdate({
        target: [channelReadState.channelId, channelReadState.userId],
        set: {
          lastReadAt: now,
          lastReadMessageId: null,
        },
      })
      .returning();

    if (!readState) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Failed to update read state",
        },
      };
    }

    return {
      ok: true,
      value: {
        channelId: readState.channelId,
        userId: readState.userId,
        lastReadAt: readState.lastReadAt,
        lastReadMessageId: readState.lastReadMessageId,
      },
    };
  } catch (error) {
    console.error("Failed to mark channel as read:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to mark channel as read",
      },
    };
  }
}

/**
 * Get the first unread message ID for a channel
 * Returns null if all messages are read or no read state exists (first visit)
 */
export async function getFirstUnreadMessageId(
  channelId: string,
  userId: string,
): Promise<ReadStateResult<string | null>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check membership
    const memberCheck = await checkMemberAccess(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Get read state
    const readState = await db.query.channelReadState.findFirst({
      where: and(
        eq(channelReadState.channelId, channelId),
        eq(channelReadState.userId, userId),
      ),
    });

    // No read state = first visit, no separator needed
    if (!readState) {
      return { ok: true, value: null };
    }

    // Use raw SQL JOIN to compare timestamps within Postgres, avoiding
    // JS Date precision loss (see L025: JS Date loses microseconds).
    const firstUnread = await db.execute(sql`
      SELECT m.id
      FROM messages m
      JOIN channel_read_state crs
        ON crs.channel_id = m.channel_id AND crs.user_id = ${userId}
      WHERE m.channel_id = ${channelId}
        AND m.thread_id IS NULL
        AND m.created_at > crs.last_read_at
        AND m.deleted_at IS NULL
      ORDER BY m.created_at
      LIMIT 1
    `);

    type IdRow = { id: string };
    const rows = firstUnread as unknown as IdRow[];
    if (rows.length === 0 || !rows[0]) {
      // All messages are read
      return { ok: true, value: null };
    }

    return { ok: true, value: rows[0].id };
  } catch (error) {
    console.error("Failed to get first unread message:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get first unread message",
      },
    };
  }
}

/**
 * Get unread counts for all channels in a server
 * Returns counts for channels the user is a member of
 * F036: Now includes mention counts
 *
 * Optimized: Uses batch queries with GROUP BY instead of N+1 pattern (L006)
 */
export async function getUnreadCountsForServer(
  serverId: string,
  userId: string,
): Promise<ReadStateResult<UnreadCount[]>> {
  try {
    // Check membership
    const memberCheck = await checkMemberAccess(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Get all text channels in the server
    const serverChannels = await db.query.channels.findMany({
      where: and(eq(channels.serverId, serverId), eq(channels.type, "text")),
    });

    if (serverChannels.length === 0) {
      return { ok: true, value: [] };
    }

    const channelIds = serverChannels.map((c) => c.id);

    // Get read states for all channels in a single query
    const readStates = await db.query.channelReadState.findMany({
      where: and(
        eq(channelReadState.userId, userId),
        sql`${channelReadState.channelId} IN (${sql.join(
          channelIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      ),
    });

    // Create a map for quick lookup
    const readStateMap = new Map(readStates.map((rs) => [rs.channelId, rs]));

    // Batch query: Get unread message counts for ALL channels in one query
    // Uses conditional counting based on read state
    const unreadCountsResult = await db
      .select({
        channelId: messages.channelId,
        count: sql<number>`count(*)`,
      })
      .from(messages)
      .where(
        and(
          sql`${messages.channelId} IN (${sql.join(
            channelIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
          isNull(messages.threadId),
          isNull(messages.deletedAt),
          sql`${messages.authorId} != ${userId}`,
        ),
      )
      .groupBy(messages.channelId);

    // Batch query: Get mention counts for ALL channels in one query
    const mentionCountsResult = await db
      .select({
        channelId: messages.channelId,
        count: sql<number>`count(*)`,
      })
      .from(messages)
      .where(
        and(
          sql`${messages.channelId} IN (${sql.join(
            channelIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
          isNull(messages.threadId),
          isNull(messages.deletedAt),
          sql`${messages.authorId} != ${userId}`,
          sql`(${messages.mentionsUserIds} @> ${JSON.stringify([userId])}::jsonb OR ${messages.mentionsEveryone} = true)`,
        ),
      )
      .groupBy(messages.channelId);

    // Create maps for counts (all messages in channel)
    // Note: PostgreSQL count(*) returns bigint which postgres.js serializes as string
    const totalCountMap = new Map(
      unreadCountsResult.map((r) => [r.channelId, Number(r.count)]),
    );
    const totalMentionMap = new Map(
      mentionCountsResult.map((r) => [r.channelId, Number(r.count)]),
    );

    // For channels with read states, we need counts AFTER lastReadAt
    // Run batch queries for channels that have read states
    const channelsWithReadState = channelIds.filter((id) =>
      readStateMap.has(id),
    );

    const unreadAfterMap = new Map<string, number>();
    const mentionAfterMap = new Map<string, number>();

    if (channelsWithReadState.length > 0) {
      // Build conditions for each channel's read timestamp
      // Using a CASE-based approach for efficiency
      const unreadAfterResult = await db.execute(sql`
        SELECT
          m.channel_id as "channelId",
          count(*) as count
        FROM messages m
        LEFT JOIN channel_read_state crs
          ON m.channel_id = crs.channel_id
          AND crs.user_id = ${userId}
        WHERE
          m.channel_id IN (${sql.join(
            channelsWithReadState.map((id) => sql`${id}`),
            sql`, `,
          )})
          AND m.thread_id IS NULL
          AND m.deleted_at IS NULL
          AND m.author_id != ${userId}
          AND m.created_at > crs.last_read_at
        GROUP BY m.channel_id
      `);

      const mentionAfterResult = await db.execute(sql`
        SELECT
          m.channel_id as "channelId",
          count(*) as count
        FROM messages m
        LEFT JOIN channel_read_state crs
          ON m.channel_id = crs.channel_id
          AND crs.user_id = ${userId}
        WHERE
          m.channel_id IN (${sql.join(
            channelsWithReadState.map((id) => sql`${id}`),
            sql`, `,
          )})
          AND m.thread_id IS NULL
          AND m.deleted_at IS NULL
          AND m.author_id != ${userId}
          AND m.created_at > crs.last_read_at
          AND (m.mentions_user_ids @> ${JSON.stringify([userId])}::jsonb OR m.mentions_everyone = true)
        GROUP BY m.channel_id
      `);

      // Parse results (db.execute returns rows directly per L007)
      type CountRow = { channelId: string; count: string | number };
      for (const row of unreadAfterResult as unknown as CountRow[]) {
        unreadAfterMap.set(row.channelId, Number(row.count));
      }
      for (const row of mentionAfterResult as unknown as CountRow[]) {
        mentionAfterMap.set(row.channelId, Number(row.count));
      }
    }

    // Build final results
    const unreadCounts: UnreadCount[] = serverChannels.map((channel) => {
      const readState = readStateMap.get(channel.id);

      let unreadCount: number;
      let mentionCount: number;

      if (!readState) {
        // No read state = first visit, all messages are unread
        unreadCount = totalCountMap.get(channel.id) || 0;
        mentionCount = totalMentionMap.get(channel.id) || 0;
      } else {
        // Has read state = only count messages after lastReadAt
        unreadCount = unreadAfterMap.get(channel.id) || 0;
        mentionCount = mentionAfterMap.get(channel.id) || 0;
      }

      return {
        channelId: channel.id,
        unreadCount,
        hasUnread: unreadCount > 0,
        mentionCount,
        hasMention: mentionCount > 0,
      };
    });

    return { ok: true, value: unreadCounts };
  } catch (error) {
    console.error("Failed to get unread counts:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get unread counts",
      },
    };
  }
}

/**
 * Initialize read state for a user joining a channel
 * Sets lastReadAt to now so they don't see old messages as unread
 */
export async function initializeReadState(
  channelId: string,
  userId: string,
): Promise<ReadStateResult<ChannelReadStateInfo>> {
  try {
    const now = new Date();

    // Upsert read state (only if not exists)
    const [readState] = await db
      .insert(channelReadState)
      .values({
        channelId,
        userId,
        lastReadAt: now,
        lastReadMessageId: null,
      })
      .onConflictDoNothing()
      .returning();

    // If conflict (already exists), fetch existing
    if (!readState) {
      const existing = await db.query.channelReadState.findFirst({
        where: and(
          eq(channelReadState.channelId, channelId),
          eq(channelReadState.userId, userId),
        ),
      });

      if (existing) {
        return {
          ok: true,
          value: {
            channelId: existing.channelId,
            userId: existing.userId,
            lastReadAt: existing.lastReadAt,
            lastReadMessageId: existing.lastReadMessageId,
          },
        };
      }
    }

    return {
      ok: true,
      value: {
        channelId,
        userId,
        lastReadAt: now,
        lastReadMessageId: null,
      },
    };
  } catch (error) {
    console.error("Failed to initialize read state:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to initialize read state",
      },
    };
  }
}
