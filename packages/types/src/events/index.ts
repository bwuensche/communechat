// WebSocket and real-time event types

import type { Message, PresenceStatus, VoiceState } from '../entities';

// Client → Server events
export interface ClientToServerEvents {
  'message:send': MessageSendPayload;
  'message:edit': MessageEditPayload;
  'message:delete': MessageDeletePayload;
  'typing:start': TypingPayload;
  'typing:stop': TypingPayload;
  'presence:update': PresenceUpdatePayload;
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
