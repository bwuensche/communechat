// WebSocket pin event handlers (F016)
// Phase 2.1: Direct service calls (no longer proxied to Chat Service)

import * as pinService from "../modules/pins/service";
import { publishMessageEvent } from "../platform/pubsub";
import { wsLog } from "../platform/logger";
import type {
  MessagePinnedEvent,
  MessageUnpinnedEvent,
} from "../platform/pubsub";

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

  // Pin message directly via service
  const result = await pinService.pinMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:pin",
    };
  }

  // Publish pin event to Redis for other connected clients
  const pinEvent: MessagePinnedEvent = {
    type: "message:pinned",
    channelId: result.value.channelId,
    messageId,
    pinnedBy: {
      id: userId,
      username,
    },
    pinnedAt: result.value.pinnedAt,
  };
  publishMessageEvent(result.value.serverId, pinEvent).catch((err) =>
    wsLog.error("Failed to publish pin event", { error: err }),
  );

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

  // Unpin message directly via service
  const result = await pinService.unpinMessage(messageId, userId);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "message:unpin",
    };
  }

  // Publish unpin event to Redis for other connected clients
  const unpinEvent: MessageUnpinnedEvent = {
    type: "message:unpinned",
    channelId: result.value.channelId,
    messageId,
  };
  publishMessageEvent(result.value.serverId, unpinEvent).catch((err) =>
    wsLog.error("Failed to publish unpin event", { error: err }),
  );

  return {
    type: "message:unpinned",
    messageId,
    channelId: result.value.channelId,
  };
}
