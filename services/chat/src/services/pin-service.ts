// Pin business logic (F016)
// Allows users with MANAGE_MESSAGES permission to pin up to 50 messages per channel

import { db, messages, channels, users } from '@commune/db';
import type { MessageRecord } from '@commune/db';
import { eq, and, isNotNull, isNull, desc, sql } from 'drizzle-orm';
import {
  checkMembership,
  checkManageMessagesPermission,
} from '../lib/permissions';

// Error types
export type PinErrorCode =
  | 'NOT_MEMBER'
  | 'PERMISSION_DENIED'
  | 'MESSAGE_NOT_FOUND'
  | 'MESSAGE_DELETED'
  | 'MESSAGE_ALREADY_PINNED'
  | 'MESSAGE_NOT_PINNED'
  | 'PIN_LIMIT_REACHED'
  | 'INVALID_INPUT';

export interface PinError {
  code: PinErrorCode;
  message: string;
}

export type PinResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: PinError };

// Public pinned message type
export interface PinnedMessageWithAuthor {
  id: string;
  channelId: string;
  content: string;
  pinnedAt: Date;
  pinnedBy: {
    id: string;
    username: string;
  };
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  createdAt: Date;
}

const PIN_LIMIT_PER_CHANNEL = 50;

/**
 * Wrapper for membership check
 */
