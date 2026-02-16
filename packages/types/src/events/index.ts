// WebSocket and real-time event types

import type {
  Message,
  PresenceStatus,
  VoiceState,
  ThreadWithPreview,
  DMConversationPreview,
  DMMessageWithAuthor,
  LiveStream,
  StreamViewer,
  StreamChatMessage,
  StreamQuality,
  AuditLogEntryWithActor,
} from "../entities";
import type { VisualEffectType, VisualEffect } from "../effects";

// Client → Server events
export interface ClientToServerEvents {
  "message:send": MessageSendPayload;
  "message:edit": MessageEditPayload;
  "message:delete": MessageDeletePayload;
  "typing:start": TypingPayload;
  "typing:stop": TypingPayload;
  "presence:update": PresenceUpdatePayload;
  // Thread events (F011)
  "thread:create": ThreadCreatePayload;
  "thread:reply": ThreadReplyPayload;
  // DM events (F013)
  "dm:send": DMSendPayload;
  "dm:edit": DMEditPayload;
  "dm:delete": DMDeletePayload;
  "dm:typing": DMTypingPayload;
  "dm:reaction:add": DMReactionPayload;
  "dm:reaction:remove": DMReactionPayload;
  // Stream events (F014)
  "stream:start": StreamStartPayload;
  "stream:end": StreamEndPayload;
  "stream:join": StreamJoinPayload;
  "stream:leave": StreamLeavePayload;
  "stream:chat": StreamChatPayload;
  // Visual effects events (F028)
  "effect:trigger": EffectTriggerPayload;
  // Component interaction events (GenUI)
  "component:interaction": ComponentInteractionPayload;
}

export interface MessageSendPayload {
  channelId: string;
  content: string;
  nonce: string; // Client-generated ID for optimistic updates
}

export interface MessageEditPayload {
  messageId: string;
  content: string;
}

export interface MessageDeletePayload {
  messageId: string;
}

export interface TypingPayload {
  channelId: string;
}

export interface PresenceUpdatePayload {
  status: PresenceStatus;
  customStatus?: string;
}

// Server → Client events
export interface ServerToClientEvents {
  "message:new": MessageNewEvent;
  "message:updated": Message;
  "message:deleted": MessageDeletedEvent;
  "typing:update": TypingUpdateEvent;
  "presence:update": PresenceEvent;
  "voice:state": VoiceStateEvent;
  "member:join": MemberJoinEvent;
  "member:leave": MemberLeaveEvent;
  "server:update": ServerUpdateEvent;
  "channel:create": ChannelEvent;
  "channel:update": ChannelEvent;
  "channel:delete": ChannelDeleteEvent;
  "category:create": CategoryEvent;
  "category:update": CategoryEvent;
  "category:delete": CategoryDeleteEvent;
  // Thread events (F011)
  "thread:created": ThreadCreatedEvent;
  "thread:reply": ThreadReplyEvent;
  "thread:updated": ThreadUpdatedEvent;
  "thread:archived": ThreadArchivedEvent;
  // DM events (F013)
  "dm:message:new": DMMessageNewEvent;
  "dm:message:updated": DMMessageUpdatedEvent;
  "dm:message:deleted": DMMessageDeletedEvent;
  "dm:typing:update": DMTypingUpdateEvent;
  "dm:reaction:added": DMReactionAddedEvent;
  "dm:reaction:removed": DMReactionRemovedEvent;
  "dm:conversation:new": DMConversationNewEvent;
  // Stream events (F014)
  "stream:started": StreamStartedEvent;
  "stream:ended": StreamEndedEvent;
  "stream:viewer_joined": StreamViewerJoinedEvent;
  "stream:viewer_left": StreamViewerLeftEvent;
  "stream:chat": StreamChatEvent;
  // Audit log events (F017)
  "audit:log_entry": AuditLogEvent;
  // Visual effects events (F028)
  "effect:triggered": EffectTriggeredEvent;
  // Agent status updates
  "agent:status:update": AgentStatusUpdateEvent;
  // Component interaction events (GenUI)
  "component:interaction": ComponentInteractionEvent;
}

