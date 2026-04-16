// Redis pub/sub wrapper for message broadcasting (F004b)

import { getRedis, Redis } from "@commune/utils/redis";
import type {
  AuditLogChanges,
  AuditLogMetadata,
  ComponentInteractionEvent,
} from "@commune/types";
import type { MetricsCounter } from "@commune/gateway-shared";
import { pubsubLog } from "./logger";

// Injected from index.ts to avoid circular dependency
let pubsubCounter: MetricsCounter | null = null;

export function setPubsubMetricsCounter(counter: MetricsCounter): void {
  pubsubCounter = counter;
}

// Types for message events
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
  };
  nonce?: string;
  streaming?: boolean;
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
  };
}

export interface MessageDeletedEvent {
  type: "message:deleted";
  channelId: string;
  messageId: string;
}

export interface TypingUpdateEvent {
  type: "typing:update";
  channelId: string;
  users: Array<{ id: string; username: string }>;
}

// Role events (F005)
export interface RoleCreatedEvent {
  type: "role:created";
  serverId: string;
  role: {
    id: string;
    serverId: string;
    name: string;
    color: string | null;
    permissions: string; // BigInt serialized as string
    position: number;
    isDefault: boolean;
    createdAt: Date;
  };
}

export interface RoleUpdatedEvent {
  type: "role:updated";
  serverId: string;
  role: {
    id: string;
    serverId: string;
    name: string;
    color: string | null;
    permissions: string;
    position: number;
    isDefault: boolean;
    createdAt: Date;
  };
}

export interface RoleDeletedEvent {
  type: "role:deleted";
  serverId: string;
  roleId: string;
}

export interface RolesReorderedEvent {
  type: "roles:reordered";
  serverId: string;
  positions: Array<{ id: string; position: number }>;
}

export interface MemberRolesUpdatedEvent {
  type: "member:roles_updated";
  serverId: string;
  member: {
    userId: string;
    serverId: string;
    nickname: string | null;
    roleIds: string[];
    joinedAt: Date;
  };
}

// Voice events (F006)
export interface VoiceJoinEvent {
  type: "voice:join";
  serverId: string;
  channelId: string;
  userId: string;
  username: string;
  state: {
    muted: boolean;
    deafened: boolean;
    streaming: boolean;
    speaking: boolean;
  };
}

export interface VoiceLeaveEvent {
  type: "voice:leave";
  serverId: string;
  channelId: string;
  userId: string;
}

export interface VoiceStateUpdateEvent {
  type: "voice:state_update";
  serverId: string;
  channelId: string;
  userId: string;
  state: {
    muted?: boolean;
    deafened?: boolean;
    streaming?: boolean;
    speaking?: boolean;
  };
}

export type VoiceEvent =
  | VoiceJoinEvent
  | VoiceLeaveEvent
  | VoiceStateUpdateEvent;

// Presence events (F008)
export interface PresenceUpdateEvent {
  type: "presence:update";
  userId: string;
  status: "online" | "idle" | "dnd" | "offline" | "busy";
  customStatus?: string;
  // Privacy-aware recipient filter (consumed in connection-manager, not forwarded to clients)
  allowedUserIds?: string[];
  activity?: {
    type: "voice" | "typing" | "custom";
    details: string;
  };
}

// Channel permission override events (F005)
export interface ChannelOverrideUpdatedEvent {
  type: "channel:override_updated";
  channelId: string;
  roleId: string;
  override: {
    channelId: string;
    roleId: string;
    allow: string;
    deny: string;
    role: {
      id: string;
      name: string;
      color: string | null;
      position: number;
    };
  };
}

export interface ChannelOverrideDeletedEvent {
  type: "channel:override_deleted";
  channelId: string;
  roleId: string;
}

// Channel CRUD events
export interface ChannelCreatedEvent {
  type: "channel:create";
  serverId: string;
  channelId: string;
  name: string;
  channelType: "text" | "voice";
  categoryId: string | null;
  topic: string | null;
  position: number;
  createdAt: string;
}

export interface ChannelUpdatedEvent {
  type: "channel:update";
  serverId: string;
  channelId: string;
  name: string;
  channelType: "text" | "voice";
  categoryId: string | null;
  topic: string | null;
  position: number;
}

