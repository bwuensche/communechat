// WebSocket component interaction handlers (GenUI)
// Proxies component:interaction events to the Chat Service

import * as chatClient from "../lib/chat-client";
import type { ComponentInteractionPayload } from "@commune/types";

// Response types
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

export interface ComponentInteractionSuccess {
  type: "component:interaction:ack";
  messageId: string;
  action: string;
}

export type ComponentWSResponse = ErrorResponse | ComponentInteractionSuccess;

/**
 * Handle component:interaction event from WebSocket
 * Proxies to Chat Service which publishes to Redis
 */
export async function handleComponentInteraction(
  userId: string,
  username: string,
  payload: ComponentInteractionPayload,
): Promise<ComponentWSResponse> {
  const { messageId, channelId, action, kind, values, fields } = payload;

  const result = await chatClient.sendComponentInteraction(
    messageId,
    channelId,
    userId,
    username,
    action,
    kind,
    values,
    fields,
  );

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
      originalType: "component:interaction",
    };
  }

  return {
    type: "component:interaction:ack",
    messageId,
    action,
  };
}
