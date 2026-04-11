// WebSocket component interaction handlers (GenUI)
// Direct service calls for component:interaction events

import * as messageService from "../modules/messages/service";
import { checkChannelPermission } from "../platform/permissions";
import { publishMessageEvent } from "../platform/pubsub";
import { checkRateLimitGeneric, RATE_LIMITS } from "../platform/redis";
import { Permissions } from "@commune/types";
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
 * Validates permissions and publishes to Redis
 */
export async function handleComponentInteraction(
  userId: string,
  username: string,
  payload: ComponentInteractionPayload,
): Promise<ComponentWSResponse> {
  const { messageId, channelId, action, kind, values, fields } = payload;

  // Rate limit component interactions
  const rateLimit = await checkRateLimitGeneric(
    userId,
    "componentInteraction",
    RATE_LIMITS.componentInteraction,
  );
  if (!rateLimit.allowed) {
    return {
      type: "error",
      code: "RATE_LIMITED",
      message: `Too many interactions. Try again in ${rateLimit.resetIn} seconds.`,
      originalType: "component:interaction",
    };
  }

  // Look up channel to get serverId
  const channelInfo = await messageService.getChannelInfo(channelId);
  if (!channelInfo.ok) {
    return {
      type: "error",
      code: channelInfo.error.code,
      message: channelInfo.error.message,
      originalType: "component:interaction",
    };
  }

  // Check VIEW_CHANNELS permission before publishing interaction
  const permCheck = await checkChannelPermission(
    userId,
    channelId,
    Permissions.VIEW_CHANNELS,
    "You do not have permission to interact with this channel",
  );
  if (!permCheck.ok) {
    return {
      type: "error",
      code: permCheck.error.code,
      message: permCheck.error.message,
      originalType: "component:interaction",
    };
  }

  // Fetch message author to include in the published event
  const msgAuthor = await messageService.getMessageAuthorId(messageId);
  if (!msgAuthor.ok) {
    return {
      type: "error",
      code: msgAuthor.error.code,
      message: msgAuthor.error.message,
      originalType: "component:interaction",
    };
  }

  // Publish component interaction event to Redis
  await publishMessageEvent(channelInfo.value.serverId, {
    type: "component:interaction",
    channelId,
    messageId,
    userId,
    username,
    action,
    kind,
    messageAuthorId: msgAuthor.value.authorId,
    ...(values ? { values } : {}),
    ...(fields ? { fields } : {}),
  });

  return {
    type: "component:interaction:ack",
    messageId,
    action,
  };
}
