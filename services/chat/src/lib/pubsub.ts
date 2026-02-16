// Redis pub/sub publishing utilities for Chat Service
// Chat Service publishes events; Gateway subscribes and broadcasts

import { getRedis } from "@commune/utils/redis";
import type { LinkPreview, ComponentMessage } from "@commune/types";

// Types for message events (from Gateway)
export interface MessageNewEvent {
  type: "message:new";
  channelId: string;
  message: {
    id: string;
    channelId: string;
    content: string;
    editedAt: Date | null;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string;
      avatarUrl: string | null;
    };
    attachments?: Array<{
      id: string;
      filename: string;
      size: number;
      url: string;
      contentType: string;
      width?: number;
      height?: number;
      thumbnailUrl?: string;
    }>;
    linkPreviews?: LinkPreview[]; // F015
    mentionsUserIds?: string[]; // F036
    mentionsEveryone?: boolean; // F036
    components?: ComponentMessage; // GenUI
  };
  nonce?: string;
  streaming?: boolean; // true when message is from streaming API
}

export interface MessageUpdatedEvent {
  type: "message:updated";
  channelId: string;
  message: {
    id: string;
    channelId: string;
    content: string;
    editedAt: Date | null;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string;
      avatarUrl: string | null;
    };
    attachments?: Array<{
      id: string;
      filename: string;
      size: number;
      url: string;
      contentType: string;
      width?: number;
      height?: number;
      thumbnailUrl?: string;
    }>;
    linkPreviews?: LinkPreview[]; // F015
    components?: ComponentMessage; // GenUI
  };
}

export interface MessageDeletedEvent {
  type: "message:deleted";
  channelId: string;
  messageId: string;
}

// Reaction events (F012)
export interface ReactionAddedEvent {
  type: "reaction:added";
  channelId: string;
  messageId: string;
  reaction: {
    emoji: string;
    userId: string;
    username: string;
  };
}

export interface ReactionRemovedEvent {
  type: "reaction:removed";
  channelId: string;
  messageId: string;
  emoji: string;
  userId: string;
}

// Thread events (F011)
export interface ThreadCreatedEvent {
  type: "thread:created";
  channelId: string;
  thread: {
    id: string;
    channelId: string;
    parentMessageId: string;
    name: string | null;
    creatorId: string;
    replyCount: number;
    lastReplyAt: Date | null;
    lastReplyAuthorId: string | null;
    archivedAt: Date | null;
    createdAt: Date;
    parentMessage: {
      id: string;
      content: string;
      author: {
        id: string;
        username: string;
        displayName: string | null;
        avatarUrl: string | null;
      };
    };
    lastReplyAuthor?: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
  };
  firstReply: {
    id: string;
    threadId: string;
    channelId: string;
    content: string;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string;
      avatarUrl: string | null;
    };
  };
  nonce?: string;
}

export interface ThreadReplyEvent {
  type: "thread:reply";
  channelId: string;
  threadId: string;
  parentMessageId: string;
  message: {
    id: string;
    threadId: string;
    channelId: string;
    content: string;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string;
      avatarUrl: string | null;
    };
  };
  replyCount: number;
  nonce?: string;
}

export interface ThreadUpdatedEvent {
  type: "thread:updated";
  channelId: string;
  threadId: string;
  parentMessageId: string;
  replyCount: number;
  lastReplyAt: Date;
  lastReplyAuthorId: string;
}

export interface ThreadArchivedEvent {
  type: "thread:archived";
  channelId: string;
  threadId: string;
  parentMessageId: string;
}

// Streaming events (message streaming API)
export interface MessageStreamingUpdateEvent {
  type: "message:streaming:update";
  channelId: string;
  messageId: string;
  content: string; // full accumulated text so far
}

export interface MessageStreamingEndEvent {
  type: "message:streaming:end";
  channelId: string;
  messageId: string;
  finalContent: string; // full final text
  components?: ComponentMessage; // GenUI
}

// Component interaction events (GenUI)
export interface ComponentInteractionEvent {
  type: "component:interaction";
  channelId: string;
  messageId: string;
  userId: string;
  username: string;
  action: string;
  kind: "button" | "select" | "modal-submit";
  values?: string[];
  fields?: Record<string, string>;
}

// Agent status events
export interface AgentStatusUpdateEvent {
  type: "agent:status:update";
  channelId: string;
  userId: string;
  username: string;
  text: string;
  color: string;
}

export type MessageEvent =
  | MessageNewEvent
  | MessageUpdatedEvent
  | MessageDeletedEvent
  | ReactionAddedEvent
  | ReactionRemovedEvent
  | ThreadCreatedEvent
  | ThreadReplyEvent
  | ThreadUpdatedEvent
  | ThreadArchivedEvent
  | MessageStreamingUpdateEvent
  | MessageStreamingEndEvent
  | AgentStatusUpdateEvent
  | ComponentInteractionEvent;

/**
 * Publish a message:new event to Redis
 */