export interface ChannelDeletedEvent {
  type: "channel:delete";
  serverId: string;
  channelId: string;
}

// Category CRUD events
export interface CategoryCreatedEvent {
  type: "category:create";
  serverId: string;
  categoryId: string;
  name: string;
  position: number;
  createdAt: string;
}

export interface CategoryUpdatedEvent {
  type: "category:update";
  serverId: string;
  categoryId: string;
  name: string;
  position: number;
}

export interface CategoryDeletedEvent {
  type: "category:delete";
  serverId: string;
  categoryId: string;
}

export interface ChannelsReorderedEvent {
  type: "channels:reorder";
  serverId: string;
  positions: Array<{
    id: string;
    position: number;
    categoryId?: string | null;
  }>;
}

export type ChannelCrudEvent =
  | ChannelCreatedEvent
  | ChannelUpdatedEvent
  | ChannelDeletedEvent
  | CategoryCreatedEvent
  | CategoryUpdatedEvent
  | CategoryDeletedEvent
  | ChannelsReorderedEvent;

export type ChannelEvent =
  | ChannelOverrideUpdatedEvent
  | ChannelOverrideDeletedEvent;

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

export type ReactionEvent = ReactionAddedEvent | ReactionRemovedEvent;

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

export type PinEvent = MessagePinnedEvent | MessageUnpinnedEvent;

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

export type ThreadEvent =
  | ThreadCreatedEvent
  | ThreadReplyEvent
  | ThreadUpdatedEvent
  | ThreadArchivedEvent;

// Message streaming events
export interface MessageStreamingUpdateEvent {
  type: "message:streaming:update";
  channelId: string;
  messageId: string;
  content: string;
}

export interface MessageStreamingEndEvent {
  type: "message:streaming:end";
  channelId: string;
  messageId: string;
  finalContent: string;
}

// Component streaming events (F050)
export interface MessageStreamingComponentStartEvent {
  type: "message:streaming:component:start";
  channelId: string;
  messageId: string;
  container?: import("@commune/types").ContainerStyle;
  text?: string;
}

export interface MessageStreamingBlockEvent {
  type: "message:streaming:block";
  channelId: string;
  messageId: string;
  index: number;
  block: Record<string, unknown> & { type: string };
  status: "streaming" | "complete";
}

export type MessageStreamingEvent =
  | MessageStreamingUpdateEvent
  | MessageStreamingEndEvent
  | MessageStreamingComponentStartEvent
  | MessageStreamingBlockEvent;

// Agent status events
export interface AgentStatusUpdateEvent {
  type: "agent:status:update";
  channelId: string;
  userId: string;
  username: string;
  text: string;
  color: string;
}

// DM events (F013)
export interface DMMessageNewEvent {
  type: "dm:message:new";
  conversationId: string;
  message: {
    id: string;
    conversationId: string;
    content: string;
    editedAt: Date | null;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
    attachments: unknown[];
    reactions: unknown[];
  };
  nonce?: string;
}

export interface DMMessageUpdatedEvent {
  type: "dm:message:updated";
  conversationId: string;
  message: {
    id: string;
    conversationId: string;
    content: string;
    editedAt: Date | null;
    createdAt: Date;
    author: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
    attachments: unknown[];
    reactions: unknown[];
  };
}

export interface DMMessageDeletedEvent {
  type: "dm:message:deleted";
  conversationId: string;
  messageId: string;
}

export interface DMTypingUpdateEvent {
  type: "dm:typing:update";
  conversationId: string;
  users: Array<{ id: string; username: string }>;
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
  conversation: {
    id: string;
    isGroup: boolean;
    name: string | null;
    iconUrl: string | null;
    creatorId: string;
    lastMessageAt: Date | null;
    lastMessagePreview: string | null;
    createdAt: Date;
    updatedAt: Date;
    participants: Array<{
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
      status: string;
    }>;
    unreadCount: number;
  };
}

export type DMEvent =
  | DMMessageNewEvent
  | DMMessageUpdatedEvent
  | DMMessageDeletedEvent
  | DMTypingUpdateEvent
  | DMReactionAddedEvent
  | DMReactionRemovedEvent
  | DMConversationNewEvent;

