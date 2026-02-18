// WebSocket DM event handlers (F013)
// Routes through Chat Service via HTTP client

import * as dmClient from "../lib/dm-client";
import { sendToUser } from "./connection-manager";
import {
  startDMTyping,
  stopDMTyping,
  getDMTypingUsers,
} from "./dm-typing-service";

// Client -> Server event types
export interface DMSendPayload {
  conversationId: string;
  content: string;
  nonce: string;
  fileIds?: string[];
}

export interface DMEditPayload {
  messageId: string;
  content: string;
}

export interface DMDeletePayload {
  messageId: string;
}

export interface DMTypingPayload {
  conversationId: string;
}

export interface DMReactionAddPayload {
  messageId: string;
  emoji: string;
}

export interface DMReactionRemovePayload {
  messageId: string;
  emoji: string;
}

// Error response
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

// Success responses
export interface DMMessageNewResponse {
  type: "dm:message:new";
  message: {
    id: string;
    conversationId: string;
    content: string;
    editedAt: Date | null;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
    attachments: unknown[];
    reactions: unknown[];
  };
  nonce?: string;
}

export interface DMMessageUpdatedResponse {
  type: "dm:message:updated";
  message: {
    id: string;
    conversationId: string;
    content: string;
    editedAt: Date | null;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
  };
}

export interface DMMessageDeletedResponse {
  type: "dm:message:deleted";
  conversationId: string;
  messageId: string;
}

export interface DMReactionResponse {
  type: "dm:reaction:added" | "dm:reaction:removed";
  conversationId: string;
  messageId: string;
  emoji: string;
}

export type WSResponse =
  | ErrorResponse
  | DMMessageNewResponse
  | DMMessageUpdatedResponse
  | DMMessageDeletedResponse
  | DMReactionResponse;

/**
 * Handle dm:send event
 */
export async function handleDMSend(
  userId: string,
  username: string,
  payload: DMSendPayload,
): Promise<WSResponse> {
  const { conversationId, content, nonce, fileIds } = payload;

  if (!conversationId || !content) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing conversationId or content",
      originalType: "dm:send",
    };
  }

  const result = await dmClient.sendMessage(
    conversationId,
    userId,
    content,
    nonce,
    fileIds,
  );

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "dm:send",
    };
  }

  // Stop typing for this user
  await stopDMTyping(conversationId, userId);

  return {
    type: "dm:message:new",
    message: {
      ...result.value.message,
      attachments: result.value.message.attachments ?? [],
      reactions: result.value.message.reactions ?? [],
    },
    nonce,
  };
}

/**
 * Handle dm:edit event
 */
export async function handleDMEdit(
  userId: string,
  payload: DMEditPayload,
): Promise<WSResponse> {
  const { messageId, content } = payload;

  if (!messageId || !content) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId or content",
      originalType: "dm:edit",
    };
  }

  const result = await dmClient.editMessage(messageId, userId, content);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "dm:edit",
    };
  }

  return {
    type: "dm:message:updated",
    message: result.value.message,
  };
}

/**
 * Handle dm:delete event
 */
export async function handleDMDelete(
  userId: string,
  payload: DMDeletePayload,
): Promise<WSResponse> {
  const { messageId } = payload;

  if (!messageId) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId",
      originalType: "dm:delete",
    };
  }

  const result = await dmClient.deleteMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "dm:delete",
    };
  }

  return {
    type: "dm:message:deleted",
    conversationId: result.value.conversationId,
    messageId,
  };
}

/**
 * Handle dm:typing event
 */
export async function handleDMTyping(
  userId: string,
  username: string,
  payload: DMTypingPayload,
): Promise<void> {
  const { conversationId } = payload;

  if (!conversationId) return;

  // Verify the user is a participant in this conversation BEFORE setting typing state
  const convResult = await dmClient.getConversation(conversationId, userId);
  if (!convResult.ok) return;

  // Mark user as typing (only after conversation check passes)
  await startDMTyping(conversationId, userId, username);

  // Get all typing users and broadcast to participants
  const users = await getDMTypingUsers(conversationId);
  const participantIds = convResult.value.participants.map((p) => p.userId);

  // Send to all participants
  for (const participantId of participantIds) {
    sendToUser(participantId, {
      type: "dm:typing:update",
      conversationId,
      users,
    });
  }
}

/**
 * Handle dm:reaction:add event
 */
export async function handleDMReactionAdd(
  userId: string,
  username: string,
  payload: DMReactionAddPayload,
): Promise<WSResponse> {
  const { messageId, emoji } = payload;

  if (!messageId || !emoji) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId or emoji",
      originalType: "dm:reaction:add",
    };
  }

  const result = await dmClient.addReaction(messageId, userId, emoji);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "dm:reaction:add",
    };
  }

  return {
    type: "dm:reaction:added",
    conversationId: result.value.conversationId,
    messageId,
    emoji,
  };
}

/**
 * Handle dm:reaction:remove event
 */
export async function handleDMReactionRemove(
  userId: string,
  payload: DMReactionRemovePayload,
): Promise<WSResponse> {
  const { messageId, emoji } = payload;

  if (!messageId || !emoji) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId or emoji",
      originalType: "dm:reaction:remove",
    };
  }

  const result = await dmClient.removeReaction(messageId, userId, emoji);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "dm:reaction:remove",
    };
  }

  return {
    type: "dm:reaction:removed",
    conversationId: result.value.conversationId,
    messageId,
    emoji,
  };
}
