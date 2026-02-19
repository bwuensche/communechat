// WebSocket thread event handlers (F011)

import * as chatClient from "../lib/chat-client";

// Payload types
export interface ThreadCreatePayload {
  messageId: string;
  content: string;
  name?: string;
  nonce: string;
}

export interface ThreadReplyPayload {
  threadId: string;
  content: string;
  nonce: string;
}

// Response types
interface WSResponse {
  type: string;
  [key: string]: unknown;
}

/**
 * Handle thread:create event
 */
export async function handleThreadCreate(
  userId: string,
  username: string,
  payload: ThreadCreatePayload,
): Promise<WSResponse> {
  const { messageId, content, name, nonce } = payload;

  if (!messageId || !content) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "messageId and content are required",
    };
  }

  const result = await chatClient.createThread(
    messageId,
    userId,
    content,
    name,
    undefined,
    nonce,
  );

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      nonce,
    };
  }

  // Event is published via Redis pub/sub by chat service
  // Return success to sender
  return {
    type: "thread:created",
    thread: result.value.thread,
    firstReply: result.value.firstReply,
    nonce,
  };
}

/**
 * Handle thread:reply event
 */
export async function handleThreadReply(
  userId: string,
  username: string,
  payload: ThreadReplyPayload,
): Promise<WSResponse> {
  const { threadId, content, nonce } = payload;

  if (!threadId || !content) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "threadId and content are required",
    };
  }

  const result = await chatClient.replyToThread(
    threadId,
    userId,
    content,
    undefined,
    nonce,
  );

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      nonce,
    };
  }

  // Event is published via Redis pub/sub by chat service
  // Return success to sender
  return {
    type: "thread:reply",
    message: result.value.message,
    replyCount: result.value.replyCount,
    nonce,
  };
}
