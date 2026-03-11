// DM Reaction business logic (F013)
// Phase 2.3: Merged from services/chat/src/services/dm-reaction-service.ts
// Phase 2.8: Import shared helpers from DM service module
// Emoji reactions on DM messages

import { db, users, dmMessages, dmMessageReactions } from "@commune/db";
import { eq, and, inArray } from "drizzle-orm";
import type { ReactionSummary } from "@commune/types";
import { getRedis } from "@commune/utils/redis";
import { checkParticipant, getParticipantIds } from "../dms/service";

// Error types
export type DMReactionErrorCode =
  | "NOT_PARTICIPANT"
  | "MESSAGE_NOT_FOUND"
  | "INVALID_EMOJI"
  | "INVALID_INPUT";

export interface DMReactionError {
  code: DMReactionErrorCode;
  message: string;
}

export type DMReactionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: DMReactionError };

// Constants
const MAX_EMOJI_LENGTH = 32;

// Validate emoji (basic validation - single emoji or shortcode)
function isValidEmoji(emoji: string): boolean {
  if (!emoji || emoji.length === 0 || emoji.length > MAX_EMOJI_LENGTH) {
    return false;
  }
  // Allow Unicode emoji or text shortcodes like :smile:
  return true;
}

// ============ DM Pub/Sub Helpers ============
// Inline Redis publishing (matches original dm-pubsub pattern)

async function publishDMReactionAdded(
  conversationId: string,
  messageId: string,
  emoji: string,
  userId: string,
  username: string,
): Promise<void> {
  const redis = getRedis();
  const event = {
    type: "dm:reaction:added",
    conversationId,
    messageId,
    emoji,
    userId,
    username,
  };
  const channel = `dm:${conversationId}`;
  await redis.publish(channel, JSON.stringify(event));
}

async function publishDMReactionRemoved(
  conversationId: string,
  messageId: string,
  emoji: string,
  userId: string,
): Promise<void> {
  const redis = getRedis();
  const event = {
    type: "dm:reaction:removed",
    conversationId,
    messageId,
    emoji,
    userId,
  };
  const channel = `dm:${conversationId}`;
  await redis.publish(channel, JSON.stringify(event));
}

// ============ DM Reaction Operations ============

/**
 * Add a reaction to a DM message
 * One reaction per user per message - if user already has a reaction, it's replaced
 */
export async function addDMReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<
  DMReactionResult<{ conversationId: string; participantIds: string[] }>
> {
  try {
    // Validate emoji
    if (!isValidEmoji(emoji)) {
      return {
        ok: false,
        error: { code: "INVALID_EMOJI", message: "Invalid emoji" },
      };
    }

    // Get message and verify it exists
    const message = await db.query.dmMessages.findFirst({
      where: eq(dmMessages.id, messageId),
    });

    if (!message) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Check if user is participant in the conversation
    const participantCheck = await checkParticipant(
      userId,
      message.conversationId,
    );
    if (!participantCheck.ok) {
      return {
        ok: false,
        error: {
          code: "NOT_PARTICIPANT",
          message: participantCheck.error.message,
        },
      };
    }

    // Get user for username
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "User not found" },
      };
    }

    // Check if user already has a reaction on this message
    const existingReaction = await db.query.dmMessageReactions.findFirst({
      where: and(
        eq(dmMessageReactions.messageId, messageId),
        eq(dmMessageReactions.userId, userId),
      ),
    });

    // Get participant IDs for broadcasting
    const participantIds = await getParticipantIds(message.conversationId);

    if (existingReaction) {
      // User already has a reaction
      if (existingReaction.emoji === emoji) {
        // Same emoji - return success (idempotent)
        return {
          ok: true,
          value: { conversationId: message.conversationId, participantIds },
        };
      }

      // Different emoji - publish removal event for old emoji
      await publishDMReactionRemoved(
        message.conversationId,
        messageId,
        existingReaction.emoji,
        userId,
      );
    }

    // Upsert reaction (replace if exists, insert if not)
    await db
      .insert(dmMessageReactions)
      .values({
        messageId,
        userId,
        emoji,
      })
      .onConflictDoUpdate({
        target: [dmMessageReactions.messageId, dmMessageReactions.userId],
        set: { emoji, createdAt: new Date() },
      });

    // Publish reaction:added event
    await publishDMReactionAdded(
      message.conversationId,
      messageId,
      emoji,
      userId,
      user.username,
    );

    return {
      ok: true,
      value: { conversationId: message.conversationId, participantIds },
    };
  } catch (error) {
    console.error("Failed to add DM reaction:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to add reaction" },
    };
  }
}

/**
 * Remove a reaction from a DM message
 */
export async function removeDMReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<
  DMReactionResult<{ conversationId: string; participantIds: string[] }>
