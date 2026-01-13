// Redis pub/sub publishing utilities for Chat Service
// Chat Service publishes events; Gateway subscribes and broadcasts

import { getRedis } from '@commune/utils/redis';

// Types for message events (from Gateway)
export interface MessageNewEvent {
  type: 'message:new';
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
  };
  nonce?: string;
}

export interface MessageUpdatedEvent {
  type: 'message:updated';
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
  };
}

export interface MessageDeletedEvent {
  type: 'message:deleted';
  channelId: string;
  messageId: string;
}

// Reaction events (F012)
export interface ReactionAddedEvent {
  type: 'reaction:added';
  channelId: string;
  messageId: string;
  reaction: {
    emoji: string;
    userId: string;
    username: string;
  };
}

export interface ReactionRemovedEvent {
  type: 'reaction:removed';
  channelId: string;
  messageId: string;
  emoji: string;
  userId: string;
}

export type MessageEvent =
  | MessageNewEvent
  | MessageUpdatedEvent
  | MessageDeletedEvent
  | ReactionAddedEvent
  | ReactionRemovedEvent;

/**
 * Publish a message:new event to Redis
 */
export async function publishMessageNew(
  serverId: string,
  channelId: string,
  message: MessageNewEvent['message'],
  nonce?: string
): Promise<void> {
  const redis = getRedis();
  const event: MessageNewEvent = {
    type: 'message:new',
    channelId,
    message,
    nonce,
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
  message: MessageUpdatedEvent['message']
): Promise<void> {
  const redis = getRedis();
  const event: MessageUpdatedEvent = {
    type: 'message:updated',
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
  messageId: string
): Promise<void> {
  const redis = getRedis();
  const event: MessageDeletedEvent = {
    type: 'message:deleted',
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
  reaction: { emoji: string; userId: string; username: string }
): Promise<void> {
  const redis = getRedis();
  const event: ReactionAddedEvent = {
    type: 'reaction:added',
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
  userId: string
): Promise<void> {
  const redis = getRedis();
  const event: ReactionRemovedEvent = {
    type: 'reaction:removed',
    channelId,
    messageId,
    emoji,
    userId,
  };
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}