// Audit log events (F017)
export interface AuditLogEntryEvent {
  type: "audit:log_entry";
  serverId: string;
  entry: {
    id: string;
    serverId: string;
    actorId: string;
    actionType: string;
    targetType: string | null;
    targetId: string | null;
    changes: AuditLogChanges | null;
    reason: string | null;
    metadata: AuditLogMetadata | null;
    createdAt: Date;
    actor: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
    target?: {
      id: string;
      name?: string;
      username?: string;
    };
  };
}

export type RedisMessageEvent =
  | MessageNewEvent
  | MessageUpdatedEvent
  | MessageDeletedEvent
  | TypingUpdateEvent
  | RoleCreatedEvent
  | RoleUpdatedEvent
  | RoleDeletedEvent
  | RolesReorderedEvent
  | MemberRolesUpdatedEvent
  | VoiceJoinEvent
  | VoiceLeaveEvent
  | VoiceStateUpdateEvent
  | PresenceUpdateEvent
  | ChannelOverrideUpdatedEvent
  | ChannelOverrideDeletedEvent
  | ReactionAddedEvent
  | ReactionRemovedEvent
  | MessagePinnedEvent
  | MessageUnpinnedEvent
  | DMMessageNewEvent
  | DMMessageUpdatedEvent
  | DMMessageDeletedEvent
  | DMTypingUpdateEvent
  | DMReactionAddedEvent
  | DMReactionRemovedEvent
  | DMConversationNewEvent
  | AuditLogEntryEvent
  | MessageStreamingUpdateEvent
  | MessageStreamingEndEvent
  | MessageStreamingComponentStartEvent
  | MessageStreamingBlockEvent
  | AgentStatusUpdateEvent
  | ChannelCreatedEvent
  | ChannelUpdatedEvent
  | ChannelDeletedEvent
  | CategoryCreatedEvent
  | CategoryUpdatedEvent
  | CategoryDeletedEvent
  | ChannelsReorderedEvent
  | ComponentInteractionEvent
  | ThreadCreatedEvent
  | ThreadReplyEvent
  | ThreadUpdatedEvent
  | ThreadArchivedEvent;

// Singleton subscriber client (separate from main client for pub/sub)
let subscriberClient: Redis | null = null;

// Map of channel -> handlers
const channelHandlers = new Map<
  string,
  Set<(event: RedisMessageEvent) => void>
>();

/**
 * Get or create the subscriber Redis client
 */
function getSubscriber(): Redis {
  if (!subscriberClient) {
    // Create a duplicate connection for subscribing
    subscriberClient = getRedis().duplicate();

    subscriberClient.on("message", (channel: string, message: string) => {
      const handlers = channelHandlers.get(channel);
      if (handlers && handlers.size > 0) {
        try {
          const event = JSON.parse(message) as RedisMessageEvent;
          if (pubsubCounter) {
            pubsubCounter.inc({ type: event.type });
          }
          handlers.forEach((handler) => {
            try {
              handler(event);
            } catch (err) {
              pubsubLog.error("Error in pub/sub handler", { error: err });
            }
          });
        } catch (err) {
          pubsubLog.error("Error parsing pub/sub message", { error: err });
        }
      }
    });

    subscriberClient.on("error", (err) => {
      pubsubLog.error("Redis subscriber error", { error: err });
    });
  }

  return subscriberClient;
}

/**
 * Subscribe to a server's message channel
 * Returns an unsubscribe function
 */
export async function subscribeToServer(
  serverId: string,
  handler: (event: RedisMessageEvent) => void,
): Promise<() => void> {
  const channel = `server:${serverId}:messages`;
  const sub = getSubscriber();

  if (!channelHandlers.has(channel)) {
    channelHandlers.set(channel, new Set());
    await sub.subscribe(channel);
    pubsubLog.debug("Subscribed to Redis channel", { channel });
  }

  channelHandlers.get(channel)!.add(handler);

  // Return unsubscribe function
  return () => {
    const handlers = channelHandlers.get(channel);
    if (handlers) {
      handlers.delete(handler);
      // Unsubscribe from Redis if no more handlers
      if (handlers.size === 0) {
        sub.unsubscribe(channel);
        channelHandlers.delete(channel);
        pubsubLog.debug("Unsubscribed from Redis channel", { channel });
      }
    }
  };
}

/**
 * Publish a message event to a server's channel
 */
