// Redis pub/sub publishing utilities for DM events (F013)
// Phase 2.8: Merged from services/chat/src/lib/dm-pubsub.ts
// DM events are published to user-specific channels since DMs span across servers

import { getRedis } from "@commune/utils/redis";
import type {
  DMMessageWithAuthor,
  DMConversationPreview,
} from "@commune/types";

// DM event types
export interface DMMessageNewEvent {
  type: "dm:message:new";
  conversationId: string;
  message: DMMessageWithAuthor;
  nonce?: string;
}

export interface DMMessageUpdatedEvent {
  type: "dm:message:updated";
  conversationId: string;
  message: DMMessageWithAuthor;
}

export interface DMMessageDeletedEvent {
  type: "dm:message:deleted";
  conversationId: string;
  messageId: string;
}

export interface DMTypingEvent {
  type: "dm:typing";
  conversationId: string;
  userId: string;
  username: string;
}

export interface DMReactionAddedEvent {
  type: "dm:reaction:added";
  conversationId: string;
  messageId: string;
  emoji: string;
  userId: string;
  username: string;
}

export interface DMReactionRemovedEvent {
  type: "dm:reaction:removed";
  conversationId: string;
  messageId: string;
  emoji: string;
  userId: string;
}

export interface DMConversationNewEvent {
  type: "dm:conversation:new";
  conversation: DMConversationPreview;
}

export type DMEvent =
  | DMMessageNewEvent
  | DMMessageUpdatedEvent
  | DMMessageDeletedEvent
  | DMTypingEvent
  | DMReactionAddedEvent
  | DMReactionRemovedEvent
  | DMConversationNewEvent;

/**
 * Publish a DM event to all participants
 * DM events use a per-conversation channel pattern: dm:{conversationId}
 * This allows efficient subscription per conversation
 */
async function publishToDMConversation(
  conversationId: string,
  event: DMEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `dm:${conversationId}`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a DM event to specific users
 * Used for events that should reach users even if they're not subscribed to the conversation
 * e.g., new conversation notification
 */
async function publishToUsers(
  userIds: string[],
  event: DMEvent,
): Promise<void> {
  const redis = getRedis();
  // Publish to each user's personal DM channel
  for (const userId of userIds) {
    const channel = `dm:user:${userId}`;
    await redis.publish(channel, JSON.stringify(event));
  }
}

/**
 * Publish a dm:message:new event
 */
export async function publishDMMessageNew(
  conversationId: string,
  participantIds: string[],
  message: DMMessageWithAuthor,
  nonce?: string,
): Promise<void> {
  const event: DMMessageNewEvent = {
    type: "dm:message:new",
    conversationId,
    message,
    nonce,
  };

  // Publish to conversation channel (for clients already subscribed)
  await publishToDMConversation(conversationId, event);

  // Also publish to user channels (for notification purposes)
  await publishToUsers(participantIds, event);
}

/**
 * Publish a dm:message:updated event
 */
export async function publishDMMessageUpdated(
  conversationId: string,
  participantIds: string[],
  message: DMMessageWithAuthor,
): Promise<void> {
  const event: DMMessageUpdatedEvent = {
    type: "dm:message:updated",
    conversationId,
    message,
  };

  await publishToDMConversation(conversationId, event);
}

/**
 * Publish a dm:message:deleted event
 */
export async function publishDMMessageDeleted(
  conversationId: string,
  participantIds: string[],
  messageId: string,
): Promise<void> {
  const event: DMMessageDeletedEvent = {
    type: "dm:message:deleted",
    conversationId,
    messageId,
  };

  await publishToDMConversation(conversationId, event);
}

/**
 * Publish a dm:typing event
 */
export async function publishDMTyping(
  conversationId: string,
  userId: string,
  username: string,
): Promise<void> {
  const event: DMTypingEvent = {
    type: "dm:typing",
    conversationId,
    userId,
    username,
  };

  await publishToDMConversation(conversationId, event);
}

/**
 * Publish a dm:reaction:added event
 */
export async function publishDMReactionAdded(
  conversationId: string,
  messageId: string,
  emoji: string,
  userId: string,
  username: string,
): Promise<void> {
  const event: DMReactionAddedEvent = {
    type: "dm:reaction:added",
    conversationId,
    messageId,
    emoji,
    userId,
    username,
  };

  await publishToDMConversation(conversationId, event);
}

/**
 * Publish a dm:reaction:removed event
 */
export async function publishDMReactionRemoved(
  conversationId: string,
  messageId: string,
  emoji: string,
  userId: string,
): Promise<void> {
  const event: DMReactionRemovedEvent = {
    type: "dm:reaction:removed",
    conversationId,
    messageId,
    emoji,
    userId,
  };

  await publishToDMConversation(conversationId, event);
}

/**
 * Publish a dm:conversation:new event to all participants
 * Used when a new DM conversation is created
 */
export async function publishDMConversationNew(
  conversation: DMConversationPreview,
  participantIds: string[],
): Promise<void> {
  const event: DMConversationNewEvent = {
    type: "dm:conversation:new",
    conversation,
  };

  // Publish to all participants' user channels
  await publishToUsers(participantIds, event);
}
