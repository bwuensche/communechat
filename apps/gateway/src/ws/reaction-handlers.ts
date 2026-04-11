// WebSocket reaction event handlers (F012)
// Phase 2.3: Direct service calls (no longer proxied to Chat Service)

import * as reactionService from "../modules/reactions/service";
import { publishMessageEvent } from "../platform/pubsub";
import { wsLog } from "../platform/logger";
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
    publishMessageEvent(result.value.serverId, removeEvent).catch((err) =>
      wsLog.error("Failed to publish reaction removal event", { error: err }),
    );
  }

  // Publish reaction:added event to Redis for other connected clients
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
  publishMessageEvent(result.value.serverId, addEvent).catch((err) =>
    wsLog.error("Failed to publish reaction added event", { error: err }),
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
  publishMessageEvent(result.value.serverId, removeEvent).catch((err) =>
    wsLog.error("Failed to publish reaction removal event", { error: err }),
  );

  return {
    type: "reaction:removed",
    messageId,
    channelId: result.value.channelId,
    emoji: result.value.emoji,
    userId: result.value.userId,
  };
}
