// Pin business logic (F016)
// Allows users with MANAGE_MESSAGES permission to pin up to 50 messages per channel

import { db, messages } from "@commune/db";
import { and, isNotNull, isNull, sql, eq } from "drizzle-orm";
import { Permissions } from "@commune/types";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import {
  checkChannelPerm,
  getMessageWithChannel,
} from "../../platform/data-helpers";
import { createAuditLog } from "../admin/audit-service";

const log = getLogger(["commune", "gateway", "pins"]);

// Error types
export type PinErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "MESSAGE_NOT_FOUND"
  | "MESSAGE_DELETED"
  | "MESSAGE_ALREADY_PINNED"
  | "MESSAGE_NOT_PINNED"
  | "PIN_LIMIT_REACHED"
  | "INVALID_INPUT";

export type PinResult<T> = Result<T, PinErrorCode>;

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
 * Pin a message (requires MANAGE_MESSAGES permission)
 * Enforces 50-message limit per channel
 */
export async function pinMessage(
  messageId: string,
  userId: string,
): Promise<
  PinResult<{
    messageId: string;
    channelId: string;
    serverId: string;
    pinnedAt: Date;
  }>
> {
  try {
    // Get message info
    const messageResult = await getMessageWithChannel(messageId);
    if (!messageResult.ok) return messageResult;

    const { message, channelId, serverId } = messageResult.value;

    // Check if message is deleted
    if (message.deletedAt) {
      return err("MESSAGE_DELETED", "Cannot pin a deleted message");
    }

    // Check if already pinned
    if (message.pinnedAt) {
      return err("MESSAGE_ALREADY_PINNED", "Message is already pinned");
    }

    // Check MANAGE_MESSAGES permission (channel-level, includes membership check)
    const permCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.MANAGE_MESSAGES,
      "You do not have permission to manage messages",
    );
    if (!permCheck.ok) return permCheck;

    // Check pin limit (50 per channel)
    const [pinCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(messages)
      .where(
        and(
          eq(messages.channelId, channelId),
          isNotNull(messages.pinnedAt),
          isNull(messages.deletedAt),
        ),
      );

    if (pinCount && pinCount.count >= PIN_LIMIT_PER_CHANNEL) {
      return err(
        "PIN_LIMIT_REACHED",
        `Cannot pin more than ${PIN_LIMIT_PER_CHANNEL} messages per channel`,
      );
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

    // Create audit log entry (F017)
    await createAuditLog(serverId, userId, "MESSAGE_PIN", {
      targetType: "message",
      targetId: messageId,
      changes: {
        after: { channelId, pinnedAt: pinnedAt.toISOString() },
      },
    });

    return ok({ messageId, channelId, serverId, pinnedAt });
  } catch (error) {
    log.error("Failed to pin message", { error });
    return err("INVALID_INPUT", "Failed to pin message");
  }
}

/**
 * Unpin a message (requires MANAGE_MESSAGES permission)
 */
export async function unpinMessage(
  messageId: string,
  userId: string,
): Promise<
  PinResult<{ messageId: string; channelId: string; serverId: string }>
> {
  try {
    // Get message info
    const messageResult = await getMessageWithChannel(messageId);
    if (!messageResult.ok) return messageResult;

    const { message, channelId, serverId } = messageResult.value;

    // Check if message is pinned
    if (!message.pinnedAt) {
      return err("MESSAGE_NOT_PINNED", "Message is not pinned");
    }

    // Check MANAGE_MESSAGES permission (channel-level, includes membership check)
    const permCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.MANAGE_MESSAGES,
      "You do not have permission to manage messages",
    );
    if (!permCheck.ok) return permCheck;

    // Unpin the message
    await db
      .update(messages)
      .set({
        pinnedAt: null,
        pinnedBy: null,
      })
      .where(eq(messages.id, messageId));

    // Create audit log entry (F017)
    await createAuditLog(serverId, userId, "MESSAGE_UNPIN", {
      targetType: "message",
      targetId: messageId,
      changes: {
        before: {
          channelId,
          pinnedAt: message.pinnedAt
            ? message.pinnedAt.toISOString()
            : undefined,
        },
      },
    });

    return ok({ messageId, channelId, serverId });
  } catch (error) {
    log.error("Failed to unpin message", { error });
    return err("INVALID_INPUT", "Failed to unpin message");
  }
}

/**
 * Get all pinned messages for a channel
 * Returns messages ordered by pin time (newest first)
 */
export async function getPinnedMessages(
  channelId: string,
  userId: string,
): Promise<PinResult<PinnedMessageWithAuthor[]>> {
  try {
    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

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
        INNER JOIN actors author ON m.author_id = author.id
        LEFT JOIN actors pinner ON m.pinned_by = pinner.id
        WHERE m.channel_id = ${channelId}
          AND m.pinned_at IS NOT NULL
          AND m.deleted_at IS NULL
        ORDER BY m.pinned_at DESC
        LIMIT ${PIN_LIMIT_PER_CHANNEL}
      `,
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

    const result: PinnedMessageWithAuthor[] = (
      pinnedMessages as unknown as RawPin[]
    ).map((row) => ({
      id: row.id,
      channelId,
      content: row.content,
      pinnedAt: row.pinned_at,
      pinnedBy: {
        id: row.pinner_id || "",
        username: row.pinner_username || "Unknown",
      },
      author: {
        id: row.author_id,
        username: row.author_username,
        displayName: row.author_display_name || row.author_username,
        avatarUrl: row.author_avatar_url,
      },
      createdAt: row.message_created_at,
    }));

    return ok(result);
  } catch (error) {
    log.error("Failed to get pinned messages", { error });
    return err("INVALID_INPUT", "Failed to fetch pinned messages");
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
    log.error("Failed to check if message is pinned", { error });
    return false;
  }
}

/**
 * Batch check if messages are pinned (for displaying badges on messages)
 */
export async function areMessagesPinned(
  messageIds: string[],
): Promise<Map<string, boolean>> {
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
      .where(
        sql`${messages.id} IN (${sql.join(
          messageIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );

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
    log.error("Failed to batch check pinned messages", { error });
    return result;
  }
}