export interface MessageNewEvent extends Message {
  nonce?: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

export interface MessageDeletedEvent {
  messageId: string;
  channelId: string;
}

export interface TypingUpdateEvent {
  channelId: string;
  users: Array<{
    id: string;
    username: string;
  }>;
}

export interface PresenceEvent {
  userId: string;
  status: PresenceStatus;
  customStatus?: string;
}

export interface VoiceStateEvent {
  userId: string;
  channelId: string | null;
  state: VoiceState | null;
}

export interface MemberJoinEvent {
  serverId: string;
  userId: string;
  username: string;
}

export interface MemberLeaveEvent {
  serverId: string;
  userId: string;
}

export interface ServerUpdateEvent {
  serverId: string;
  name?: string;
  iconUrl?: string;
  description?: string;
}

export interface ChannelEvent {
  serverId: string;
  channelId: string;
  name: string;
  channelType: "text" | "voice";
  categoryId?: string | null;
  topic?: string | null;
  position?: number;
  createdAt?: string;
}

export interface ChannelDeleteEvent {
  serverId: string;
  channelId: string;
}

// Category events
export interface CategoryEvent {
  serverId: string;
  categoryId: string;
  name: string;
  position?: number;
  createdAt?: string;
}

export interface CategoryDeleteEvent {
  serverId: string;
  categoryId: string;
}

// Redis pub/sub event types
export type RedisMessageEvent =
  | { type: "message:new"; message: Message }
  | { type: "message:updated"; message: Message }
  | { type: "message:deleted"; messageId: string; channelId: string };

export type RedisVoiceEvent =
  | { type: "voice:join"; userId: string; channelId: string }
  | { type: "voice:leave"; userId: string; channelId: string }
  | { type: "voice:mute"; userId: string; muted: boolean }
  | { type: "voice:deafen"; userId: string; deafened: boolean }
  | { type: "voice:screen"; userId: string; streaming: boolean };

// Thread events (F011)

// Client → Server payloads
export interface ThreadCreatePayload {
  messageId: string; // Parent message to start thread from
  content: string; // First reply content (required)
  name?: string; // Optional thread name
  nonce: string; // Client-generated ID for optimistic updates
}

export interface ThreadReplyPayload {
  threadId: string;
  content: string;
  nonce: string;
}

// Server → Client events
export interface ThreadCreatedEvent {
  thread: ThreadWithPreview;
  firstReply: MessageNewEvent;
}

export interface ThreadReplyEvent {
  threadId: string;
  channelId: string;
  parentMessageId: string;
  message: MessageNewEvent;
  replyCount: number;
}

export interface ThreadUpdatedEvent {
  threadId: string;
  channelId: string;
  parentMessageId: string;
  replyCount: number;
  lastReplyAt: string;
  lastReplyAuthorId: string;
}

export interface ThreadArchivedEvent {
  threadId: string;
  channelId: string;
  parentMessageId: string;
}

// Redis pub/sub events for threads
export type RedisThreadEvent =
  | {
      type: "thread:created";
      thread: ThreadWithPreview;
      firstReply: MessageNewEvent;
    }
  | {
      type: "thread:reply";
      threadId: string;
      channelId: string;
      parentMessageId: string;
      message: MessageNewEvent;
      replyCount: number;
    }
  | {
      type: "thread:updated";
      threadId: string;
      channelId: string;
      parentMessageId: string;
      replyCount: number;
      lastReplyAt: string;
      lastReplyAuthorId: string;
    }
  | {
      type: "thread:archived";
      threadId: string;
      channelId: string;
      parentMessageId: string;
    };

// =============================================================================
// F013: Direct Messages Events
// =============================================================================

// Client → Server DM payloads
export interface DMSendPayload {
  conversationId: string;
  content: string;
  nonce: string;
  fileIds?: string[];
}

export interface DMEditPayload {
  messageId: string;
  content: string;
}

export interface DMDeletePayload {
  messageId: string;
}

export interface DMTypingPayload {
  conversationId: string;
}

export interface DMReactionPayload {
  messageId: string;
  emoji: string;
}

// Server → Client DM events
export interface DMMessageNewEvent {
  message: DMMessageWithAuthor;
  conversationId: string;
  nonce?: string;
}

export interface DMMessageUpdatedEvent {
  message: DMMessageWithAuthor;
  conversationId: string;
}

export interface DMMessageDeletedEvent {
  conversationId: string;
  messageId: string;
}

export interface DMTypingUpdateEvent {
  conversationId: string;
  users: Array<{
    id: string;
    username: string;
  }>;
}

export interface DMReactionAddedEvent {
  conversationId: string;
  messageId: string;
  emoji: string;
  userId: string;
  username: string;
}

export interface DMReactionRemovedEvent {
  conversationId: string;
  messageId: string;
  emoji: string;
  userId: string;
}

export interface DMConversationNewEvent {
  conversation: DMConversationPreview;
}

// Redis pub/sub events for DMs
export type RedisDMEvent =
  | {
      type: "dm:message:new";
      message: DMMessageWithAuthor;
      conversationId: string;
      nonce?: string;
    }
  | {
      type: "dm:message:updated";
      message: DMMessageWithAuthor;
      conversationId: string;
    }
  | { type: "dm:message:deleted"; conversationId: string; messageId: string }
  | {
      type: "dm:typing";
      conversationId: string;
      userId: string;
      username: string;
    }
  | {
      type: "dm:reaction:added";
      conversationId: string;
      messageId: string;
      emoji: string;
      userId: string;
      username: string;
    }
  | {
      type: "dm:reaction:removed";
      conversationId: string;
      messageId: string;
      emoji: string;
      userId: string;
    }
  | {
      type: "dm:conversation:new";
      conversation: DMConversationPreview;
      participantIds: string[];
    };

// =============================================================================
// F014: Live Streaming Events
// =============================================================================

// Client → Server stream payloads
export interface StreamStartPayload {
  channelId: string;
  title?: string;
  quality?: StreamQuality;
}

export interface StreamEndPayload {
  channelId: string;
}

export interface StreamJoinPayload {
  channelId: string;
}

export interface StreamLeavePayload {
  channelId: string;
}

export interface StreamChatPayload {
  channelId: string;
  content: string;
}

// Server → Client stream events
export interface StreamStartedEvent {
  type: "stream:started";
  serverId: string;
  channelId: string;
  stream: LiveStream;
}

export interface StreamEndedEvent {
  type: "stream:ended";
  serverId: string;
  channelId: string;
  streamerId: string;
}

export interface StreamViewerJoinedEvent {
  type: "stream:viewer_joined";
  serverId: string;
  channelId: string;
  viewer: StreamViewer;
  viewerCount: number;
}

export interface StreamViewerLeftEvent {
  type: "stream:viewer_left";
  serverId: string;
  channelId: string;
  userId: string;
  viewerCount: number;
}

export interface StreamChatEvent {
  type: "stream:chat";
  serverId: string;
  channelId: string;
  message: StreamChatMessage;
}

// Combined stream event type
export type StreamEvent =
  | StreamStartedEvent
  | StreamEndedEvent
  | StreamViewerJoinedEvent
  | StreamViewerLeftEvent
  | StreamChatEvent;

// Redis pub/sub events for streams
export type RedisStreamEvent =
  | {
      type: "stream:started";
      serverId: string;
      channelId: string;
      stream: LiveStream;
    }
  | {
      type: "stream:ended";
      serverId: string;
      channelId: string;
      streamerId: string;
    }
  | {
      type: "stream:viewer_joined";
      serverId: string;
      channelId: string;
      viewer: StreamViewer;
      viewerCount: number;
    }
  | {
      type: "stream:viewer_left";
      serverId: string;
      channelId: string;
      userId: string;
      viewerCount: number;
    }
  | {
      type: "stream:chat";
      serverId: string;
      channelId: string;
      message: StreamChatMessage;
    };

// =============================================================================
// F017: Audit Log Events
// =============================================================================

// Server → Client audit log event
export interface AuditLogEvent {
  type: "audit:log_entry";
  serverId: string;
  entry: AuditLogEntryWithActor;
}

// Redis pub/sub events for audit logs
export type RedisAuditEvent = {
  type: "audit:log_entry";
  serverId: string;
  entry: AuditLogEntryWithActor;
};

// =============================================================================
// F028: Visual Effects Events
// =============================================================================

// Client → Server payload
export interface EffectTriggerPayload {
  channelId: string;
  effectType: VisualEffectType;
}

// Server → Client event
export interface EffectTriggeredEvent {
  type: "effect:triggered";
  effect: VisualEffect;
}

// Redis pub/sub events for visual effects
export type RedisEffectEvent = {
  type: "effect:triggered";
  effect: VisualEffect;
};

// =============================================================================
// Agent Status Update Events
// =============================================================================

export interface AgentStatusUpdateEvent {
  channelId: string;
  userId: string;
  username: string;
  text: string;
  color: string;
}

// =============================================================================
// GenUI: Component Interaction Events
// =============================================================================

export interface ComponentInteractionPayload {
  messageId: string;
  channelId: string;
  action: string;
  kind: "button" | "select" | "modal-submit";
  values?: string[]; // for select
  fields?: Record<string, string>; // for modal-submit
}

export interface ComponentInteractionEvent {
  type: "component:interaction";
  messageId: string;
  channelId: string;
  userId: string;
  username: string;
  action: string;
  kind: "button" | "select" | "modal-submit";
  values?: string[];
  fields?: Record<string, string>;
}
