// Read State business logic (F035: Unread Messages Separator)
// Tracks per-user read position in channels

import { db, channelReadState, channels, messages, members } from "@commune/db";
import { eq, and, gt, desc, isNull, sql } from "drizzle-orm";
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

    // Determine the message to mark as read
    let messageId = upToMessageId;
    let readAt = new Date();

    if (!messageId) {
      // Get the latest message in the channel
      const latestMessage = await db.query.messages.findFirst({
        where: and(
          eq(messages.channelId, channelId),
          isNull(messages.threadId), // Only channel messages, not thread replies
        ),
        orderBy: desc(messages.createdAt),
      });

      if (latestMessage) {
        messageId = latestMessage.id;
        readAt = latestMessage.createdAt;
      }
    } else {
      // Verify the message exists and get its timestamp
      const message = await db.query.messages.findFirst({
        where: eq(messages.id, messageId),
      });

      if (message) {
        readAt = message.createdAt;
      }
    }

    // Upsert read state
    const [readState] = await db
      .insert(channelReadState)
      .values({
        channelId,
        userId,
        lastReadAt: readAt,
        lastReadMessageId: messageId || null,
      })
      .onConflictDoUpdate({
        target: [channelReadState.channelId, channelReadState.userId],
        set: {
          lastReadAt: readAt,
          lastReadMessageId: messageId || null,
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

    // Find the first message after lastReadAt
    const firstUnread = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.channelId, channelId),
          isNull(messages.threadId), // Only channel messages
          gt(messages.createdAt, readState.lastReadAt),
          isNull(messages.deletedAt), // Skip deleted messages
        ),
      )
      .orderBy(messages.createdAt)
      .limit(1);

    if (firstUnread.length === 0 || !firstUnread[0]) {
      // All messages are read
      return { ok: true, value: null };
    }

    return { ok: true, value: firstUnread[0].id };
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

    // Get read states for all channels
    const readStates = await db.query.channelReadState.findMany({
      where: and(
        eq(channelReadState.userId, userId),
        sql`${channelReadState.channelId} IN (${sql.join(
          serverChannels.map((c) => sql`${c.id}`),
          sql`, `,
        )})`,
      ),
    });

    // Create a map for quick lookup
    const readStateMap = new Map(readStates.map((rs) => [rs.channelId, rs]));

    // Calculate unread counts for each channel
    const unreadCounts: UnreadCount[] = [];

    for (const channel of serverChannels) {
      const readState = readStateMap.get(channel.id);

      if (!readState) {
        // No read state = first visit, count all messages as unread
        const messageCount = await db
          .select({ count: sql<number>`count(*)` })
          .from(messages)
          .where(
            and(
              eq(messages.channelId, channel.id),
              isNull(messages.threadId),
              isNull(messages.deletedAt),
            ),
          );

        // F036: Count mentions in unread messages
        const mentionCount = await db
          .select({ count: sql<number>`count(*)` })
          .from(messages)
          .where(
            and(
              eq(messages.channelId, channel.id),
              isNull(messages.threadId),
              isNull(messages.deletedAt),
              sql`(${messages.mentionsUserIds}::jsonb @> ${JSON.stringify([userId])}::jsonb OR ${messages.mentionsEveryone} = true)`,
            ),
          );

        const count = messageCount[0]?.count || 0;
        const mentions = mentionCount[0]?.count || 0;
        unreadCounts.push({
          channelId: channel.id,
          unreadCount: count,
          hasUnread: count > 0,
          mentionCount: mentions,
          hasMention: mentions > 0,
        });
      } else {
        // Count messages after lastReadAt
        const messageCount = await db
          .select({ count: sql<number>`count(*)` })
          .from(messages)
          .where(
            and(
              eq(messages.channelId, channel.id),
              isNull(messages.threadId),
              isNull(messages.deletedAt),
              gt(messages.createdAt, readState.lastReadAt),
            ),
          );

        // F036: Count mentions in unread messages
        const mentionCount = await db
          .select({ count: sql<number>`count(*)` })
          .from(messages)
          .where(
            and(
              eq(messages.channelId, channel.id),
              isNull(messages.threadId),
              isNull(messages.deletedAt),
              gt(messages.createdAt, readState.lastReadAt),
              sql`(${messages.mentionsUserIds}::jsonb @> ${JSON.stringify([userId])}::jsonb OR ${messages.mentionsEveryone} = true)`,
            ),
          );

        const count = messageCount[0]?.count || 0;
        const mentions = mentionCount[0]?.count || 0;
        unreadCounts.push({
          channelId: channel.id,
          unreadCount: count,
          hasUnread: count > 0,
          mentionCount: mentions,
          hasMention: mentions > 0,
        });
      }
    }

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
