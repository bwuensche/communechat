// WebSocket pin event handlers (F016)
// Routes through Chat Service via HTTP client
// Note: Chat Service handles Redis pub/sub for pin events

import * as chatClient from "../lib/chat-client";

// Client -> Server event types
export interface MessagePinPayload {
  messageId: string;
}

export interface MessageUnpinPayload {
  messageId: string;
}

// Server -> Client event types
export interface MessagePinnedResponse {
  type: "message:pinned";
  messageId: string;
  channelId: string;
  pinnedBy: {
    id: string;
    username: string;
  };
  pinnedAt: string;
}

export interface MessageUnpinnedResponse {
  type: "message:unpinned";
  messageId: string;
  channelId: string;
}

// Error response
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

export type PinWSResponse =
  | ErrorResponse
  | MessagePinnedResponse
  | MessageUnpinnedResponse;

/**
 * Handle message:pin event
 */
export async function handleMessagePin(
  userId: string,
  username: string,
  payload: MessagePinPayload,
): Promise<PinWSResponse> {
  const { messageId } = payload;

  // Validate payload
  if (!messageId) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId",
      originalType: "message:pin",
    };
  }

  // Pin message via Chat Service (handles Redis pub/sub)
  const result = await chatClient.pinMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:pin",
    };
  }

  return {
    type: "message:pinned",
    messageId,
    channelId: result.value.channelId,
    pinnedBy: {
      id: userId,
      username,
    },
    pinnedAt: new Date(result.value.pinnedAt).toISOString(),
  };
}

/**
 * Handle message:unpin event
 */
export async function handleMessageUnpin(
  userId: string,
  payload: MessageUnpinPayload,
): Promise<PinWSResponse> {
  const { messageId } = payload;

  // Validate payload
  if (!messageId) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing messageId",
      originalType: "message:unpin",
    };
  }

  // Unpin message via Chat Service (handles Redis pub/sub)
  const result = await chatClient.unpinMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:unpin",
    };
  }

  return {
    type: "message:unpinned",
    messageId,
    channelId: result.value.channelId,
  };
}
