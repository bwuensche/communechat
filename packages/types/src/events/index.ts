/**
 * WebSocket and real-time event types for the Commune platform.
 *
 * All client-to-server messages are validated at the gateway via Zod schemas
 * (see ws-validation.ts). Successful operations broadcast results to relevant
 * clients via Redis pub/sub; only errors are sent back directly on the WebSocket.
 *
 * @module events
 */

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

/**
 * Events sent from the client to the server over WebSocket.
 * Each event type maps to a payload interface that is validated by a
 * corresponding Zod schema in ws-validation.ts before dispatch.
 */
export interface ClientToServerEvents {
  /** Sends a new message to a channel. Proxied to Chat Service which handles persistence and Redis pub/sub broadcast. */
  "message:send": MessageSendPayload;
  /** Edits an existing message. Only the message author can edit. Proxied to Chat Service. */
  "message:edit": MessageEditPayload;
  /** Soft-deletes a message. Also triggers fire-and-forget cleanup of file attachments. Proxied to Chat Service. */
  "message:delete": MessageDeletePayload;
  /** Signals that the user started typing in a channel. Broadcasts typing indicator to channel members after membership check. */
  "typing:start": TypingPayload;
  /** Signals that the user stopped typing in a channel. Broadcasts updated typing indicator to channel members. */
  "typing:stop": TypingPayload;
  /** Manually updates the user's presence status (online/idle/dnd/offline) and optional custom status text. */
  "presence:update": PresenceUpdatePayload;
  /** Creates a new thread from a parent message with an initial reply. Proxied to Chat Service. (F011) */
  "thread:create": ThreadCreatePayload;
  /** Posts a reply to an existing thread. Proxied to Chat Service. (F011) */
  "thread:reply": ThreadReplyPayload;
  /** Sends a direct message in a DM conversation. Proxied to Chat Service via dm-client. (F013) */
  "dm:send": DMSendPayload;
  /** Edits a direct message. Only the message author can edit. (F013) */
  "dm:edit": DMEditPayload;
  /** Deletes a direct message. (F013) */
  "dm:delete": DMDeletePayload;
  /** Signals that the user is typing in a DM conversation. Broadcasts to conversation participants. (F013) */
  "dm:typing": DMTypingPayload;
  /** Adds an emoji reaction to a DM message. (F013) */
  "dm:reaction:add": DMReactionPayload;
  /** Removes an emoji reaction from a DM message. (F013) */
  "dm:reaction:remove": DMReactionPayload;
  /** Starts a live stream in a voice channel. Rate-limited. (F014) */
  "stream:start": StreamStartPayload;
  /** Ends the user's active live stream. Only the streamer can end their own stream. (F014) */
  "stream:end": StreamEndPayload;
  /** Joins an active live stream as a viewer. Rate-limited. (F014) */
  "stream:join": StreamJoinPayload;
  /** Leaves a live stream the user is currently viewing. (F014) */
  "stream:leave": StreamLeavePayload;
  /** Sends a chat message in a live stream's chat overlay. Rate-limited. (F014) */
  "stream:chat": StreamChatPayload;
  /** Triggers a visual effect in a channel. Rate-limited (5s cooldown). Requires USE_VISUAL_EFFECTS permission. (F028) */
  "effect:trigger": EffectTriggerPayload;
  /** Sends a UI component interaction (button click, select, modal submit) to a bot. Rate-limited. Proxied to Chat Service. (GenUI) */
  "component:interaction": ComponentInteractionPayload;
}

/**
 * Payload for creating a new message via WebSocket.
 * Validated by messageSendSchema (channelId must be UUID, content max 2000 chars, nonce 1-64 chars).
 * @property channelId - Target channel UUID to post the message in
 * @property content - Message text content (max 2000 characters)
 * @property nonce - Client-generated ID for deduplication and optimistic UI updates
 */
export interface MessageSendPayload {
  channelId: string;
  content: string;
  nonce: string;
}

/**
 * Payload for editing an existing message via WebSocket.
 * Validated by messageEditSchema (messageId must be UUID, content 1-2000 chars).
 * @property messageId - UUID of the message to edit (must be authored by the sender)
 * @property content - Updated message text content
 */
