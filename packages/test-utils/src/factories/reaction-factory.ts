// Reaction factories for creating test data

import { testDb } from "../db";
import {
  messageReactions,
  dmMessageReactions,
  type MessageReactionRecord,
  type DMMessageReactionRecord,
} from "@commune/db";
import { and, eq } from "drizzle-orm";

export interface CreateTestReactionOptions {
  messageId: string;
  userId: string;
  emoji?: string;
}

const DEFAULT_EMOJIS = ["👍", "❤️", "😂", "🎉", "🔥", "👀", "💯", "🙌"];
let reactionCounter = 0;

/**
 * Create a test reaction on a channel message
 */
export async function createTestReaction(
  options: CreateTestReactionOptions,
): Promise<MessageReactionRecord> {
  reactionCounter++;

  const emoji =
    options.emoji ?? DEFAULT_EMOJIS[reactionCounter % DEFAULT_EMOJIS.length]!;

  const [reaction] = await testDb
    .insert(messageReactions)
    .values({
      messageId: options.messageId,
      userId: options.userId,
      emoji,
    })
    .returning();

  if (!reaction) {
    throw new Error("Failed to create test reaction");
  }

  return reaction;
}

/**
 * Create a test reaction on a DM message
 */
export async function createTestDMReaction(
  options: CreateTestReactionOptions,
): Promise<DMMessageReactionRecord> {
  reactionCounter++;

  const emoji =
    options.emoji ?? DEFAULT_EMOJIS[reactionCounter % DEFAULT_EMOJIS.length]!;

  const [reaction] = await testDb
    .insert(dmMessageReactions)
    .values({
      messageId: options.messageId,
      userId: options.userId,
      emoji,
    })
    .returning();

  if (!reaction) {
    throw new Error("Failed to create test DM reaction");
  }

  return reaction;
}

/**
 * Get a user's reaction on a message (if any)
 */
export async function getTestReaction(
  messageId: string,
  userId: string,
): Promise<MessageReactionRecord | undefined> {
  return testDb.query.messageReactions.findFirst({
    where: and(
      eq(messageReactions.messageId, messageId),
      eq(messageReactions.userId, userId),
    ),
  });
}

/**
 * Get all reactions for a message
 */
export async function getTestReactionsForMessage(
  messageId: string,
): Promise<MessageReactionRecord[]> {
  return testDb
    .select()
    .from(messageReactions)
    .where(eq(messageReactions.messageId, messageId));
}

/**
 * Reset counters (call between test suites if needed)
 */
export function resetReactionCounters(): void {
  reactionCounter = 0;
}
