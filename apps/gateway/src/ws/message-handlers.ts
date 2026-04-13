// WebSocket message event handlers (F004b)
// Direct service calls (no HTTP proxy)
// Note: Redis pub/sub events are published from routes/service layer

import * as messageService from "../modules/messages/service";
import type { MessageWithAuthor } from "../modules/messages/service";
import { publishMessageEvent, publishWithRetry } from "../platform/pubsub";
import { broadcastToChannel } from "./connection-manager";
import { startTyping, stopTyping, getTypingUsers } from "./typing-service";
import { deleteMessageAttachments } from "../modules/files/service";
import { checkMembership } from "../platform/permissions";

// Re-export message type for compatibility
export type { MessageWithAuthor };

// Client -> Server event types
export interface MessageSendPayload {
  channelId: string;
  content: string;
  nonce: string; // Client-generated ID for optimistic updates
}

export interface MessageEditPayload {
  messageId: string;
  content: string;
}

export interface MessageDeletePayload {
  messageId: string;
}

export interface TypingPayload {
  channelId: string;
}

// Error response
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

// Success responses
export interface MessageNewResponse {
  type: "message:new";
  message: MessageWithAuthor;
  nonce?: string;
}

export interface MessageUpdatedResponse {
  type: "message:updated";
  message: MessageWithAuthor;
}

export interface MessageDeletedResponse {
  type: "message:deleted";
  messageId: string;
  channelId: string;
}

export interface TypingUpdateResponse {
  type: "typing:update";
  channelId: string;
  users: Array<{ id: string; username: string }>;
}

export type WSResponse =
  | ErrorResponse
  | MessageNewResponse
  | MessageUpdatedResponse
  | MessageDeletedResponse
  | TypingUpdateResponse;

/**
 * Handle message:send event
 */
export async function handleMessageSend(
  userId: string,
  username: string,
  payload: MessageSendPayload,
): Promise<WSResponse> {
  const { channelId, content, nonce } = payload;

  // Validate payload
  if (!channelId || !content) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing channelId or content",
      originalType: "message:send",
    };
  }

  // Create message via direct service call
  const result = await messageService.createMessage(channelId, userId, content);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:send",
    };
  }

  const message = result.value;

  // Publish event to Redis (with retry — F061)
  const channelInfo = await messageService.getChannelInfo(channelId);
  if (channelInfo.ok) {
    void publishWithRetry(
      () =>
        publishMessageEvent(channelInfo.value.serverId, {
          type: "message:new",
          channelId,
          message,
          nonce,
        }),
      { label: "ws:message:new" },
    );
  }

  // Stop typing for this user
  await stopTyping(channelId, userId);

  return {
    type: "message:new",
    message,
    nonce,
  };
}

/**
 * Handle message:edit event
 */
export async function handleMessageEdit(
  userId: string,
  payload: MessageEditPayload,
): Promise<WSResponse> {
  const { messageId, content } = payload;

  // Validate payload
  if (!messageId || !content) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId or content",
      originalType: "message:edit",
    };
  }

  // Update message via direct service call
  const result = await messageService.updateMessage(messageId, userId, content);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:edit",
    };
  }

  // Publish event to Redis (with retry — F061)
  const channelInfo = await messageService.getChannelInfo(
    result.value.channelId,
  );
  if (channelInfo.ok) {
    void publishWithRetry(
      () =>
        publishMessageEvent(channelInfo.value.serverId, {
          type: "message:updated",
          channelId: result.value.channelId,
          message: result.value,
        }),
      { label: "ws:message:updated" },
    );
  }

  return {
    type: "message:updated",
    message: result.value,
  };
}

/**
 * Handle message:delete event
 */
export async function handleMessageDelete(
  userId: string,
  payload: MessageDeletePayload,
): Promise<WSResponse> {
  const { messageId } = payload;

  // Validate payload
  if (!messageId) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId",
      originalType: "message:delete",
    };
  }

  // Delete message via direct service call
  const result = await messageService.deleteMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:delete",
    };
  }

  // Publish event to Redis (with retry — F061)
  void publishWithRetry(
    () =>
      publishMessageEvent(result.value.serverId, {
        type: "message:deleted",
        channelId: result.value.channelId,
        messageId,
      }),
    { label: "ws:message:deleted" },
  );

  // Fire-and-forget: clean up file attachments
  deleteMessageAttachments(messageId);

  return {
    type: "message:deleted",
    messageId,
    channelId: result.value.channelId,
  };
}

/**
 * Handle typing:start event
 */
export async function handleTypingStart(
  userId: string,
  username: string,
  payload: TypingPayload,
): Promise<void> {
  const { channelId } = payload;

  if (!channelId) return;

  // Get server ID for broadcasting
  const channelResult = await messageService.getChannelInfo(channelId);
  if (!channelResult.ok) return;

  const { serverId } = channelResult.value;

  // Check membership before allowing typing broadcast
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) return;

  // Mark user as typing
  await startTyping(channelId, userId, username);

  // Get all typing users and broadcast
  const users = await getTypingUsers(channelId);

  broadcastToChannel(channelId, serverId, {
    type: "typing:update",
    channelId,
    users,
  });
}

/**
 * Handle typing:stop event
 */
export async function handleTypingStop(
  userId: string,
  payload: TypingPayload,
): Promise<void> {
  const { channelId } = payload;

  if (!channelId) return;

  // Get server ID for broadcasting
  const channelResult = await messageService.getChannelInfo(channelId);
  if (!channelResult.ok) return;

  const { serverId } = channelResult.value;

  // Check membership before allowing typing broadcast
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) return;

  // Remove user from typing
  await stopTyping(channelId, userId);

  // Get all typing users and broadcast
  const users = await getTypingUsers(channelId);

  broadcastToChannel(channelId, serverId, {
    type: "typing:update",
    channelId,
    users,
  });
}
