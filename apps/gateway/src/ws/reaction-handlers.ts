// WebSocket reaction event handlers (F012)
// Phase 2.3: Direct service calls (no longer proxied to Chat Service)

import * as reactionService from "../modules/reactions/service";
import { publishMessageEvent, publishWithRetry } from "../platform/pubsub";
import type {
  ReactionAddedEvent,
  ReactionRemovedEvent,
} from "../platform/pubsub";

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

  // Add reaction directly via service
  const result = await reactionService.addReaction(messageId, userId, emoji);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "reaction:add",
    };
  }

  // If this replaced an existing reaction, emit removal event first
  if (result.value.replacedEmoji) {
    const removeEvent: ReactionRemovedEvent = {
      type: "reaction:removed",
      channelId: result.value.channelId,
      messageId,
      emoji: result.value.replacedEmoji,
      userId: result.value.userId,
    };
    void publishWithRetry(
      () => publishMessageEvent(result.value.serverId, removeEvent),
      { label: "ws:reaction:removed (replaced)" },
    );
  }

  // Publish reaction:added event to Redis for other connected clients (with retry — F061)
  const addEvent: ReactionAddedEvent = {
    type: "reaction:added",
    channelId: result.value.channelId,
    messageId,
    reaction: {
      emoji: result.value.emoji,
      userId: result.value.userId,
      username: result.value.username,
    },
  };
  void publishWithRetry(
    () => publishMessageEvent(result.value.serverId, addEvent),
    { label: "ws:reaction:added" },
  );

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

  // Remove reaction directly via service
  const result = await reactionService.removeReaction(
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

  // Publish reaction:removed event to Redis for other connected clients
  const removeEvent: ReactionRemovedEvent = {
    type: "reaction:removed",
    channelId: result.value.channelId,
    messageId,
    emoji: result.value.emoji,
    userId: result.value.userId,
  };
  void publishWithRetry(
    () => publishMessageEvent(result.value.serverId, removeEvent),
    { label: "ws:reaction:removed" },
  );

  return {
    type: "reaction:removed",
    messageId,
    channelId: result.value.channelId,
    emoji: result.value.emoji,
    userId: result.value.userId,
  };
}