export interface MessageEditPayload {
  messageId: string;
  content: string;
}

/**
 * Payload for deleting a message via WebSocket.
 * Validated by messageDeleteSchema (messageId must be UUID).
 * Also triggers fire-and-forget cleanup of any file attachments.
 * @property messageId - UUID of the message to delete (must be authored by the sender)
 */
export interface MessageDeletePayload {
  messageId: string;
}

/**
 * Payload for typing indicator events (start/stop).
 * Used for both typing:start and typing:stop events.
 * Membership is verified before broadcasting typing state to channel members.
 * @property channelId - UUID of the channel where the user is typing
 */
export interface TypingPayload {
  channelId: string;
}

/**
 * Payload for manually updating the user's presence status.
 * Validated by presenceUpdateSchema. Broadcasts to all servers the user belongs to.
 * @property status - Desired presence status: "online", "idle", "dnd", or "offline"
 * @property customStatus - Optional custom status text (max 128 characters)
 */
export interface PresenceUpdatePayload {
  status: PresenceStatus;
  customStatus?: string;
}

/**
 * Events sent from the server to the client over WebSocket.
 * These are broadcast via Redis pub/sub to all connected clients
 * subscribed to the relevant server or DM conversation channel.
 */
export interface ServerToClientEvents {
  /** A new message was created in a channel. Includes full author info and optional nonce for sender dedup. */
  "message:new": MessageNewEvent;
  /** A message was edited. Contains the full updated message. */
  "message:updated": Message;
  /** A message was deleted. Contains the messageId and channelId for UI removal. */
  "message:deleted": MessageDeletedEvent;
  /** Typing indicator update for a channel. Contains the current list of users typing. */
  "typing:update": TypingUpdateEvent;
  /** A user's presence status changed (online/idle/dnd/offline). Filtered by privacy settings. */
  "presence:update": PresenceEvent;
  /** A user's voice state changed (joined/left channel, mute/deafen toggled). */
  "voice:state": VoiceStateEvent;
  /** A new member joined a server. */
  "member:join": MemberJoinEvent;
  /** A member left a server. */
  "member:leave": MemberLeaveEvent;
  /** Server settings were updated (name, icon, description). */
  "server:update": ServerUpdateEvent;
  /** A new channel was created in a server. */
  "channel:create": ChannelEvent;
  /** A channel's settings were updated (name, topic, position). */
  "channel:update": ChannelEvent;
  /** A channel was deleted from a server. */
  "channel:delete": ChannelDeleteEvent;
  /** A new category was created in a server. */
  "category:create": CategoryEvent;
  /** A category's settings were updated. */
  "category:update": CategoryEvent;
  /** A category was deleted from a server. */
  "category:delete": CategoryDeleteEvent;
  /** A new thread was created from a parent message. Includes thread metadata and the first reply. (F011) */
  "thread:created": ThreadCreatedEvent;
  /** A new reply was posted in a thread. Includes the message and updated reply count. (F011) */
  "thread:reply": ThreadReplyEvent;
  /** Thread metadata was updated (reply count, last reply timestamp). (F011) */
  "thread:updated": ThreadUpdatedEvent;
  /** A thread was archived and is no longer accepting new replies. (F011) */
  "thread:archived": ThreadArchivedEvent;
  /** A new DM message was received. Sent to all participants of the conversation. (F013) */
  "dm:message:new": DMMessageNewEvent;
  /** A DM message was edited. (F013) */
  "dm:message:updated": DMMessageUpdatedEvent;
  /** A DM message was deleted. (F013) */
  "dm:message:deleted": DMMessageDeletedEvent;
  /** Typing indicator update for a DM conversation. (F013) */
  "dm:typing:update": DMTypingUpdateEvent;
  /** An emoji reaction was added to a DM message. (F013) */
  "dm:reaction:added": DMReactionAddedEvent;
  /** An emoji reaction was removed from a DM message. (F013) */
  "dm:reaction:removed": DMReactionRemovedEvent;
  /** A new DM conversation was created (e.g., first message to a new user). (F013) */
  "dm:conversation:new": DMConversationNewEvent;
  /** A live stream started in a voice channel. (F014) */
  "stream:started": StreamStartedEvent;
  /** A live stream ended. (F014) */
  "stream:ended": StreamEndedEvent;
  /** A viewer joined an active live stream. Includes updated viewer count. (F014) */
  "stream:viewer_joined": StreamViewerJoinedEvent;
  /** A viewer left an active live stream. Includes updated viewer count. (F014) */
  "stream:viewer_left": StreamViewerLeftEvent;
  /** A chat message was sent in a live stream's chat overlay. (F014) */
  "stream:chat": StreamChatEvent;
  /** A new audit log entry was created for a server action. Sent to server admins. (F017) */
  "audit:log_entry": AuditLogEvent;
  /** A visual effect was triggered in a channel. Broadcast to all channel members. (F028) */
  "effect:triggered": EffectTriggeredEvent;
  /** An agent (bot) status update for display in the channel. */
  "agent:status:update": AgentStatusUpdateEvent;
  /** A UI component interaction was processed (button click, select change, modal submit). (GenUI) */
  "component:interaction": ComponentInteractionEvent;
}

