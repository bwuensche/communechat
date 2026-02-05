// Redis pub/sub subscriber for Bots Service
// Subscribes to server message channels to detect bot triggers

import { getRedis, Redis } from "@commune/utils/redis";

// Message event shape published by Chat Service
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
    mentionsUserIds?: string[];
    mentionsEveryone?: boolean;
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

export type RedisEvent =
  | MessageNewEvent
  | { type: string; [key: string]: unknown };

// Singleton subscriber client
let subscriberClient: Redis | null = null;

const channelHandlers = new Map<string, Set<(event: RedisEvent) => void>>();

function getSubscriber(): Redis {
  if (!subscriberClient) {
    subscriberClient = getRedis().duplicate();

    subscriberClient.on("message", (channel: string, message: string) => {
      const handlers = channelHandlers.get(channel);
      if (handlers && handlers.size > 0) {
        try {
          const event = JSON.parse(message) as RedisEvent;
          handlers.forEach((handler) => {
            try {
              handler(event);
            } catch (err) {
              console.error("Error in bot pub/sub handler:", err);
            }
          });
        } catch (err) {
          console.error("Error parsing pub/sub message:", err);
        }
      }
    });

    subscriberClient.on("error", (err) => {
      console.error("Redis subscriber error:", err);
    });
  }

  return subscriberClient;
}

/**
 * Subscribe to a server's message channel.
 * Returns an unsubscribe function.
 */
export async function subscribeToServer(
  serverId: string,
  handler: (event: RedisEvent) => void,
): Promise<() => void> {
  const channel = `server:${serverId}:messages`;
  const sub = getSubscriber();

  if (!channelHandlers.has(channel)) {
    channelHandlers.set(channel, new Set());
    await sub.subscribe(channel);
    console.log(`[bots] Subscribed to Redis channel: ${channel}`);
  }

  channelHandlers.get(channel)!.add(handler);

  return () => {
    const handlers = channelHandlers.get(channel);
    if (handlers) {
      handlers.delete(handler);
      if (handlers.size === 0) {
        sub.unsubscribe(channel);
        channelHandlers.delete(channel);
        console.log(`[bots] Unsubscribed from Redis channel: ${channel}`);
      }
    }
  };
}
