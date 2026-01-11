// WebSocket message event handlers (F004b)

import {
  createMessage,
  updateMessage,
  deleteMessage,
  getChannelInfo,
  type MessageWithAuthor,
} from '../services/message-service';
import { publishMessageEvent, type RedisMessageEvent } from '../lib/pubsub';
import { broadcastToChannel, sendToUser } from './connection-manager';
import { startTyping, stopTyping, getTypingUsers } from './typing-service';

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
  type: 'error';
  code: string;
  message: string;
  originalType?: string;
}

// Success responses
export interface MessageNewResponse {
  type: 'message:new';
  message: MessageWithAuthor;
  nonce?: string;
}

export interface MessageUpdatedResponse {
  type: 'message:updated';
  message: MessageWithAuthor;
}

export interface MessageDeletedResponse {
  type: 'message:deleted';
  messageId: string;
  channelId: string;
}

export interface TypingUpdateResponse {
  type: 'typing:update';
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
  payload: MessageSendPayload
): Promise<WSResponse> {
  const { channelId, content, nonce } = payload;

  // Validate payload
  if (!channelId || !content) {
    return {
      type: 'error',
      code: 'INVALID_PAYLOAD',
      message: 'Missing channelId or content',
      originalType: 'message:send',
    };
  }

  // Create message via service
  const result = await createMessage(channelId, userId, content);

  if (!result.ok) {
    return {
      type: 'error',
      code: result.error.code,
      message: result.error.message,
      originalType: 'message:send',
    };
  }

  const message = result.value;

  // Get server ID for pub/sub
  const channelResult = await getChannelInfo(channelId);
  if (channelResult.ok) {
    const { serverId } = channelResult.value;

    // Publish to Redis for multi-instance support
    const event: RedisMessageEvent = {
      type: 'message:new',
      channelId,
      message,
      nonce,
    };
    await publishMessageEvent(serverId, event);
  }

  // Stop typing for this user
  await stopTyping(channelId, userId);

  return {
    type: 'message:new',
    message,
    nonce,
  };
}

/**
 * Handle message:edit event
 */
export async function handleMessageEdit(
  userId: string,
  payload: MessageEditPayload
): Promise<WSResponse> {
  const { messageId, content } = payload;

  // Validate payload
  if (!messageId || !content) {
    return {
      type: 'error',
      code: 'INVALID_PAYLOAD',
      message: 'Missing messageId or content',
      originalType: 'message:edit',
    };
  }

  // Update message via service
  const result = await updateMessage(messageId, userId, content);

  if (!result.ok) {
    return {
      type: 'error',
      code: result.error.code,
      message: result.error.message,
      originalType: 'message:edit',
    };
  }

  const message = result.value;

  // Get server ID for pub/sub
  const channelResult = await getChannelInfo(message.channelId);
  if (channelResult.ok) {
    const { serverId } = channelResult.value;

    // Publish to Redis for multi-instance support
    const event: RedisMessageEvent = {
      type: 'message:updated',
      channelId: message.channelId,
      message,
    };
    await publishMessageEvent(serverId, event);
  }

  return {
    type: 'message:updated',
    message,
  };
}

/**
 * Handle message:delete event
 */
export async function handleMessageDelete(
  userId: string,
  payload: MessageDeletePayload
): Promise<WSResponse> {
  const { messageId } = payload;

  // Validate payload
  if (!messageId) {
    return {
      type: 'error',
      code: 'INVALID_PAYLOAD',
      message: 'Missing messageId',
      originalType: 'message:delete',
    };
  }

  // Delete message via service
  const result = await deleteMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: 'error',
      code: result.error.code,
      message: result.error.message,
      originalType: 'message:delete',
    };
  }

  const { channelId, serverId } = result.value;

  // Publish to Redis for multi-instance support
  const event: RedisMessageEvent = {
    type: 'message:deleted',
    channelId,
    messageId,
  };
  await publishMessageEvent(serverId, event);

  return {
    type: 'message:deleted',
    messageId,
    channelId,
  };
}

/**
 * Handle typing:start event
 */
export async function handleTypingStart(
  userId: string,
  username: string,
  payload: TypingPayload
): Promise<void> {
  const { channelId } = payload;

  if (!channelId) return;

  // Mark user as typing
  await startTyping(channelId, userId, username);

  // Get all typing users and broadcast
  const users = await getTypingUsers(channelId);

  // Get server ID for broadcasting
  const channelResult = await getChannelInfo(channelId);
  if (channelResult.ok) {
    const { serverId } = channelResult.value;

    // Broadcast typing update to all users in channel
    broadcastToChannel(channelId, serverId, {
      type: 'typing:update',
      channelId,
      users,
    });
  }
}

/**
 * Handle typing:stop event
 */
export async function handleTypingStop(
  userId: string,
  payload: TypingPayload
): Promise<void> {
  const { channelId } = payload;

  if (!channelId) return;

  // Remove user from typing
  await stopTyping(channelId, userId);

  // Get all typing users and broadcast
  const users = await getTypingUsers(channelId);

  // Get server ID for broadcasting
  const channelResult = await getChannelInfo(channelId);
  if (channelResult.ok) {
    const { serverId } = channelResult.value;

    // Broadcast typing update to all users in channel
    broadcastToChannel(channelId, serverId, {
      type: 'typing:update',
      channelId,
      users,
    });
  }
}
