// Reaction business logic (F012)

import { db, messages, messageReactions, users, channels } from "@commune/db";
import type { MessageReactionRecord } from "@commune/db";
import { eq, and, sql } from "drizzle-orm";
import type { ReactionSummary } from "@commune/types";
import {
  checkMembership,
  checkAddReactionsPermission,
  checkManageMessagesPermission,
} from "../lib/permissions";

// Error types
export type ReactionErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "MESSAGE_NOT_FOUND"
  | "REACTION_NOT_FOUND"
  | "INVALID_EMOJI";

export interface ReactionError {
  code: ReactionErrorCode;
  message: string;
}

export type ReactionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ReactionError };

// Public reaction type
export interface ReactionWithUser {
  id: string;
  messageId: string;
  emoji: string;
  userId: string;
  username: string;
  createdAt: Date;
}

// Result type for addReaction including replaced reaction info
export interface AddReactionResult extends ReactionWithUser {
  serverId: string;
  channelId: string;
  replacedEmoji?: string; // If user had a different reaction, this is the old emoji
}

/**
 * Validate emoji - basic validation for now
 * In the future, could use a proper emoji regex or whitelist
 */
function isValidEmoji(emoji: string): boolean {
  // Allow emojis up to 32 chars (for emoji sequences with variation selectors)
  // and ensure it's not empty
  return emoji.length > 0 && emoji.length <= 32;
}

/**
 * Get message with channel/server info
 */
async function getMessageWithServer(
  messageId: string,
): Promise<
  ReactionResult<{ messageId: string; channelId: string; serverId: string }>
> {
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
      error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
    };
  }

  // Check if message is deleted
  if (record.message.deletedAt) {
    return {
      ok: false,
      error: {
        code: "MESSAGE_NOT_FOUND",
        message: "Cannot react to a deleted message",
      },
    };
  }

  return {
    ok: true,
    value: {
      messageId: record.message.id,
      channelId: record.channel.id,
      serverId: record.channel.serverId,
    },
  };
}

/**
 * Wrapper for ADD_REACTIONS permission check
 */
async function checkAddReaction(
  userId: string,
  serverId: string,
): Promise<ReactionResult<true>> {
  const result = await checkAddReactionsPermission(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

/**
 * Wrapper for MANAGE_MESSAGES permission check
 */
async function checkManageReactions(
  userId: string,
  serverId: string,
): Promise<ReactionResult<true>> {
  const result = await checkManageMessagesPermission(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

// ============ Reaction Operations ============

/**
 * Add a reaction to a message
 * One reaction per user per message - if user already has a reaction, it's replaced
 * Returns info about the replaced reaction (if any) so caller can emit removal event
 */
export async function addReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<ReactionResult<AddReactionResult>> {
  try {
    // Validate emoji
    if (!isValidEmoji(emoji)) {
      return {
        ok: false,
        error: { code: "INVALID_EMOJI", message: "Invalid emoji" },
      };
    }

    // Get message info
    const messageResult = await getMessageWithServer(messageId);
    if (!messageResult.ok) return messageResult;

    const { serverId, channelId } = messageResult.value;

    // Check ADD_REACTIONS permission
    const permCheck = await checkAddReaction(userId, serverId);
    if (!permCheck.ok) return permCheck;

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return {
        ok: false,
        error: { code: "NOT_MEMBER", message: "User not found" },
      };
    }

    // Check if user already has a reaction on this message
    const existingReaction = await db.query.messageReactions.findFirst({
      where: and(
        eq(messageReactions.messageId, messageId),
        eq(messageReactions.userId, userId),
      ),
    });

    let replacedEmoji: string | undefined;

    if (existingReaction) {
      // User already has a reaction
      if (existingReaction.emoji === emoji) {
        // Same emoji - return existing (idempotent)
        return {
          ok: true,
          value: {
            id: existingReaction.id,
            messageId: existingReaction.messageId,
            emoji: existingReaction.emoji,
            userId: existingReaction.userId,
            username: user.username,
            createdAt: existingReaction.createdAt,
            serverId,
            channelId,
          },
        };
      }
      // Different emoji - we'll replace it
      replacedEmoji = existingReaction.emoji;
    }

    // Upsert reaction (replace if exists, insert if not)
    const [reaction] = await db
      .insert(messageReactions)
      .values({
        messageId,
        userId,
        emoji,
      })
      .onConflictDoUpdate({
        target: [messageReactions.messageId, messageReactions.userId],
        set: { emoji, createdAt: new Date() },
      })
      .returning();

    if (!reaction) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Failed to add reaction" },
      };
    }

    return {
      ok: true,
      value: {
        id: reaction.id,
        messageId: reaction.messageId,
        emoji: reaction.emoji,
        userId: reaction.userId,
        username: user.username,
        createdAt: reaction.createdAt,
        serverId,
        channelId,
        replacedEmoji,
      },
    };
  } catch (error) {
    console.error("Failed to add reaction:", error);
    return {
      ok: false,
      error: { code: "INVALID_EMOJI", message: "Failed to add reaction" },
    };
  }
}

/**
 * Remove a reaction from a message
 * User can remove their own reactions
 * MANAGE_MESSAGES permission allows removing others' reactions
 */
export async function removeReaction(
  messageId: string,
  userId: string,
  emoji: string,
  targetUserId?: string,
): Promise<
  ReactionResult<{
    messageId: string;
    channelId: string;
    serverId: string;
    emoji: string;
    userId: string;
  }>
> {
  try {
    // Get message info
    const messageResult = await getMessageWithServer(messageId);
    if (!messageResult.ok) return messageResult;

    const { serverId, channelId } = messageResult.value;

    // Determine whose reaction to remove
    const reactionOwnerId = targetUserId || userId;
    const isRemovingOwnReaction = reactionOwnerId === userId;

    // If removing someone else's reaction, check MANAGE_MESSAGES permission
    if (!isRemovingOwnReaction) {
      const permCheck = await checkManageReactions(userId, serverId);
      if (!permCheck.ok) {
        return {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            message:
              "You can only remove your own reactions or need MANAGE_MESSAGES permission",
          },
        };
      }
    } else {
      // Check membership at minimum
      const memberCheck = await checkMembership(userId, serverId);
      if (!memberCheck.ok) {
        return {
          ok: false,
          error: {
            code: memberCheck.error.code,
            message: memberCheck.error.message,
          },
        };
      }
    }

    // Find and delete the reaction
    const [deleted] = await db
      .delete(messageReactions)
      .where(
        and(
          eq(messageReactions.messageId, messageId),
          eq(messageReactions.userId, reactionOwnerId),
          eq(messageReactions.emoji, emoji),
        ),
      )
      .returning();

    if (!deleted) {
      return {
        ok: false,
        error: { code: "REACTION_NOT_FOUND", message: "Reaction not found" },
      };
    }

    return {
      ok: true,
      value: {
        messageId,
        channelId,
        serverId,
        emoji,
        userId: reactionOwnerId,
      },
    };
  } catch (error) {
    console.error("Failed to remove reaction:", error);
    return {
      ok: false,
      error: {
        code: "REACTION_NOT_FOUND",
        message: "Failed to remove reaction",
      },
    };
  }
}

