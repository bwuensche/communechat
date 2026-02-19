// WebSocket reaction event handlers (F012)
// Routes through Chat Service via HTTP client
// Note: Chat Service handles Redis pub/sub for reaction events

import * as chatClient from "../lib/chat-client";

// Client -> Server event types
export interface ReactionAddPayload {
  messageId: string;
  emoji: string;
}

export interface ReactionRemovePayload {
  messageId: string;
  emoji: string;
  targetUserId?: string; // For MANAGE_MESSAGES to remove others'
}

// Server -> Client event types
export interface ReactionAddedResponse {
  type: "reaction:added";
  messageId: string;
  channelId: string;
  reaction: {
    emoji: string;
    userId: string;
    username: string;
  };
}

export interface ReactionRemovedResponse {
  type: "reaction:removed";
  messageId: string;
  channelId: string;
  emoji: string;
  userId: string;
}

// Error response
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

export type ReactionWSResponse =
  | ErrorResponse
  | ReactionAddedResponse
  | ReactionRemovedResponse;

/**
 * Handle reaction:add event
 */
export async function handleReactionAdd(
  userId: string,
  username: string,
  payload: ReactionAddPayload,
): Promise<ReactionWSResponse> {
  const { messageId, emoji } = payload;

  // Validate payload
  if (!messageId || !emoji) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId or emoji",
      originalType: "reaction:add",
    };
  }

  // Add reaction via Chat Service (handles Redis pub/sub)
  const result = await chatClient.addReaction(messageId, userId, emoji);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "reaction:add",
    };
  }

  return {
    type: "reaction:added",
    messageId,
    channelId: result.value.channelId,
    reaction: {
      emoji: result.value.emoji,
      userId: result.value.userId,
      username: result.value.username,
    },
  };
}

/**
 * Handle reaction:remove event
 */
export async function handleReactionRemove(
  userId: string,
  payload: ReactionRemovePayload,
): Promise<ReactionWSResponse> {
  const { messageId, emoji, targetUserId } = payload;

  // Validate payload
  if (!messageId || !emoji) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId or emoji",
      originalType: "reaction:remove",
    };
  }

  // Remove reaction via Chat Service (handles Redis pub/sub)
  const result = await chatClient.removeReaction(
    messageId,
    userId,
    emoji,
    targetUserId,
  );

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "reaction:remove",
    };
  }

  return {
    type: "reaction:removed",
    messageId,
    channelId: result.value.channelId,
    emoji: result.value.emoji,
    userId: result.value.userId,
  };
}