> {
  try {
    // Validate emoji
    if (!isValidEmoji(emoji)) {
      return {
        ok: false,
        error: { code: "INVALID_EMOJI", message: "Invalid emoji" },
      };
    }

    // Get message and verify it exists
    const message = await db.query.dmMessages.findFirst({
      where: eq(dmMessages.id, messageId),
    });

    if (!message) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Check if user is participant in the conversation
    const participantCheck = await checkParticipant(
      userId,
      message.conversationId,
    );
    if (!participantCheck.ok) {
      return {
        ok: false,
        error: {
          code: "NOT_PARTICIPANT",
          message: participantCheck.error.message,
        },
      };
    }

    // Delete the reaction
    await db
      .delete(dmMessageReactions)
      .where(
        and(
          eq(dmMessageReactions.messageId, messageId),
          eq(dmMessageReactions.userId, userId),
          eq(dmMessageReactions.emoji, emoji),
        ),
      );

    // Get participant IDs for broadcasting
    const participantIds = await getParticipantIds(message.conversationId);

    // Publish reaction:removed event
    await publishDMReactionRemoved(
      message.conversationId,
      messageId,
      emoji,
      userId,
    );

    return {
      ok: true,
      value: { conversationId: message.conversationId, participantIds },
    };
  } catch (error) {
    console.error("Failed to remove DM reaction:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to remove reaction" },
    };
  }
}

/**
 * Get reactions for a DM message
 */
export async function getDMReactions(
  messageId: string,
  userId: string,
): Promise<DMReactionResult<ReactionSummary[]>> {
  try {
    // Get message to check permissions
    const message = await db.query.dmMessages.findFirst({
      where: eq(dmMessages.id, messageId),
    });

    if (!message) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Check if user is participant
    const participantCheck = await checkParticipant(
      userId,
      message.conversationId,
    );
    if (!participantCheck.ok) {
      return {
        ok: false,
        error: {
          code: "NOT_PARTICIPANT",
          message: participantCheck.error.message,
        },
      };
    }

    // Get all reactions for this message
    const reactions = await db
      .select()
      .from(dmMessageReactions)
      .where(eq(dmMessageReactions.messageId, messageId));

    // Group by emoji
    const emojiMap = new Map<
      string,
      { count: number; userIds: string[]; hasReacted: boolean }
    >();

    for (const reaction of reactions) {
      const existing = emojiMap.get(reaction.emoji);
      if (existing) {
        existing.count++;
        existing.userIds.push(reaction.userId);
        if (reaction.userId === userId) {
          existing.hasReacted = true;
        }
      } else {
        emojiMap.set(reaction.emoji, {
          count: 1,
          userIds: [reaction.userId],
          hasReacted: reaction.userId === userId,
        });
      }
    }

    // Convert to array
    const summaries: ReactionSummary[] = [];
    for (const [emoji, data] of emojiMap) {
      summaries.push({
        emoji,
        count: data.count,
        userIds: data.userIds,
        hasReacted: data.hasReacted,
      });
    }

    return { ok: true, value: summaries };
  } catch (error) {
    console.error("Failed to get DM reactions:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get reactions" },
    };
  }
}

/**
 * Batch load reactions for multiple DM messages
 * Used to avoid N+1 queries when loading message lists
 */
export async function getDMReactionsForMessages(
  messageIds: string[],
  currentUserId: string,
): Promise<Map<string, ReactionSummary[]>> {
  const result = new Map<string, ReactionSummary[]>();

  if (messageIds.length === 0) {
    return result;
  }

  try {
    // Get all reactions for these messages in one query
    const reactions = await db
      .select()
      .from(dmMessageReactions)
      .where(inArray(dmMessageReactions.messageId, messageIds));

    // Group by message ID, then by emoji
    const messageReactionsMap = new Map<
      string,
      Map<string, { count: number; userIds: string[]; hasReacted: boolean }>
    >();

    for (const reaction of reactions) {
      let messageMap = messageReactionsMap.get(reaction.messageId);
      if (!messageMap) {
        messageMap = new Map();
        messageReactionsMap.set(reaction.messageId, messageMap);
      }

      const existing = messageMap.get(reaction.emoji);
      if (existing) {
        existing.count++;
        existing.userIds.push(reaction.userId);
        if (reaction.userId === currentUserId) {
          existing.hasReacted = true;
        }
      } else {
        messageMap.set(reaction.emoji, {
          count: 1,
          userIds: [reaction.userId],
          hasReacted: reaction.userId === currentUserId,
        });
      }
    }

    // Convert to ReactionSummary arrays
    for (const [messageId, emojiMap] of messageReactionsMap) {
      const summaries: ReactionSummary[] = [];
      for (const [emoji, data] of emojiMap) {
        summaries.push({
          emoji,
          count: data.count,
          userIds: data.userIds,
          hasReacted: data.hasReacted,
        });
      }
      result.set(messageId, summaries);
    }

    return result;
  } catch (error) {
    console.error("Failed to batch load DM reactions:", error);
    return result;
  }
}
