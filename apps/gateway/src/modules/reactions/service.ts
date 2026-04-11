// Reaction business logic (F012)
// Phase 2.3: Merged from services/chat/src/services/reaction-service.ts

import { db, messageReactions, actors } from "@commune/db";
import { eq, and, sql } from "drizzle-orm";
import type { ReactionSummary } from "@commune/types";
import { Permissions } from "@commune/types";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import {
  checkChannelPerm,
  getMessageWithChannel,
} from "../../platform/data-helpers";

const log = getLogger(["commune", "gateway", "reactions"]);

// Error types
export type ReactionErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "MESSAGE_NOT_FOUND"
  | "REACTION_NOT_FOUND"
  | "INVALID_EMOJI";

export type ReactionResult<T> = Result<T, ReactionErrorCode>;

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
 * Get a non-deleted message with channel/server info.
 * Wraps the shared getMessageWithChannel helper with a deletedAt check.
 */
async function getValidMessage(
  messageId: string,
): Promise<
  ReactionResult<{ messageId: string; channelId: string; serverId: string }>
> {
  const result = await getMessageWithChannel(messageId);
  if (!result.ok) return result;
  if (result.value.message.deletedAt) {
    return err("MESSAGE_NOT_FOUND", "Cannot react to a deleted message");
  }
  return ok({
    messageId: result.value.message.id,
    channelId: result.value.channelId,
    serverId: result.value.serverId,
  });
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
      return err("INVALID_EMOJI", "Invalid emoji");
    }

    // Get message info
    const messageResult = await getValidMessage(messageId);
    if (!messageResult.ok) return messageResult;

    const { serverId, channelId } = messageResult.value;

    // Check ADD_REACTIONS permission (channel-level)
    const permCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.ADD_REACTIONS,
      "You do not have permission to add reactions",
    );
    if (!permCheck.ok) return permCheck;

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(actors.id, userId),
    });

    if (!user) {
      return err("NOT_MEMBER", "User not found");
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
        return ok({
          id: existingReaction.id,
          messageId: existingReaction.messageId,
          emoji: existingReaction.emoji,
          userId: existingReaction.userId,
          username: user.username,
          createdAt: existingReaction.createdAt,
          serverId,
          channelId,
        });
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
      return err("MESSAGE_NOT_FOUND", "Failed to add reaction");
    }

    return ok({
      id: reaction.id,
      messageId: reaction.messageId,
      emoji: reaction.emoji,
      userId: reaction.userId,
      username: user.username,
      createdAt: reaction.createdAt,
      serverId,
      channelId,
      replacedEmoji,
    });
  } catch (error) {
    log.error("Failed to add reaction", { error });
    return err("INVALID_EMOJI", "Failed to add reaction");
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
    const messageResult = await getValidMessage(messageId);
    if (!messageResult.ok) return messageResult;

    const { serverId, channelId } = messageResult.value;

    // Determine whose reaction to remove
    const reactionOwnerId = targetUserId || userId;
    const isRemovingOwnReaction = reactionOwnerId === userId;

    // If removing someone else's reaction, check MANAGE_MESSAGES permission (channel-level)
    if (!isRemovingOwnReaction) {
      const permCheck = await checkChannelPerm(
        userId,
        channelId,
        Permissions.MANAGE_MESSAGES,
        "You do not have permission to manage messages",
      );
      if (!permCheck.ok) {
        return err(
          "PERMISSION_DENIED",
          "You can only remove your own reactions or need MANAGE_MESSAGES permission",
        );
      }
    } else {
      // Check VIEW_CHANNELS at minimum (channel-level membership check)
      const viewCheck = await checkChannelPerm(
        userId,
        channelId,
        Permissions.VIEW_CHANNELS,
        "You do not have permission to view this channel",
      );
      if (!viewCheck.ok) return viewCheck;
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
      return err("REACTION_NOT_FOUND", "Reaction not found");
    }

    return ok({
      messageId,
      channelId,
      serverId,
      emoji,
      userId: reactionOwnerId,
    });
  } catch (error) {
    log.error("Failed to remove reaction", { error });
    return err("REACTION_NOT_FOUND", "Failed to remove reaction");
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
    const messageResult = await getValidMessage(messageId);
    if (!messageResult.ok) return messageResult;

    const { channelId } = messageResult.value;

    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      currentUserId,
      channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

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

    return ok(summaries);
  } catch (error) {
    log.error("Failed to get message reactions", { error });
    return err("MESSAGE_NOT_FOUND", "Failed to get reactions");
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
    log.error("Failed to batch load reactions", { error });
    return result;
  }
}