/**
 * Get all reactions for a message, aggregated by emoji
 */
export async function getMessageReactions(
  messageId: string,
  currentUserId: string,
): Promise<ReactionResult<ReactionSummary[]>> {
  try {
    // Get message info to verify access
    const messageResult = await getMessageWithServer(messageId);
    if (!messageResult.ok) return messageResult;

    const { serverId } = messageResult.value;

    // Check membership
    const memberCheck = await checkMembership(currentUserId, serverId);
    if (!memberCheck.ok) {
      return {
        ok: false,
        error: {
          code: memberCheck.error.code,
          message: memberCheck.error.message,
        },
      };
    }

    // Get all reactions for this message
    const reactions = await db
      .select({
        emoji: messageReactions.emoji,
        userId: messageReactions.userId,
      })
      .from(messageReactions)
      .where(eq(messageReactions.messageId, messageId));

    // Aggregate by emoji
    const emojiMap = new Map<string, { count: number; userIds: string[] }>();
    for (const reaction of reactions) {
      const existing = emojiMap.get(reaction.emoji) || {
        count: 0,
        userIds: [],
      };
      existing.count++;
      existing.userIds.push(reaction.userId);
      emojiMap.set(reaction.emoji, existing);
    }

    // Transform to ReactionSummary
    const summaries: ReactionSummary[] = [];
    for (const [emoji, data] of emojiMap.entries()) {
      summaries.push({
        emoji,
        count: data.count,
        userIds: data.userIds.slice(0, 10), // Limit to first 10 users
        hasReacted: data.userIds.includes(currentUserId),
      });
    }

    return { ok: true, value: summaries };
  } catch (error) {
    console.error("Failed to get message reactions:", error);
    return {
      ok: false,
      error: { code: "MESSAGE_NOT_FOUND", message: "Failed to get reactions" },
    };
  }
}

/**
 * Batch load reactions for multiple messages (to avoid N+1 queries)
 */
export async function getReactionsForMessages(
  messageIds: string[],
  currentUserId: string,
): Promise<Map<string, ReactionSummary[]>> {
  const result = new Map<string, ReactionSummary[]>();

  if (messageIds.length === 0) {
    return result;
  }

  try {
    // Get all reactions for all messages in one query
    const reactions = await db
      .select({
        messageId: messageReactions.messageId,
        emoji: messageReactions.emoji,
        userId: messageReactions.userId,
      })
      .from(messageReactions)
      .where(
        sql`${messageReactions.messageId} IN (${sql.join(
          messageIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );

    // Group by messageId, then aggregate by emoji
    const messageMap = new Map<
      string,
      Map<string, { count: number; userIds: string[] }>
    >();

    for (const reaction of reactions) {
      if (!messageMap.has(reaction.messageId)) {
        messageMap.set(reaction.messageId, new Map());
      }

      const emojiMap = messageMap.get(reaction.messageId)!;
      const existing = emojiMap.get(reaction.emoji) || {
        count: 0,
        userIds: [],
      };
      existing.count++;
      existing.userIds.push(reaction.userId);
      emojiMap.set(reaction.emoji, existing);
    }

    // Transform to ReactionSummary for each message
    for (const [messageId, emojiMap] of messageMap.entries()) {
      const summaries: ReactionSummary[] = [];
      for (const [emoji, data] of emojiMap.entries()) {
        summaries.push({
          emoji,
          count: data.count,
          userIds: data.userIds.slice(0, 10),
          hasReacted: data.userIds.includes(currentUserId),
        });
      }
      result.set(messageId, summaries);
    }

    return result;
  } catch (error) {
    console.error("Failed to batch load reactions:", error);
    return result;
  }
}
