import type { ReactionSummary } from "@commune/types";

/**
 * Apply an optimistic reaction add (or toggle) to a message's reactions array.
 *
 * Enforces the "one reaction per user per message" rule:
 * - If the user already reacted with the same emoji → no-op (returns same reference).
 * - If the user already reacted with a different emoji → removes them from that
 *   reaction first, then adds them to the new one.
 *
 * Returns a new array reference; never mutates the input.
 */
export function applyReactionAdd(
  reactions: ReactionSummary[],
  emoji: string,
  userId: string,
): ReactionSummary[] {
  // Work on a shallow copy so callers get a new reference
  const result = [...reactions];

  // Check if the user already has any reaction on this message
  const userExistingIdx = result.findIndex((r) => r.userIds.includes(userId));

  if (userExistingIdx !== -1) {
    const userExistingReaction = result[userExistingIdx]!;

    if (userExistingReaction.emoji === emoji) {
      // User clicking the same emoji — idempotent, return original array unchanged
      return reactions;
    }

    // User switching to a different emoji — remove from the existing one
    if (userExistingReaction.count === 1) {
      result.splice(userExistingIdx, 1);
    } else {
      result[userExistingIdx] = {
        emoji: userExistingReaction.emoji,
        count: userExistingReaction.count - 1,
        userIds: userExistingReaction.userIds.filter((id) => id !== userId),
        hasReacted: false,
      };
    }
  }

  // Add user to the target emoji
  const targetIdx = result.findIndex((r) => r.emoji === emoji);
  if (targetIdx !== -1) {
    const existing = result[targetIdx]!;
    result[targetIdx] = {
      emoji: existing.emoji,
      count: existing.count + 1,
      userIds: [...existing.userIds, userId],
      hasReacted: true,
    };
  } else {
    result.push({
      emoji,
      count: 1,
      userIds: [userId],
      hasReacted: true,
    });
  }

  return result;
}

/**
 * Apply an optimistic reaction remove to a message's reactions array.
 *
 * Only removes the user if `hasReacted` is true on the matching emoji entry
 * (matches the original store guard).
 *
 * Returns a new array reference; never mutates the input.
 */
export function applyReactionRemove(
  reactions: ReactionSummary[],
  emoji: string,
  userId: string,
): ReactionSummary[] {
  const result = [...reactions];

  const reactionIdx = result.findIndex((r) => r.emoji === emoji);
  const reaction = result[reactionIdx];

  if (!reaction || !reaction.hasReacted) {
    return reactions; // no-op, return original reference
  }

  if (reaction.count === 1) {
    result.splice(reactionIdx, 1);
  } else {
    result[reactionIdx] = {
      ...reaction,
      count: reaction.count - 1,
      userIds: reaction.userIds.filter((id) => id !== userId),
      hasReacted: false,
    };
  }

  return result;
}

/**
 * Apply an incoming WS reaction:add event to a message's reactions array.
 *
 * - If the emoji already exists, increments count and adds userId (deduped).
 * - If it doesn't exist, creates a new entry.
 * - Sets `hasReacted` true when userId matches currentUserId.
 *
 * Returns a new array reference; never mutates the input.
 */
export function applyWSReactionAdded(
  reactions: ReactionSummary[],
  emoji: string,
  userId: string,
  currentUserId: string | undefined,
): ReactionSummary[] {
  const result = [...reactions];

  const reactionIdx = result.findIndex((r) => r.emoji === emoji);
  const existing = result[reactionIdx];

  if (existing) {
    if (existing.userIds.includes(userId)) {
      // Already present — return original array unchanged
      return reactions;
    }
    result[reactionIdx] = {
      ...existing,
      count: existing.count + 1,
      userIds: [...existing.userIds, userId],
      hasReacted: existing.hasReacted || userId === currentUserId,
    };
  } else {
    result.push({
      emoji,
      count: 1,
      userIds: [userId],
      hasReacted: userId === currentUserId,
    });
  }

  return result;
}

/**
 * Apply an incoming WS reaction:remove event to a message's reactions array.
 *
 * Returns a new array reference; never mutates the input.
 */
export function applyWSReactionRemoved(
  reactions: ReactionSummary[],
  emoji: string,
  userId: string,
  currentUserId: string | undefined,
): ReactionSummary[] {
  const result = [...reactions];

  const reactionIdx = result.findIndex((r) => r.emoji === emoji);
  const reaction = result[reactionIdx];

  if (!reaction) {
    return reactions; // no-op
  }

  if (reaction.count === 1) {
    result.splice(reactionIdx, 1);
  } else {
    result[reactionIdx] = {
      ...reaction,
      count: reaction.count - 1,
      userIds: reaction.userIds.filter((id) => id !== userId),
      hasReacted: userId === currentUserId ? false : reaction.hasReacted,
    };
  }

  return result;
}