export async function publishMessageNew(
  serverId: string,
  channelId: string,
  message: MessageNewEvent["message"],
  nonce?: string,
  streaming?: boolean,
): Promise<void> {
  const redis = getRedis();
  const event: MessageNewEvent = {
    type: "message:new",
    channelId,
    message,
    nonce,
    streaming,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a message:updated event to Redis
 */
export async function publishMessageUpdated(
  serverId: string,
  channelId: string,
  message: MessageUpdatedEvent["message"],
): Promise<void> {
  const redis = getRedis();
  const event: MessageUpdatedEvent = {
    type: "message:updated",
    channelId,
    message,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a message:deleted event to Redis
 */
export async function publishMessageDeleted(
  serverId: string,
  channelId: string,
  messageId: string,
): Promise<void> {
  const redis = getRedis();
  const event: MessageDeletedEvent = {
    type: "message:deleted",
    channelId,
    messageId,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a reaction:added event to Redis (F012)
 */
export async function publishReactionAdded(
  serverId: string,
  channelId: string,
  messageId: string,
  reaction: { emoji: string; userId: string; username: string },
): Promise<void> {
  const redis = getRedis();
  const event: ReactionAddedEvent = {
    type: "reaction:added",
    channelId,
    messageId,
    reaction,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a reaction:removed event to Redis (F012)
 */
export async function publishReactionRemoved(
  serverId: string,
  channelId: string,
  messageId: string,
  emoji: string,
  userId: string,
): Promise<void> {
  const redis = getRedis();
  const event: ReactionRemovedEvent = {
    type: "reaction:removed",
    channelId,
    messageId,
    emoji,
    userId,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a thread:created event to Redis (F011)
 */
export async function publishThreadCreated(
  serverId: string,
  thread: ThreadCreatedEvent["thread"],
  firstReply: ThreadCreatedEvent["firstReply"],
  nonce?: string,
): Promise<void> {
  const redis = getRedis();
  const event: ThreadCreatedEvent = {
    type: "thread:created",
    channelId: thread.channelId,
    thread,
    firstReply,
    nonce,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a thread:reply event to Redis (F011)
 */
export async function publishThreadReply(
  serverId: string,
  threadId: string,
  channelId: string,
  parentMessageId: string,
  message: ThreadReplyEvent["message"],
  replyCount: number,
  nonce?: string,
): Promise<void> {
  const redis = getRedis();
  const event: ThreadReplyEvent = {
    type: "thread:reply",
    channelId,
    threadId,
    parentMessageId,
    message,
    replyCount,
    nonce,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a thread:updated event to Redis (F011)
 */
export async function publishThreadUpdated(
  serverId: string,
  threadId: string,
  channelId: string,
  parentMessageId: string,
  replyCount: number,
  lastReplyAt: Date,
  lastReplyAuthorId: string,
): Promise<void> {
  const redis = getRedis();
  const event: ThreadUpdatedEvent = {
    type: "thread:updated",
    channelId,
    threadId,
    parentMessageId,
    replyCount,
    lastReplyAt,
    lastReplyAuthorId,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a thread:archived event to Redis (F011)
 */
export async function publishThreadArchived(
  serverId: string,
  threadId: string,
  channelId: string,
  parentMessageId: string,
): Promise<void> {
  const redis = getRedis();
  const event: ThreadArchivedEvent = {
    type: "thread:archived",
    channelId,
    threadId,
    parentMessageId,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a message:streaming:update event to Redis
 */
export async function publishMessageStreamingUpdate(
  serverId: string,
  channelId: string,
  messageId: string,
  content: string,
): Promise<void> {
  const redis = getRedis();
  const event: MessageStreamingUpdateEvent = {
    type: "message:streaming:update",
    channelId,
    messageId,
    content,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a message:streaming:end event to Redis
 */
export async function publishMessageStreamingEnd(
  serverId: string,
  channelId: string,
  messageId: string,
  finalContent: string,
  components?: ComponentMessage,
): Promise<void> {
  const redis = getRedis();
  const event: MessageStreamingEndEvent = {
    type: "message:streaming:end",
    channelId,
    messageId,
    finalContent,
    ...(components ? { components } : {}),
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

// Pin events (F016)
export interface MessagePinnedEvent {
  type: "message:pinned";
  channelId: string;
  messageId: string;
  pinnedBy: {
    id: string;
    username: string;
  };
  pinnedAt: Date;
}

export interface MessageUnpinnedEvent {
  type: "message:unpinned";
  channelId: string;
  messageId: string;
}

/**
 * Publish a message:pinned event to Redis (F016)
 */
export async function publishMessagePinned(
  serverId: string,
  channelId: string,
  messageId: string,
  pinnedBy: { id: string; username: string },
  pinnedAt: Date,
): Promise<void> {
  const redis = getRedis();
  const event: MessagePinnedEvent = {
    type: "message:pinned",
    channelId,
    messageId,
    pinnedBy,
    pinnedAt,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a message:unpinned event to Redis (F016)
 */
export async function publishMessageUnpinned(
  serverId: string,
  channelId: string,
  messageId: string,
): Promise<void> {
  const redis = getRedis();
  const event: MessageUnpinnedEvent = {
    type: "message:unpinned",
    channelId,
    messageId,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a component:interaction event to Redis (GenUI)
 */
export async function publishComponentInteraction(
  serverId: string,
  event: ComponentInteractionEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish an agent:status:update event to Redis
 */
export async function publishAgentStatusUpdate(
  serverId: string,
  channelId: string,
  userId: string,
  username: string,
  text: string,
  color: string,
): Promise<void> {
  const redis = getRedis();
  const event: AgentStatusUpdateEvent = {
    type: "agent:status:update",
    channelId,
    userId,
    username,
    text,
    color,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}