export async function publishMessageEvent(
  serverId: string,
  event: RedisMessageEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a role event to a server's channel (F005)
 */
export async function publishRoleEvent(
  serverId: string,
  event:
    | RoleCreatedEvent
    | RoleUpdatedEvent
    | RoleDeletedEvent
    | RolesReorderedEvent
    | MemberRolesUpdatedEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a voice event to a server's channel (F006)
 */
export async function publishVoiceEvent(
  serverId: string,
  event: VoiceEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a presence event to multiple servers (F008)
 * Presence updates need to be broadcast to all servers the user belongs to
 */
export async function publishPresenceEvent(
  serverIds: string[],
  event: PresenceUpdateEvent,
): Promise<void> {
  const redis = getRedis();
  const eventJson = JSON.stringify(event);

  // Publish to each server's channel
  await Promise.all(
    serverIds.map((serverId) =>
      redis.publish(`server:${serverId}:messages`, eventJson),
    ),
  );
}

/**
 * Publish a channel/category CRUD event to a server's channel
 */
export async function publishChannelCrudEvent(
  serverId: string,
  event: ChannelCrudEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish a channel event to a server's channel (F005)
 */
export async function publishChannelEvent(
  serverId: string,
  event: ChannelEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish an audit log event to a server's channel (F017)
 */
export async function publishAuditEvent(
  serverId: string,
  event: AuditLogEntryEvent,
): Promise<void> {
  const redis = getRedis();
  const channel = `server:${serverId}:messages`;
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Retry wrapper for fire-and-forget publish calls (F061).
 *
 * Redis pub/sub is at-most-once; a transient publish failure drops the event.
 * This wrapper retries up to `maxAttempts` times with exponential backoff
 * (50ms → 100ms → 200ms, total ≤ 350ms), logs every attempt, and finally
 * logs a give-up with the caller-supplied label. Returns the publish result
 * on success or `null` on give-up so callers can stay fire-and-forget.
 *
 * Use for non-ephemeral events only. Typing/presence should stay unwrapped —
 * losing those is cheaper than retrying.
 */
export async function publishWithRetry<T>(
  publish: () => Promise<T>,
  options: { label: string; maxAttempts?: number; baseDelayMs?: number },
): Promise<T | null> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 50;

  let attempt = 0;
  let lastError: unknown;

  while (attempt < maxAttempts) {
    attempt++;
    try {
      return await publish();
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        pubsubLog.warn("Publish failed, retrying", {
          label: options.label,
          attempt,
          maxAttempts,
          delayMs: delay,
          error:
            lastError instanceof Error ? lastError.message : String(lastError),
        });
        await new Promise((resolve) => {
          setTimeout(resolve, delay);
        });
      }
    }
  }

  pubsubLog.error("Publish failed after all retries", {
    label: options.label,
    attempts: attempt,
    error: lastError instanceof Error ? lastError.message : String(lastError),
  });
  return null;
}

/**
 * Close the subscriber client (for graceful shutdown)
 */
export async function closeSubscriber(): Promise<void> {
  if (subscriberClient) {
    await subscriberClient.quit();
    subscriberClient = null;
    channelHandlers.clear();
  }
}

/**
 * Subscribe to a user's DM channel (F013)
 * Returns an unsubscribe function
 */
export async function subscribeToUserDM(
  userId: string,
  handler: (event: DMEvent) => void,
): Promise<() => void> {
  const channel = `dm:user:${userId}`;
  const sub = getSubscriber();

  if (!channelHandlers.has(channel)) {
    channelHandlers.set(channel, new Set());
    await sub.subscribe(channel);
    pubsubLog.debug("Subscribed to DM channel", { channel });
  }

  // Wrapper to cast the event to DMEvent
  const wrappedHandler = (event: RedisMessageEvent) => {
    handler(event as DMEvent);
  };

  channelHandlers.get(channel)!.add(wrappedHandler);

  // Return unsubscribe function
  return () => {
    const handlers = channelHandlers.get(channel);
    if (handlers) {
      handlers.delete(wrappedHandler);
      // Unsubscribe from Redis if no more handlers
      if (handlers.size === 0) {
        sub.unsubscribe(channel);
        channelHandlers.delete(channel);
        pubsubLog.debug("Unsubscribed from DM channel", { channel });
      }
    }
  };
}