/**
 * Event broadcast when a new message is created in a channel.
 * Extends the base Message entity with embedded author info and an optional nonce
 * that the sending client uses for optimistic update reconciliation.
 * @property nonce - Client-generated dedup ID, present only for the message sender
 * @property author - Embedded author details for immediate rendering without a lookup
 */
export interface MessageNewEvent extends Message {
  nonce?: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

/**
 * Event broadcast when a message is deleted from a channel.
 * @property messageId - UUID of the deleted message
 * @property channelId - UUID of the channel the message was in (for UI targeting)
 */
export interface MessageDeletedEvent {
  messageId: string;
  channelId: string;
}

/**
 * Event broadcast when the set of currently-typing users in a channel changes.
 * Contains the full list of users currently typing (not a diff).
 * @property channelId - UUID of the channel
 * @property users - Current list of users typing in this channel
 */
export interface TypingUpdateEvent {
  channelId: string;
  users: Array<{
    id: string;
    username: string;
  }>;
}

/**
 * Event broadcast when a user's presence status changes.
 * Filtered by privacy settings via allowedUserIds before delivery.
 * @property userId - UUID of the user whose status changed
 * @property status - New presence status
 * @property customStatus - Optional custom status text (max 128 chars)
 */
export interface PresenceEvent {
  userId: string;
  status: PresenceStatus;
  customStatus?: string;
}

/**
 * Event broadcast when a user's voice state changes (join/leave/mute/deafen/speak).
 * @property userId - UUID of the user whose voice state changed
 * @property channelId - Voice channel UUID, or null if the user left all voice channels
 * @property state - Current voice state flags, or null if disconnected
 */
export interface VoiceStateEvent {
  userId: string;
  channelId: string | null;
  state: VoiceState | null;
}

/**
 * Event broadcast when a new member joins a server.
 * @property serverId - UUID of the server
 * @property userId - UUID of the new member
 * @property username - Display username of the new member
 */
export interface MemberJoinEvent {
  serverId: string;
  userId: string;
  username: string;
}

/**
 * Event broadcast when a member leaves a server.
 * @property serverId - UUID of the server
 * @property userId - UUID of the departing member
 */
export interface MemberLeaveEvent {
  serverId: string;
  userId: string;
}

/**
 * Event broadcast when server settings are updated.
 * Only changed fields are included.
 * @property serverId - UUID of the updated server
 * @property name - New server name, if changed
 * @property iconUrl - New server icon URL, if changed
 * @property description - New server description, if changed
 */
export interface ServerUpdateEvent {
  serverId: string;
  name?: string;
  iconUrl?: string;
  description?: string;
}

/**
 * Event broadcast when a channel is created or updated.
 * Used for both channel:create and channel:update events.
 * @property serverId - UUID of the server containing the channel
 * @property channelId - UUID of the channel
 * @property name - Channel name
 * @property channelType - Whether this is a "text" or "voice" channel
 * @property categoryId - Parent category UUID, or null if uncategorized
 * @property topic - Channel topic/description
 * @property position - Sort order position within the category
 * @property createdAt - ISO timestamp of channel creation (present on create events)
 */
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

/**
 * Event broadcast when a channel is deleted.
 * @property serverId - UUID of the server the channel belonged to
 * @property channelId - UUID of the deleted channel
 */
export interface ChannelDeleteEvent {
  serverId: string;
  channelId: string;
}

/**
 * Event broadcast when a category is created or updated.
 * Used for both category:create and category:update events.
 * @property serverId - UUID of the server containing the category
 * @property categoryId - UUID of the category
 * @property name - Category name
 * @property position - Sort order position
 * @property createdAt - ISO timestamp of category creation (present on create events)
 */
export interface CategoryEvent {
  serverId: string;
  categoryId: string;
  name: string;
  position?: number;
  createdAt?: string;
}

/**
 * Event broadcast when a category is deleted.
 * @property serverId - UUID of the server the category belonged to
 * @property categoryId - UUID of the deleted category
 */
export interface CategoryDeleteEvent {
  serverId: string;
  categoryId: string;
}

/**
 * Discriminated union of message events published to Redis pub/sub on channel `server:{serverId}:messages`.
 * The gateway's Redis subscriber forwards these to connected WebSocket clients.
 */
export type RedisMessageEvent =
  | { type: "message:new"; message: Message }
  | { type: "message:updated"; message: Message }
  | { type: "message:deleted"; messageId: string; channelId: string };

/**
 * Discriminated union of voice state events published to Redis pub/sub.
 * Used to synchronize voice channel state across gateway instances.
 */
export type RedisVoiceEvent =
  | { type: "voice:join"; userId: string; channelId: string }
  | { type: "voice:leave"; userId: string; channelId: string }
  | { type: "voice:mute"; userId: string; muted: boolean }
  | { type: "voice:deafen"; userId: string; deafened: boolean }
  | { type: "voice:screen"; userId: string; streaming: boolean };

// Thread events (F011)

/**
 * Payload for creating a new thread from a parent message.
 * Validated by threadCreateSchema (messageId UUID, content max 2000 chars, name max 100 chars, nonce 1-64 chars).
 * The Chat Service creates the thread and its first reply atomically.
 * @property messageId - UUID of the parent message to start the thread from
 * @property content - First reply content (required, max 2000 characters)
 * @property name - Optional thread name (max 100 characters); defaults to truncated parent message
 * @property nonce - Client-generated ID for deduplication and optimistic updates
 */
export interface ThreadCreatePayload {
  messageId: string;
  content: string;
  name?: string;
  nonce: string;
}

/**
 * Payload for replying to an existing thread.
 * Validated by threadReplySchema (threadId UUID, content max 2000 chars, nonce 1-64 chars).
 * @property threadId - UUID of the thread to reply in
 * @property content - Reply message content (max 2000 characters)
 * @property nonce - Client-generated ID for deduplication and optimistic updates
 */
export interface ThreadReplyPayload {
  threadId: string;
  content: string;
  nonce: string;
}

/**
 * Event broadcast when a new thread is created from a parent message.
 * @property thread - Full thread metadata with preview of recent replies
 * @property firstReply - The initial reply message that created the thread
 */
export interface ThreadCreatedEvent {
  thread: ThreadWithPreview;
  firstReply: MessageNewEvent;
}

/**
 * Event broadcast when a new reply is posted in a thread.
 * @property threadId - UUID of the thread
 * @property channelId - UUID of the parent channel
 * @property parentMessageId - UUID of the message the thread is attached to
 * @property message - The new reply message with author info
 * @property replyCount - Updated total reply count for the thread
 */
export interface ThreadReplyEvent {
  threadId: string;
  channelId: string;
  parentMessageId: string;
  message: MessageNewEvent;
  replyCount: number;
}

/**
 * Event broadcast when thread metadata is updated (new replies, etc.).
 * Used by the parent channel view to show updated thread indicators.
 * @property threadId - UUID of the thread
 * @property channelId - UUID of the parent channel
 * @property parentMessageId - UUID of the message the thread is attached to
 * @property replyCount - Updated total reply count
 * @property lastReplyAt - ISO timestamp of the most recent reply
 * @property lastReplyAuthorId - UUID of the user who posted the most recent reply
 */
export interface ThreadUpdatedEvent {
  threadId: string;
  channelId: string;
  parentMessageId: string;
  replyCount: number;
  lastReplyAt: string;
  lastReplyAuthorId: string;
}

/**
 * Event broadcast when a thread is archived and no longer accepts new replies.
 * @property threadId - UUID of the archived thread
 * @property channelId - UUID of the parent channel
 * @property parentMessageId - UUID of the message the thread was attached to
 */
export interface ThreadArchivedEvent {
  threadId: string;
  channelId: string;
  parentMessageId: string;
}

/** Discriminated union of thread events published to Redis pub/sub on channel `server:{serverId}:messages`. */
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

/**
 * Payload for sending a direct message in a conversation.
 * Validated by dmSendSchema (conversationId UUID, content max 2000 chars, nonce 1-64 chars).
 * Proxied to Chat Service via dm-client. Stops typing indicator on success.
 * @property conversationId - UUID of the DM conversation
 * @property content - Message text content (max 2000 characters)
 * @property nonce - Client-generated ID for deduplication and optimistic updates
 * @property fileIds - Optional array of uploaded file UUIDs to attach to the message
 */
export interface DMSendPayload {
  conversationId: string;
  content: string;
  nonce: string;
  fileIds?: string[];
}

/**
 * Payload for editing a direct message.
 * Validated by dmEditSchema (messageId UUID, content 1-2000 chars).
 * @property messageId - UUID of the DM message to edit (must be authored by the sender)
 * @property content - Updated message text content
 */
export interface DMEditPayload {
  messageId: string;
  content: string;
}

/**
 * Payload for deleting a direct message.
 * Validated by dmDeleteSchema (messageId UUID).
 * @property messageId - UUID of the DM message to delete
 */
export interface DMDeletePayload {
  messageId: string;
}

/**
 * Payload for DM typing indicator.
 * Validated by dmTypingSchema (conversationId UUID).
 * Verifies the user is a participant before broadcasting to other conversation members.
 * @property conversationId - UUID of the DM conversation
 */
export interface DMTypingPayload {
  conversationId: string;
}

/**
 * Payload for adding or removing a reaction on a DM message.
 * Used for both dm:reaction:add and dm:reaction:remove events.
 * Validated by dmReactionAddSchema/dmReactionRemoveSchema (messageId UUID, emoji 1-64 chars).
 * @property messageId - UUID of the DM message to react to
 * @property emoji - Emoji string (Unicode or custom emoji identifier, max 64 chars)
 */
export interface DMReactionPayload {
  messageId: string;
  emoji: string;
}

/**
 * Event broadcast when a new DM message is received.
 * Sent to all participants of the conversation via Redis pub/sub on `dm:user:{userId}`.
 * @property message - Full DM message with embedded author info
 * @property conversationId - UUID of the DM conversation
 * @property nonce - Client-generated dedup ID, present only for the message sender
 */
export interface DMMessageNewEvent {
  message: DMMessageWithAuthor;
  conversationId: string;
  nonce?: string;
}

/**
 * Event broadcast when a DM message is edited.
 * @property message - Full updated DM message with author info
 * @property conversationId - UUID of the DM conversation
 */
export interface DMMessageUpdatedEvent {
  message: DMMessageWithAuthor;
  conversationId: string;
}

/**
 * Event broadcast when a DM message is deleted.
 * @property conversationId - UUID of the DM conversation
 * @property messageId - UUID of the deleted message
 */
export interface DMMessageDeletedEvent {
  conversationId: string;
  messageId: string;
}

/**
 * Event broadcast when the set of currently-typing users in a DM conversation changes.
 * Contains the full list of users currently typing (not a diff).
 * @property conversationId - UUID of the DM conversation
 * @property users - Current list of users typing in this conversation
 */
export interface DMTypingUpdateEvent {
  conversationId: string;
  users: Array<{
    id: string;
    username: string;
  }>;
}

/**
 * Event broadcast when a reaction is added to a DM message.
 * @property conversationId - UUID of the DM conversation
 * @property messageId - UUID of the reacted message
 * @property emoji - Emoji that was added
 * @property userId - UUID of the user who added the reaction
 * @property username - Username of the user who added the reaction
 */
export interface DMReactionAddedEvent {
  conversationId: string;
  messageId: string;
  emoji: string;
  userId: string;
  username: string;
}

/**
 * Event broadcast when a reaction is removed from a DM message.
 * @property conversationId - UUID of the DM conversation
 * @property messageId - UUID of the message
 * @property emoji - Emoji that was removed
 * @property userId - UUID of the user whose reaction was removed
 */
export interface DMReactionRemovedEvent {
  conversationId: string;
  messageId: string;
  emoji: string;
  userId: string;
}

/**
 * Event broadcast when a new DM conversation is created.
 * Sent to all participants of the new conversation.
 * @property conversation - Preview of the new DM conversation including participants
 */
export interface DMConversationNewEvent {
  conversation: DMConversationPreview;
}

/** Discriminated union of DM events published to Redis pub/sub on channel `dm:user:{userId}`. */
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

/**
 * Payload for starting a live stream in a voice channel.
 * Rate-limited at the gateway. Validated by streamStartSchema.
 * @property channelId - UUID of the voice channel to stream in
 * @property title - Optional stream title (max 100 characters)
 * @property quality - Stream quality preset; defaults to "1080p30"
 */
export interface StreamStartPayload {
  channelId: string;
  title?: string;
  quality?: StreamQuality;
}

/**
 * Payload for ending the user's active live stream.
 * @property channelId - UUID of the voice channel where the stream is active
 */
export interface StreamEndPayload {
  channelId: string;
}

/**
 * Payload for joining an active live stream as a viewer.
 * Rate-limited at the gateway. Returns stream info and LiveKit token on success.
 * @property channelId - UUID of the voice channel with an active stream
 */
export interface StreamJoinPayload {
  channelId: string;
}

/**
 * Payload for leaving a live stream the user is currently viewing.
 * @property channelId - UUID of the voice channel with the stream
 */
export interface StreamLeavePayload {
  channelId: string;
}

/**
 * Payload for sending a chat message in a live stream's chat overlay.
 * Rate-limited at the gateway. Validated by streamChatWsSchema (content 1-500 chars).
 * @property channelId - UUID of the voice channel with the stream
 * @property content - Chat message text (1-500 characters)
 */
export interface StreamChatPayload {
  channelId: string;
  content: string;
}

/**
 * Event broadcast when a live stream starts in a voice channel.
 * @property serverId - UUID of the server
 * @property channelId - UUID of the voice channel
 * @property stream - Full stream metadata including streamer info
 */
export interface StreamStartedEvent {
  type: "stream:started";
  serverId: string;
  channelId: string;
  stream: LiveStream;
}

/**
 * Event broadcast when a live stream ends.
 * @property serverId - UUID of the server
 * @property channelId - UUID of the voice channel
 * @property streamerId - UUID of the user who was streaming
 */
export interface StreamEndedEvent {
  type: "stream:ended";
  serverId: string;
  channelId: string;
  streamerId: string;
}

/**
 * Event broadcast when a viewer joins an active live stream.
 * @property serverId - UUID of the server
 * @property channelId - UUID of the voice channel
 * @property viewer - Info about the new viewer (userId, username, avatar)
 * @property viewerCount - Updated total viewer count
 */
export interface StreamViewerJoinedEvent {
  type: "stream:viewer_joined";
  serverId: string;
  channelId: string;
  viewer: StreamViewer;
  viewerCount: number;
}

/**
 * Event broadcast when a viewer leaves an active live stream.
 * @property serverId - UUID of the server
 * @property channelId - UUID of the voice channel
 * @property userId - UUID of the departing viewer
 * @property viewerCount - Updated total viewer count
 */
export interface StreamViewerLeftEvent {
  type: "stream:viewer_left";
  serverId: string;
  channelId: string;
  userId: string;
  viewerCount: number;
}

/**
 * Event broadcast when a chat message is sent in a live stream's overlay.
 * @property serverId - UUID of the server
 * @property channelId - UUID of the voice channel
 * @property message - The stream chat message with sender info
 */
export interface StreamChatEvent {
  type: "stream:chat";
  serverId: string;
  channelId: string;
  message: StreamChatMessage;
}

/** Discriminated union of all stream event types for type-safe handling. */
export type StreamEvent =
  | StreamStartedEvent
  | StreamEndedEvent
  | StreamViewerJoinedEvent
  | StreamViewerLeftEvent
  | StreamChatEvent;

/** Discriminated union of stream events published to Redis pub/sub on channel `server:{serverId}:messages`. */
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

/**
 * Event broadcast when a new audit log entry is created for a server action.
 * Delivered to server administrators who have the VIEW_AUDIT_LOG permission.
 * @property type - Event discriminator
 * @property serverId - UUID of the server where the action occurred
 * @property entry - Full audit log entry including actor info
 */
export interface AuditLogEvent {
  type: "audit:log_entry";
  serverId: string;
  entry: AuditLogEntryWithActor;
}

/** Audit log event published to Redis pub/sub on channel `server:{serverId}:messages`. */
export type RedisAuditEvent = {
  type: "audit:log_entry";
  serverId: string;
  entry: AuditLogEntryWithActor;
};

// =============================================================================
// F028: Visual Effects Events
// =============================================================================

/**
 * Payload for triggering a visual effect in a channel.
 * Validated by effectTriggerSchema. Rate-limited (5s cooldown per user).
 * Requires USE_VISUAL_EFFECTS permission on the server.
 * The effect is broadcast to all members viewing the channel.
 * @property channelId - UUID of the channel to trigger the effect in
 * @property effectType - Type of visual effect (fireworks, hearts, confetti, etc.)
 */
export interface EffectTriggerPayload {
  channelId: string;
  effectType: VisualEffectType;
}

/**
 * Event broadcast when a visual effect is triggered in a channel.
 * Contains the full effect metadata including duration for client-side rendering.
 * @property type - Event discriminator
 * @property effect - Full effect info including triggeredBy user, duration, and start time
 */
export interface EffectTriggeredEvent {
  type: "effect:triggered";
  effect: VisualEffect;
}

/** Visual effects event published to Redis pub/sub on channel `server:{serverId}:messages`. */
export type RedisEffectEvent = {
  type: "effect:triggered";
  effect: VisualEffect;
};

// =============================================================================
// Agent Status Update Events
// =============================================================================

/**
 * Event broadcast when an agent (bot) wants to display a status indicator in a channel.
 * Used by LLM-based bots to show "thinking", "generating", etc. states.
 * @property channelId - UUID of the channel to display the status in
 * @property userId - UUID of the agent/bot user
 * @property username - Display name of the agent/bot
 * @property text - Status text to display (e.g., "Thinking...", "Generating response...")
 * @property color - CSS color string for the status indicator
 */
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

/**
 * Payload for a UI component interaction sent from the client.
 * Validated by componentInteractionSchema. Rate-limited at the gateway.
 * Proxied to the Chat Service which forwards to the appropriate bot via webhook.
 * @property messageId - UUID of the message containing the interactive component
 * @property channelId - UUID of the channel the message is in
 * @property action - Action identifier defined by the bot (max 100 chars)
 * @property kind - Type of interaction: button click, select menu change, or modal form submission
 * @property values - Selected values for "select" interactions (max 25 items, each max 500 chars)
 * @property fields - Form field values for "modal-submit" interactions (each value max 4000 chars)
 */
export interface ComponentInteractionPayload {
  messageId: string;
  channelId: string;
  action: string;
  kind: "button" | "select" | "modal-submit";
  values?: string[];
  fields?: Record<string, string>;
}

/**
 * Event broadcast when a UI component interaction is processed.
 * Includes the interacting user's info so bots can respond contextually.
 * @property type - Event discriminator
 * @property messageId - UUID of the message containing the interactive component
 * @property channelId - UUID of the channel
 * @property userId - UUID of the user who interacted
 * @property username - Username of the user who interacted
 * @property action - Action identifier from the component
 * @property kind - Type of interaction
 * @property values - Selected values for "select" interactions
 * @property fields - Form field values for "modal-submit" interactions
 */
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
