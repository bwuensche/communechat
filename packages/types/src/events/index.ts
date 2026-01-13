// WebSocket and real-time event types

import type { Message, PresenceStatus, VoiceState, ThreadSummary, ThreadWithPreview } from '../entities';

// Client → Server events
export interface ClientToServerEvents {
  'message:send': MessageSendPayload;
  'message:edit': MessageEditPayload;
  'message:delete': MessageDeletePayload;
  'typing:start': TypingPayload;
  'typing:stop': TypingPayload;
  'presence:update': PresenceUpdatePayload;
  // Thread events (F011)
  'thread:create': ThreadCreatePayload;
  'thread:reply': ThreadReplyPayload;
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
  'message:new': MessageNewEvent;
  'message:updated': Message;
  'message:deleted': MessageDeletedEvent;
  'typing:update': TypingUpdateEvent;
  'presence:update': PresenceEvent;
  'voice:state': VoiceStateEvent;
  'member:join': MemberJoinEvent;
  'member:leave': MemberLeaveEvent;
  'server:update': ServerUpdateEvent;
  'channel:create': ChannelEvent;
  'channel:update': ChannelEvent;
  'channel:delete': ChannelDeleteEvent;
  // Thread events (F011)
  'thread:created': ThreadCreatedEvent;
  'thread:reply': ThreadReplyEvent;
  'thread:updated': ThreadUpdatedEvent;
  'thread:archived': ThreadArchivedEvent;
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
  type: 'text' | 'voice';
}

export interface ChannelDeleteEvent {
  serverId: string;
  channelId: string;
}

// Redis pub/sub event types
export type RedisMessageEvent =
  | { type: 'message:new'; message: Message }
  | { type: 'message:updated'; message: Message }
  | { type: 'message:deleted'; messageId: string; channelId: string };

export type RedisVoiceEvent =
  | { type: 'voice:join'; userId: string; channelId: string }
  | { type: 'voice:leave'; userId: string; channelId: string }
  | { type: 'voice:mute'; userId: string; muted: boolean }
  | { type: 'voice:deafen'; userId: string; deafened: boolean }
  | { type: 'voice:screen'; userId: string; streaming: boolean };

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
  | { type: 'thread:created'; thread: ThreadWithPreview; firstReply: MessageNewEvent }
  | { type: 'thread:reply'; threadId: string; channelId: string; parentMessageId: string; message: MessageNewEvent; replyCount: number }
  | { type: 'thread:updated'; threadId: string; channelId: string; parentMessageId: string; replyCount: number; lastReplyAt: string; lastReplyAuthorId: string }
  | { type: 'thread:archived'; threadId: string; channelId: string; parentMessageId: string };