async function checkMembershipWrap(
  userId: string,
  serverId: string
): Promise<PinResult<true>> {
  const result = await checkMembership(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code as PinErrorCode, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

/**
 * Wrapper for MANAGE_MESSAGES permission check
 */
async function checkManagePermission(
  userId: string,
  serverId: string
): Promise<PinResult<true>> {
  const result = await checkManageMessagesPermission(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: 'PERMISSION_DENIED', message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

/**
 * Get message with channel/server info
 */
async function getMessageWithChannel(
  messageId: string
): Promise<PinResult<{ message: MessageRecord; channelId: string; serverId: string }>> {
  const messageRecord = await db
    .select({
      message: messages,
      channel: channels,
    })
    .from(messages)
    .innerJoin(channels, eq(messages.channelId, channels.id))
    .where(eq(messages.id, messageId))
    .limit(1);

  const record = messageRecord[0];
  if (!record) {
    return {
      ok: false,
      error: { code: 'MESSAGE_NOT_FOUND', message: 'Message not found' },
    };
  }

  return {
    ok: true,
    value: {
      message: record.message,
      channelId: record.channel.id,
      serverId: record.channel.serverId,
    },
  };
}

/**
 * Pin a message (requires MANAGE_MESSAGES permission)
 * Enforces 50-message limit per channel
 */
export async function pinMessage(
  messageId: string,
  userId: string
): Promise<PinResult<{ messageId: string; channelId: string; serverId: string; pinnedAt: Date }>> {
  try {
    // Get message info
    const messageResult = await getMessageWithChannel(messageId);
    if (!messageResult.ok) return messageResult;

    const { message, channelId, serverId } = messageResult.value;

    // Check if message is deleted
    if (message.deletedAt) {
      return {
        ok: false,
        error: { code: 'MESSAGE_DELETED', message: 'Cannot pin a deleted message' },
      };
    }

    // Check if already pinned
    if (message.pinnedAt) {
      return {
        ok: false,
        error: { code: 'MESSAGE_ALREADY_PINNED', message: 'Message is already pinned' },
      };
    }

    // Check membership first
    const memberCheck = await checkMembershipWrap(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Check MANAGE_MESSAGES permission
    const permCheck = await checkManagePermission(userId, serverId);
    if (!permCheck.ok) return permCheck;

    // Check pin limit (50 per channel)
    const [pinCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(messages)
      .where(
        and(
          eq(messages.channelId, channelId),
          isNotNull(messages.pinnedAt),
          isNull(messages.deletedAt)
        )
      );

    if (pinCount && pinCount.count >= PIN_LIMIT_PER_CHANNEL) {
      return {
        ok: false,
        error: {
          code: 'PIN_LIMIT_REACHED',
          message: `Cannot pin more than ${PIN_LIMIT_PER_CHANNEL} messages per channel`,
        },
      };
    }

    // Pin the message
    const pinnedAt = new Date();
    await db
      .update(messages)
      .set({
        pinnedAt,
        pinnedBy: userId,
      })
      .where(eq(messages.id, messageId));

    return {
      ok: true,
      value: { messageId, channelId, serverId, pinnedAt },
    };
  } catch (error) {
    console.error('Failed to pin message:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to pin message' },
    };
  }
}

/**
 * Unpin a message (requires MANAGE_MESSAGES permission)
 */
export async function unpinMessage(
  messageId: string,
  userId: string
): Promise<PinResult<{ messageId: string; channelId: string; serverId: string }>> {
  try {
    // Get message info
    const messageResult = await getMessageWithChannel(messageId);
    if (!messageResult.ok) return messageResult;

    const { message, channelId, serverId } = messageResult.value;

    // Check if message is pinned
    if (!message.pinnedAt) {
      return {
        ok: false,
        error: { code: 'MESSAGE_NOT_PINNED', message: 'Message is not pinned' },
      };
    }

    // Check membership first
    const memberCheck = await checkMembershipWrap(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Check MANAGE_MESSAGES permission
    const permCheck = await checkManagePermission(userId, serverId);
    if (!permCheck.ok) return permCheck;

    // Unpin the message
    await db
      .update(messages)
      .set({
        pinnedAt: null,
        pinnedBy: null,
      })
      .where(eq(messages.id, messageId));

    return {
      ok: true,
      value: { messageId, channelId, serverId },
    };
  } catch (error) {
    console.error('Failed to unpin message:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to unpin message' },
    };
  }
}

/**
 * Get all pinned messages for a channel
 * Returns messages ordered by pin time (newest first)
 */
export async function getPinnedMessages(
  channelId: string,
  userId: string
): Promise<PinResult<PinnedMessageWithAuthor[]>> {
  try {
    // Get channel info
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'Channel not found' },
      };
    }

    // Check membership
    const memberCheck = await checkMembershipWrap(userId, channel.serverId);
    if (!memberCheck.ok) return memberCheck;

    // Fetch pinned messages with author and pinner info
    // Note: We use a raw SQL join because Drizzle doesn't support aliasing the second user join
    // This query fetches messages.*, users (author), and users (pinner) in one query
    const pinnedMessages = await db.execute(
      sql`
        SELECT
          m.id,
          m.channel_id,
          m.content,
          m.pinned_at,
          m.pinned_by,
          m.created_at as message_created_at,
          m.author_id,
          author.id as author_id,
          author.username as author_username,
          author.display_name as author_display_name,
          author.avatar_url as author_avatar_url,
          pinner.id as pinner_id,
          pinner.username as pinner_username
        FROM messages m
        INNER JOIN users author ON m.author_id = author.id
        LEFT JOIN users pinner ON m.pinned_by = pinner.id
        WHERE m.channel_id = ${channelId}
          AND m.pinned_at IS NOT NULL
          AND m.deleted_at IS NULL
        ORDER BY m.pinned_at DESC
        LIMIT ${PIN_LIMIT_PER_CHANNEL}
      `
    );

    // Transform to public type
    interface RawPin {
      id: string;
      content: string;
      pinned_at: Date;
      author_username: string;
      author_display_name: string | null;
      author_avatar_url: string | null;
      pinner_username: string | null;
      message_created_at: Date;
      author_id: string;
      pinner_id: string | null;
    }

    const result: PinnedMessageWithAuthor[] = (pinnedMessages as unknown as RawPin[]).map((row) => ({
      id: row.id,
      channelId,
      content: row.content,
      pinnedAt: row.pinned_at,
      pinnedBy: {
        id: row.pinner_id || '',
        username: row.pinner_username || 'Unknown',
      },
      author: {
        id: row.author_id,
        username: row.author_username,
        displayName: row.author_display_name || row.author_username,
        avatarUrl: row.author_avatar_url,
      },
      createdAt: row.message_created_at,
    }));

    return { ok: true, value: result };
  } catch (error) {
    console.error('Failed to get pinned messages:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to fetch pinned messages' },
    };
  }
}

/**
 * Check if a message is pinned (lightweight check for UI badges)
 */
export async function isMessagePinned(messageId: string): Promise<boolean> {
  try {
    const message = await db.query.messages.findFirst({
      where: eq(messages.id, messageId),
      columns: { pinnedAt: true },
    });
    return message?.pinnedAt !== null;
  } catch (error) {
    console.error('Failed to check if message is pinned:', error);
    return false;
  }
}

/**
 * Batch check if messages are pinned (for displaying badges on messages)
 */
export async function areMessagesPinned(messageIds: string[]): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();

  if (messageIds.length === 0) {
    return result;
  }

  try {
    const pinnedMessages = await db
      .select({
        id: messages.id,
        pinnedAt: messages.pinnedAt,
      })
      .from(messages)
      .where(sql`${messages.id} IN (${sql.join(messageIds.map((id) => sql`${id}`), sql`, `)})`);

    for (const msg of pinnedMessages) {
      result.set(msg.id, msg.pinnedAt !== null);
    }

    // Set false for messages not found
    for (const id of messageIds) {
      if (!result.has(id)) {
        result.set(id, false);
      }
    }

    return result;
  } catch (error) {
    console.error('Failed to batch check pinned messages:', error);
    return result;
  }
}
