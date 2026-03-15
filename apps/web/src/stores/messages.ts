// Messages store with optimistic updates (F004c)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import type {
  User,
  ComponentMessage,
  ComponentBlock,
  ContainerStyle,
  Attachment,
  ReactionSummary,
  LinkPreview,
} from "@commune/types";
import {
  playMessageSentSound,
  playUploadCompleteSound,
  playErrorSound,
} from "../hooks/useAudioNotifications";
import { handleIfRateLimited, RateLimitError } from "../lib/api";
import { api } from "../lib/rpc";
import { apiCall, formDataFetch } from "../lib/api-helpers";

export type { Attachment, ReactionSummary, LinkPreview };

// Message author
export interface MessageAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

// Message type
export interface Message {
  id: string;
  channelId: string;
  content: string;
  author: MessageAuthor;
  editedAt: string | null;
  createdAt: string;
  attachments?: Attachment[];
  reactions?: ReactionSummary[]; // F012
  linkPreviews?: LinkPreview[]; // F015
  // Pinned message fields (F016)
  isPinned?: boolean;
  pinnedAt?: string | null;
  pinnedBy?: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  // GenUI component blocks
  components?: ComponentMessage;
  // Streaming state
  streaming?: boolean; // true during active streaming
  streamingUpdatedAt?: number; // timestamp of last streaming update (for staleness)
  // Component streaming state (F050)
  streamingComponents?: {
    phase: "skeleton" | "filling" | "complete";
    container?: ContainerStyle;
    blocks: Array<{
      type: string;
      phase: "skeleton" | "partial" | "complete";
      data: Partial<ComponentBlock> | null;
    }>;
  };
  // Optimistic update fields
  nonce?: string;
  pending?: boolean;
  error?: string;
}

// Pinned message with author details (F016)
export interface PinnedMessageWithAuthor {
  id: string;
  channelId: string;
  content: string;
  author: MessageAuthor;
  createdAt: string;
  editedAt: string | null;
  isPinned: boolean;
  pinnedAt: string;
  pinnedBy: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  attachments?: Attachment[];
  reactions?: ReactionSummary[];
  linkPreviews?: LinkPreview[];
}

// Typing user
export interface TypingUser {
  id: string;
  username: string;
}

// Upload progress tracking (F009)
export interface UploadProgress {
  fileId: string;
  filename: string;
  progress: number; // 0-100
  error?: string;
}

// Agent status entry
export interface AgentStatusEntry {
  userId: string;
  username: string;
  text: string;
  color: string;
  receivedAt: number;
  displayUntil: number; // minimum time this status should be visible
}

// Minimum display time for agent statuses (prevents flashing)
const AGENT_STATUS_MIN_DISPLAY_MS = 500;

// Pending clear/change timeouts for agent statuses
// Key: `${channelId}:${userId}`
const agentStatusPendingTimers = new Map<
  string,
  ReturnType<typeof setTimeout>
>();

interface MessagesState {
  // State
  messages: Map<string, Message[]>; // channelId -> messages
  hasMore: Map<string, boolean>; // channelId -> hasMore
  loading: Map<string, boolean>; // channelId -> loading
  typingUsers: Map<string, TypingUser[]>; // channelId -> users
  editingMessageId: string | null;
  uploadingFiles: UploadProgress[]; // F009: Track file uploads
  // Pin state (F016)
  pinnedMessages: Map<string, PinnedMessageWithAuthor[]>; // channelId -> pinned messages
  pinnedMessagesLoading: Map<string, boolean>; // channelId -> loading
  showPinnedPanel: Map<string, boolean>; // channelId -> panel visibility
  // F035: Unread state
  firstUnreadMessageId: Map<string, string | null>; // channelId -> first unread message ID
  // Agent status
  agentStatuses: Map<string, Map<string, AgentStatusEntry>>; // channelId -> userId -> status

  // Actions
  fetchMessages: (channelId: string, before?: string) => Promise<void>;
  sendMessage: (channelId: string, content: string, fileIds?: string[]) => void;
  sendMessageWithFiles: (
    channelId: string,
    content: string,
    files: File[],
  ) => Promise<void>;
  uploadFile: (channelId: string, file: File) => Promise<Attachment | null>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  startTyping: (channelId: string) => void;
  stopTyping: (channelId: string) => void;
  setEditingMessage: (messageId: string | null) => void;
  clearUploadProgress: () => void;
  // Reaction actions (F012)
  addReaction: (messageId: string, channelId: string, emoji: string) => void;
  removeReaction: (messageId: string, channelId: string, emoji: string) => void;
  // Pin actions (F016)
  fetchPinnedMessages: (channelId: string) => Promise<void>;
  pinMessage: (messageId: string, channelId: string) => void;
  unpinMessage: (messageId: string, channelId: string) => void;
  togglePinnedPanel: (channelId: string) => void;
  jumpToMessage: (messageId: string, channelId: string) => void;
  fetchMessagesAround: (channelId: string, messageId: string) => Promise<void>;
  // GenUI component interaction
  sendComponentInteraction: (
    messageId: string,
    channelId: string,
    action: string,
    kind: string,
    values?: string[],
    fields?: Record<string, string>,
  ) => void;
  // F035: Read state actions
  markChannelAsRead: (channelId: string) => Promise<void>;
  clearFirstUnreadMessage: (channelId: string) => void;
  resetFirstUnreadMessage: (channelId: string) => void;
  getFirstUnreadMessageId: (channelId: string) => string | null;

  // WebSocket event handlers
  handleMessageNew: (data: {
    message: Message;
    nonce?: string;
    streaming?: boolean;
  }) => void;
  handleMessageUpdated: (data: { message: Message }) => void;
  handleMessageDeleted: (data: {
    messageId: string;
    channelId: string;
  }) => void;
  handleTypingUpdate: (data: {
    channelId: string;
    users: TypingUser[];
  }) => void;
  // Reaction event handlers (F012)
  handleReactionAdded: (data: {
    messageId: string;
    channelId: string;
    reaction: { emoji: string; userId: string; username: string };
  }) => void;
  handleReactionRemoved: (data: {
    messageId: string;
    channelId: string;
    emoji: string;
    userId: string;
  }) => void;
  // Pin event handlers (F016)
  handleMessagePinned: (data: {
    messageId: string;
    channelId: string;
    pinnedBy: {
      id: string;
      username: string;
      displayName: string;
      avatarUrl: string | null;
    };
    pinnedAt: string;
    message: PinnedMessageWithAuthor;
  }) => void;
  handleMessageUnpinned: (data: {
    messageId: string;
    channelId: string;
  }) => void;
  // Streaming event handlers
  handleStreamingUpdate: (data: {
    messageId: string;
    channelId: string;
    content: string;
  }) => void;
  handleStreamingEnd: (data: {
    messageId: string;
    channelId: string;
    finalContent: string;
    components?: ComponentMessage;
  }) => void;
  // Component streaming handlers (F050)
  handleComponentStart: (data: {
    messageId: string;
    channelId: string;
    container?: ContainerStyle;
    text?: string;
  }) => void;
  handleStreamingBlock: (data: {
    messageId: string;
    channelId: string;
    index: number;
    block: Record<string, unknown> & { type: string };
    status: "streaming" | "complete";
  }) => void;
  // Agent status handler
  handleAgentStatusUpdate: (data: {
    channelId: string;
    userId: string;
    username: string;
    text: string;
    color: string;
  }) => void;

  // Helpers
  getChannelMessages: (channelId: string) => Message[];
  clearChannelMessages: (channelId: string) => void;
}

// Helper to get current user from auth store
function getCurrentUser() {
  return useAuthStore.getState().user;
}

// Generate a unique nonce for optimistic updates
function generateNonce(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export const useMessagesStore = create<MessagesState>((set, get) => ({
  messages: new Map(),
  hasMore: new Map(),
  loading: new Map(),
  typingUsers: new Map(),
  editingMessageId: null,
  uploadingFiles: [],
  // Pin state (F016)
  pinnedMessages: new Map(),
  pinnedMessagesLoading: new Map(),
  showPinnedPanel: new Map(),
  // F035: Unread state
  firstUnreadMessageId: new Map(),
  // Agent status
  agentStatuses: new Map(),

  fetchMessages: async (channelId: string, before?: string) => {
    // Set loading state
    set((state) => {
      const loading = new Map(state.loading);
      loading.set(channelId, true);
      return { loading };
    });

    try {
      const data = await apiCall<{
        messages: Message[];
        hasMore: boolean;
        firstUnreadMessageId?: string | null;
      }>(
        api.api.v1.channels[":channelId"].messages.$get({
          param: { channelId },
          query: { limit: "50", ...(before ? { before } : {}) },
        }),
        "Failed to fetch messages",
      );

      // Transform messages to derive isPinned from pinnedAt (F016)
      const transformedMessages = data.messages.map((msg: Message) => ({
        ...msg,
        isPinned: Boolean(msg.pinnedAt),
      }));

      set((state) => {
        const messages = new Map(state.messages);
        const existing = messages.get(channelId) || [];

        if (before) {
          // Prepend older messages
          messages.set(channelId, [...transformedMessages, ...existing]);
        } else {
          // Replace with new messages
          messages.set(channelId, transformedMessages);
        }

        const hasMore = new Map(state.hasMore);
        hasMore.set(channelId, data.hasMore);

        const loading = new Map(state.loading);
        loading.set(channelId, false);

        // F035: Store first unread message ID (only on initial fetch)
        // Only set firstUnreadMessageId if:
        // - This is an initial fetch (not pagination)
        // - API returned a value
        // - We haven't already cleared it (null = explicitly cleared, undefined = not yet set)
        const firstUnreadMessageId = new Map(state.firstUnreadMessageId);
        if (
          !before &&
          data.firstUnreadMessageId !== undefined &&
          !state.firstUnreadMessageId.has(channelId)
        ) {
          firstUnreadMessageId.set(channelId, data.firstUnreadMessageId);
        }

        return { messages, hasMore, loading, firstUnreadMessageId };
      });
    } catch (error) {
      console.error("Failed to fetch messages:", error);
      set((state) => {
        const loading = new Map(state.loading);
        loading.set(channelId, false);
        return { loading };
      });
    }
  },

  sendMessage: (channelId: string, content: string, fileIds?: string[]) => {
    const nonce = generateNonce();
    const user = getCurrentUser() || ({} as User);

    // Create optimistic message
    const optimisticMessage: Message = {
      id: nonce, // Temporary ID
      channelId,
      content,
      author: {
        id: user.id || "",
        username: user.username || "You",
        displayName: user.displayName || user.username || "You",
        avatarUrl: user.avatarUrl || null,
      },
      editedAt: null,
      createdAt: new Date().toISOString(),
      nonce,
      pending: true,
    };

    // Add optimistic message to state
    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = messages.get(channelId) || [];
      messages.set(channelId, [...channelMessages, optimisticMessage]);
      return { messages };
    });

    // If there are file attachments, use REST API; otherwise use WebSocket
    if (fileIds && fileIds.length > 0) {
      // Send via REST API to include file IDs
      // Include nonce so the Redis broadcast can reconcile with the optimistic message.
      // Do NOT call handleMessageNew from the REST response — the event arrives
      // via the single Redis pub/sub → WebSocket broadcast path to avoid duplicates.
      api.api.v1.channels[":channelId"].messages
        .$post({
          param: { channelId },
          json: { content, fileIds, nonce },
        })
        .then(async (response: Response) => {
          await handleIfRateLimited(response);
          if (!response.ok) throw new Error("Failed to send message");
          // Success: event arrives via Redis pub/sub → WebSocket broadcast
        })
        .catch((error: unknown) => {
          // Rate limit errors already show a toast; mark as retryable
          if (error instanceof RateLimitError) {
            set((state) => {
              const messages = new Map(state.messages);
              const channelMessages = [...(messages.get(channelId) || [])];
              const idx = channelMessages.findIndex((m) => m.nonce === nonce);
              if (idx !== -1) {
                channelMessages[idx] = {
                  ...channelMessages[idx],
                  error: "Rate limited",
                  pending: false,
                } as Message;
                messages.set(channelId, channelMessages);
              }
              return { messages };
            });
            return;
          }
          console.error("Failed to send message:", error);
          // Mark message as failed
          set((state) => {
            const messages = new Map(state.messages);
            const channelMessages = [...(messages.get(channelId) || [])];
            const idx = channelMessages.findIndex((m) => m.nonce === nonce);
            if (idx !== -1) {
              channelMessages[idx] = {
                ...channelMessages[idx],
                error: "Failed to send",
                pending: false,
              } as Message;
              messages.set(channelId, channelMessages);
            }
            return { messages };
          });
        });
    } else {
      // Send via WebSocket
      const { send } = useWebSocketStore.getState();
      send({
        type: "message:send",
        channelId,
        content,
        nonce,
      });
    }
  },

  // Upload a single file and return the attachment
  uploadFile: async (
    channelId: string,
    file: File,
  ): Promise<Attachment | null> => {
    const tempId = generateNonce();

    // Add to progress tracking
    set((state) => ({
      uploadingFiles: [
        ...state.uploadingFiles,
        { fileId: tempId, filename: file.name, progress: 0 },
      ],
    }));

    try {
      const formData = new FormData();
      formData.append("file", file);

      const data = await formDataFetch<{ file: Attachment }>(
        `/api/v1/channels/${channelId}/files`,
        "POST",
        formData,
        "Upload failed",
      );

      // Update progress to complete
      set((state) => ({
        uploadingFiles: state.uploadingFiles.map((u) =>
          u.fileId === tempId ? { ...u, progress: 100 } : u,
        ),
      }));

      // F018: Play upload complete sound
      playUploadCompleteSound();

      return data.file;
    } catch (error) {
      console.error("File upload failed:", error);

      // F018: Play error sound
      playErrorSound();

      // Mark as failed
      set((state) => ({
        uploadingFiles: state.uploadingFiles.map((u) =>
          u.fileId === tempId
            ? {
                ...u,
                error: error instanceof Error ? error.message : "Upload failed",
              }
            : u,
        ),
      }));

      return null;
    }
  },

  // Upload files and send message together
  sendMessageWithFiles: async (
    channelId: string,
    content: string,
    files: File[],
  ) => {
    // Upload all files first
    const uploadPromises = files.map((file) =>
      get().uploadFile(channelId, file),
    );
    const attachments = await Promise.all(uploadPromises);

    // Filter out failed uploads
    const successfulAttachments = attachments.filter(
      (a): a is Attachment => a !== null,
    );
    const fileIds = successfulAttachments.map((a) => a.id);

    // Send message with file IDs
    get().sendMessage(
      channelId,
      content,
      fileIds.length > 0 ? fileIds : undefined,
    );

    // Clear upload progress after a delay
    setTimeout(() => get().clearUploadProgress(), 2000);
  },

  clearUploadProgress: () => {
    set({ uploadingFiles: [] });
  },

  editMessage: (messageId: string, content: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "message:edit",
      messageId,
      content,
    });

    // Clear editing state
    set({ editingMessageId: null });
  },

  deleteMessage: (messageId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "message:delete",
      messageId,
    });
  },

  startTyping: (channelId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "typing:start",
      channelId,
    });
  },

  stopTyping: (channelId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "typing:stop",
      channelId,
    });
  },

  setEditingMessage: (messageId: string | null) => {
    set({ editingMessageId: messageId });
  },

  handleMessageNew: (data: {
    message: Message;
    nonce?: string;
    streaming?: boolean;
  }) => {
    const { message: rawMessage, nonce, streaming } = data;
    // F016: Derive isPinned from pinnedAt
    const message = {
      ...rawMessage,
      isPinned: Boolean(rawMessage.pinnedAt),
      ...(streaming ? { streaming: true, streamingUpdatedAt: Date.now() } : {}),
    };

    // F018: Play message sent sound if this is our message (indicated by nonce)
    if (nonce) {
      playMessageSentSound();
    }

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(message.channelId) || [])];

      // When a streaming message arrives, clear the author from typing users
      // so "X is typing..." doesn't show alongside the streaming indicator
      let typingUsers = state.typingUsers;
      if (streaming && message.author?.id) {
        const channelTyping = typingUsers.get(message.channelId);
        if (channelTyping?.some((u) => u.id === message.author.id)) {
          typingUsers = new Map(typingUsers);
          typingUsers.set(
            message.channelId,
            channelTyping.filter((u) => u.id !== message.author.id),
          );
        }
      }

      if (nonce) {
        // Find and replace optimistic message
        const optimisticIdx = channelMessages.findIndex(
          (m) => m.nonce === nonce,
        );
        if (optimisticIdx !== -1) {
          // Check if real message already exists (from WebSocket that arrived first)
          const realMessageIdx = channelMessages.findIndex(
            (m) => m.id === message.id,
          );
          if (realMessageIdx !== -1 && realMessageIdx !== optimisticIdx) {
            // Real message already exists, remove optimistic and keep real
            channelMessages.splice(optimisticIdx, 1);
          } else {
            // Replace optimistic with real message
            channelMessages[optimisticIdx] = { ...message, pending: false };
          }
          messages.set(message.channelId, channelMessages);
          return { messages, typingUsers };
        }
      }

      // Check if message already exists (prevent duplicates)
      const exists = channelMessages.some((m) => m.id === message.id);
      if (!exists) {
        messages.set(message.channelId, [...channelMessages, message]);
      }

      return { messages, typingUsers };
    });
  },

  handleMessageUpdated: (data: { message: Message }) => {
    const { message: rawMessage } = data;
    // F016: Derive isPinned from pinnedAt
    const message = { ...rawMessage, isPinned: Boolean(rawMessage.pinnedAt) };

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(message.channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === message.id);
      if (idx !== -1) {
        channelMessages[idx] = message;
        messages.set(message.channelId, channelMessages);
      }

      return { messages };
    });
  },

  handleMessageDeleted: (data: { messageId: string; channelId: string }) => {
    const { messageId, channelId } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const existingMessage = channelMessages[idx];
      if (idx !== -1 && existingMessage) {
        // Show as deleted instead of removing
        channelMessages[idx] = {
          ...existingMessage,
          content: "[deleted]",
        };
        messages.set(channelId, channelMessages);
      }

      return { messages };
    });
  },

  handleTypingUpdate: (data: { channelId: string; users: TypingUser[] }) => {
    const { channelId, users } = data;

    set((state) => {
      const typingUsers = new Map(state.typingUsers);
      typingUsers.set(channelId, users);
      return { typingUsers };
    });
  },

  // Reaction actions (F012)
  // One reaction per user per message - adding a new reaction replaces any existing one
  addReaction: (messageId: string, channelId: string, emoji: string) => {
    const user = getCurrentUser() || ({} as User);

    // Optimistic update - add reaction immediately (replacing any existing)
    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])];

      // First, check if user already has a reaction on this message (any emoji)
      const userExistingReactionIdx = reactions.findIndex((r) =>
        r.userIds.includes(user.id),
      );

      if (userExistingReactionIdx !== -1) {
        const userExistingReaction = reactions[userExistingReactionIdx]!;
        if (userExistingReaction.emoji === emoji) {
          // User clicking same emoji they already reacted with - no change (idempotent)
          return state;
        }

        // User has a different emoji - remove them from it
        if (userExistingReaction.count === 1) {
          // Remove the reaction entirely
          reactions.splice(userExistingReactionIdx, 1);
        } else {
          // Decrement count and remove user
          reactions[userExistingReactionIdx] = {
            emoji: userExistingReaction.emoji,
            count: userExistingReaction.count - 1,
            userIds: userExistingReaction.userIds.filter(
              (id) => id !== user.id,
            ),
            hasReacted: false,
          };
        }
      }

      // Now add user to the new emoji
      const newEmojiIdx = reactions.findIndex((r) => r.emoji === emoji);
      if (newEmojiIdx !== -1) {
        // Add user to existing reaction for this emoji
        const existingReaction = reactions[newEmojiIdx]!;
        reactions[newEmojiIdx] = {
          emoji: existingReaction.emoji,
          count: existingReaction.count + 1,
          userIds: [...existingReaction.userIds, user.id],
          hasReacted: true,
        };
      } else {
        // Create new reaction for this emoji
        reactions.push({
          emoji,
          count: 1,
          userIds: [user.id],
          hasReacted: true,
        });
      }

      channelMessages[idx] = { ...message, reactions } as Message;
      messages.set(channelId, channelMessages);

      return { messages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "reaction:add",
      messageId,
      emoji,
    });
  },

  removeReaction: (messageId: string, channelId: string, emoji: string) => {
    const user = getCurrentUser() || ({} as User);

    // Optimistic update - remove reaction immediately
    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])];

      // Find the reaction for this emoji
      const reactionIdx = reactions.findIndex((r) => r.emoji === emoji);
      const reaction = reactions[reactionIdx];
      if (reaction && reaction.hasReacted) {
        if (reaction.count === 1) {
          // Remove the reaction entirely
          reactions.splice(reactionIdx, 1);
        } else {
          // Decrement count and remove user
          reactions[reactionIdx] = {
            ...reaction,
            count: reaction.count - 1,
            userIds: reaction.userIds.filter((id) => id !== user.id),
            hasReacted: false,
          };
        }
      }

      channelMessages[idx] = { ...message, reactions } as Message;
      messages.set(channelId, channelMessages);

      return { messages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "reaction:remove",
      messageId,
      emoji,
    });
  },

  // Reaction event handlers (F012)
  handleReactionAdded: (data: {
    messageId: string;
    channelId: string;
    reaction: { emoji: string; userId: string; username: string };
  }) => {
    const { messageId, channelId, reaction } = data;
    const currentUserId = getCurrentUser()?.id;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])];

      // Find existing reaction for this emoji
      const reactionIdx = reactions.findIndex(
        (r) => r.emoji === reaction.emoji,
      );
      const existingReaction = reactions[reactionIdx];
      if (existingReaction) {
        // Update existing reaction if user not already in list
        if (!existingReaction.userIds.includes(reaction.userId)) {
          reactions[reactionIdx] = {
            ...existingReaction,
            count: existingReaction.count + 1,
            userIds: [...existingReaction.userIds, reaction.userId],
            hasReacted:
              existingReaction.hasReacted || reaction.userId === currentUserId,
          };
        }
      } else {
        // Create new reaction
        reactions.push({
          emoji: reaction.emoji,
          count: 1,
          userIds: [reaction.userId],
          hasReacted: reaction.userId === currentUserId,
        });
      }

      channelMessages[idx] = { ...message, reactions } as Message;
      messages.set(channelId, channelMessages);

      return { messages };
    });
  },

  handleReactionRemoved: (data: {
    messageId: string;
    channelId: string;
    emoji: string;
    userId: string;
  }) => {
    const { messageId, channelId, emoji, userId } = data;
    const currentUserId = getCurrentUser()?.id;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])];

      // Find the reaction for this emoji
      const reactionIdx = reactions.findIndex((r) => r.emoji === emoji);
      const reaction = reactions[reactionIdx];
      if (reaction) {
        if (reaction.count === 1) {
          // Remove the reaction entirely
          reactions.splice(reactionIdx, 1);
        } else {
          // Decrement count and remove user
          reactions[reactionIdx] = {
            ...reaction,
            count: reaction.count - 1,
            userIds: reaction.userIds.filter((id) => id !== userId),
            hasReacted: userId === currentUserId ? false : reaction.hasReacted,
          };
        }
      }

      channelMessages[idx] = { ...message, reactions } as Message;
      messages.set(channelId, channelMessages);

      return { messages };
    });
  },

  // Pin actions (F016)
  fetchPinnedMessages: async (channelId: string) => {
    // Set loading state
    set((state) => {
      const pinnedMessagesLoading = new Map(state.pinnedMessagesLoading);
      pinnedMessagesLoading.set(channelId, true);
      return { pinnedMessagesLoading };
    });

    try {
      const data = await apiCall<{
        ok: boolean;
        value: PinnedMessageWithAuthor[];
      }>(
        api.api.v1.pins.channel[":channelId"].$get({
          param: { channelId },
        }),
        "Failed to fetch pinned messages",
      );

      set((state) => {
        const pinnedMessages = new Map(state.pinnedMessages);
        pinnedMessages.set(channelId, data.value || []);

        const pinnedMessagesLoading = new Map(state.pinnedMessagesLoading);
        pinnedMessagesLoading.set(channelId, false);

        return { pinnedMessages, pinnedMessagesLoading };
      });
    } catch (error) {
      console.error("Failed to fetch pinned messages:", error);
      set((state) => {
        const pinnedMessagesLoading = new Map(state.pinnedMessagesLoading);
        pinnedMessagesLoading.set(channelId, false);
        return { pinnedMessagesLoading };
      });
    }
  },

  pinMessage: (messageId: string, channelId: string) => {
    const user = getCurrentUser() || ({} as User);
    const pinnedAt = new Date().toISOString();

    // Optimistic update - mark message as pinned immediately
    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx === -1 || !message) return state;

      const pinnedBy = {
        id: user.id,
        username: user.username,
        displayName: user.displayName || user.username,
        avatarUrl: user.avatarUrl || null,
      };

      channelMessages[idx] = {
        ...message,
        isPinned: true,
        pinnedAt,
        pinnedBy,
      } as Message;
      messages.set(channelId, channelMessages);

      // F016: Also add to pinnedMessages cache (prepend - newest first)
      const pinnedMessages = new Map(state.pinnedMessages);
      const newPinnedMessage: PinnedMessageWithAuthor = {
        id: message.id,
        channelId,
        content: message.content,
        author: message.author,
        createdAt: message.createdAt,
        editedAt: message.editedAt || null,
        isPinned: true,
        pinnedAt,
        pinnedBy,
        attachments: message.attachments,
        reactions: message.reactions,
        linkPreviews: message.linkPreviews,
      };
      const pins = [newPinnedMessage, ...(pinnedMessages.get(channelId) || [])];
      pinnedMessages.set(channelId, pins);

      return { messages, pinnedMessages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "message:pin",
      messageId,
    });
  },

  unpinMessage: (messageId: string, channelId: string) => {
    // Optimistic update - unpin message immediately
    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx !== -1 && message) {
        channelMessages[idx] = {
          ...message,
          isPinned: false,
          pinnedAt: null,
          pinnedBy: undefined,
        } as Message;
        messages.set(channelId, channelMessages);
      }

      // Remove from pinned messages cache
      const pinnedMessages = new Map(state.pinnedMessages);
      const pins = (pinnedMessages.get(channelId) || []).filter(
        (m) => m.id !== messageId,
      );
      pinnedMessages.set(channelId, pins);

      return { messages, pinnedMessages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "message:unpin",
      messageId,
    });
  },

  togglePinnedPanel: (channelId: string) => {
    set((state) => {
      const showPinnedPanel = new Map(state.showPinnedPanel);
      const isCurrentlyOpen = showPinnedPanel.get(channelId) || false;
      showPinnedPanel.set(channelId, !isCurrentlyOpen);

      return { showPinnedPanel };
    });

    // If opening for first time, fetch pinned messages
    const isNowOpen = get().showPinnedPanel.get(channelId);
    const hasPins = get().pinnedMessages.has(channelId);
    if (isNowOpen && !hasPins) {
      get().fetchPinnedMessages(channelId);
    }
  },

  fetchMessagesAround: async (channelId: string, messageId: string) => {
    set((state) => {
      const loading = new Map(state.loading);
      loading.set(channelId, true);
      return { loading };
    });

    try {
      const data = await apiCall<{
        messages: Message[];
        hasMore: boolean;
      }>(
        api.api.v1.channels[":channelId"].messages.$get({
          param: { channelId },
          query: { around: messageId, limit: "50" },
        }),
        "Failed to fetch messages",
      );

      const transformedMessages = data.messages.map((msg: Message) => ({
        ...msg,
        isPinned: Boolean(msg.pinnedAt),
      }));

      set((state) => {
        const messages = new Map(state.messages);
        messages.set(channelId, transformedMessages);

        const hasMore = new Map(state.hasMore);
        hasMore.set(channelId, data.hasMore);

        const loading = new Map(state.loading);
        loading.set(channelId, false);

        return { messages, hasMore, loading };
      });
    } catch (error) {
      console.error("Failed to fetch messages around:", error);
      set((state) => {
        const loading = new Map(state.loading);
        loading.set(channelId, false);
        return { loading };
      });
    }
  },

  jumpToMessage: (messageId: string, channelId: string) => {
    const UUID_RE =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(messageId)) {
      console.warn("jumpToMessage: invalid messageId");
      return;
    }

    const scrollAndHighlight = (element: Element) => {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("message-highlight");
      setTimeout(() => {
        element.classList.remove("message-highlight");
      }, 2000);
    };

    // Find message element by data attribute
    const messageElement = document.querySelector(
      `[data-message-id="${messageId}"]`,
    );

    if (messageElement) {
      scrollAndHighlight(messageElement);
    } else {
      // Message not in DOM - fetch surrounding messages
      get()
        .fetchMessagesAround(channelId, messageId)
        .then(() => {
          // Wait for React to re-render with the new messages
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const el = document.querySelector(
                `[data-message-id="${messageId}"]`,
              );
              if (el) {
                scrollAndHighlight(el);
              } else {
                console.warn(
                  "Message not found after fetching around:",
                  messageId,
                );
              }
            });
          });
        })
        .catch((err) => {
          console.error("Failed to jump to message:", err);
        });
    }
  },

  // GenUI component interaction
  sendComponentInteraction: (
    messageId: string,
    channelId: string,
    action: string,
    kind: string,
    values?: string[],
    fields?: Record<string, string>,
  ) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "component:interaction",
      messageId,
      channelId,
      action,
      kind,
      ...(values ? { values } : {}),
      ...(fields ? { fields } : {}),
    });
  },

  // F035: Read state actions
  markChannelAsRead: async (channelId: string) => {
    try {
      await apiCall<{ ok: boolean }>(
        api.api.v1.channels[":channelId"]["read-state"].$put({
          param: { channelId },
        }),
        "Failed to mark channel as read",
      );

      // Clear the first unread message ID since channel is now read
      set((state) => {
        const firstUnreadMessageId = new Map(state.firstUnreadMessageId);
        firstUnreadMessageId.set(channelId, null);
        return { firstUnreadMessageId };
      });
    } catch (error) {
      console.error("Failed to mark channel as read:", error);
    }
  },

  clearFirstUnreadMessage: (channelId: string) => {
    set((state) => {
      const firstUnreadMessageId = new Map(state.firstUnreadMessageId);
      firstUnreadMessageId.set(channelId, null);
      return { firstUnreadMessageId };
    });
  },

  resetFirstUnreadMessage: (channelId: string) => {
    set((state) => {
      const firstUnreadMessageId = new Map(state.firstUnreadMessageId);
      firstUnreadMessageId.delete(channelId);
      return { firstUnreadMessageId };
    });
  },

  getFirstUnreadMessageId: (channelId: string) => {
    return get().firstUnreadMessageId.get(channelId) ?? null;
  },

  // Pin event handlers (F016)
  handleMessagePinned: (data: {
    messageId: string;
    channelId: string;
    pinnedBy: {
      id: string;
      username: string;
      displayName?: string;
      avatarUrl?: string | null;
    };
    pinnedAt: string;
    message?: PinnedMessageWithAuthor;
  }) => {
    const {
      messageId,
      channelId,
      pinnedBy,
      pinnedAt,
      message: pinnedMessage,
    } = data;

    set((state) => {
      // Update message in main messages array
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];
      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const existingMessage = channelMessages[idx];

      const fullPinnedBy = {
        id: pinnedBy.id,
        username: pinnedBy.username,
        displayName: pinnedBy.displayName || pinnedBy.username,
        avatarUrl: pinnedBy.avatarUrl || null,
      };

      if (idx !== -1 && existingMessage) {
        channelMessages[idx] = {
          ...existingMessage,
          isPinned: true,
          pinnedAt,
          pinnedBy: fullPinnedBy,
        } as Message;
        messages.set(channelId, channelMessages);
      }

      // Add to pinned messages cache (prepend - newest first) if not already there
      const pinnedMessages = new Map(state.pinnedMessages);
      const existingPins = pinnedMessages.get(channelId) || [];

      // Skip if already in cache (from optimistic update)
      if (existingPins.some((p) => p.id === messageId)) {
        return { messages };
      }

      // Construct pinned message from existing message data if not provided
      const newPinnedMessage: PinnedMessageWithAuthor =
        pinnedMessage ||
        ((existingMessage
          ? {
              id: existingMessage.id,
              channelId,
              content: existingMessage.content,
              author: existingMessage.author,
              createdAt: existingMessage.createdAt,
              editedAt: existingMessage.editedAt || null,
              isPinned: true,
              pinnedAt,
              pinnedBy: fullPinnedBy,
              attachments: existingMessage.attachments,
              reactions: existingMessage.reactions,
              linkPreviews: existingMessage.linkPreviews,
            }
          : null) as PinnedMessageWithAuthor);

      if (newPinnedMessage) {
        pinnedMessages.set(channelId, [newPinnedMessage, ...existingPins]);
      }

      return { messages, pinnedMessages };
    });
  },

  handleMessageUnpinned: (data: { messageId: string; channelId: string }) => {
    const { messageId, channelId } = data;

    set((state) => {
      // Update message in main messages array
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];
      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx !== -1 && message) {
        channelMessages[idx] = {
          ...message,
          isPinned: false,
          pinnedAt: null,
          pinnedBy: undefined,
        } as Message;
        messages.set(channelId, channelMessages);
      }

      // Remove from pinned messages cache
      const pinnedMessages = new Map(state.pinnedMessages);
      const pins = (pinnedMessages.get(channelId) || []).filter(
        (m) => m.id !== messageId,
      );
      pinnedMessages.set(channelId, pins);

      return { messages, pinnedMessages };
    });
  },

  // Streaming event handlers
  handleStreamingUpdate: (data: {
    messageId: string;
    channelId: string;
    content: string;
  }) => {
    const { messageId, channelId, content } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx !== -1 && message) {
        channelMessages[idx] = {
          ...message,
          content,
          streaming: true,
          streamingUpdatedAt: Date.now(),
        };
        messages.set(channelId, channelMessages);
      }

      // Clear typing for the streaming message's author (safety net
      // in case a typing event arrived after the initial message:new)
      let typingUsers = state.typingUsers;
      if (message?.author?.id) {
        const channelTyping = typingUsers.get(channelId);
        if (channelTyping?.some((u) => u.id === message.author.id)) {
          typingUsers = new Map(typingUsers);
          typingUsers.set(
            channelId,
            channelTyping.filter((u) => u.id !== message.author.id),
          );
        }
      }

      return { messages, typingUsers };
    });
  },

  handleStreamingEnd: (data: {
    messageId: string;
    channelId: string;
    finalContent: string;
    components?: ComponentMessage;
  }) => {
    const { messageId, channelId, finalContent, components } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx !== -1 && message) {
        channelMessages[idx] = {
          ...message,
          content: finalContent,
          streaming: undefined,
          streamingUpdatedAt: undefined,
          streamingComponents: undefined,
          ...(components ? { components } : {}),
        };
        messages.set(channelId, channelMessages);
      }

      return { messages };
    });
  },

  // Component streaming handlers (F050)
  handleComponentStart: (data: {
    messageId: string;
    channelId: string;
    container?: ContainerStyle;
    text?: string;
  }) => {
    const { messageId, channelId, container } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx !== -1 && message) {
        channelMessages[idx] = {
          ...message,
          streamingComponents: {
            phase: "skeleton",
            container,
            blocks: [],
          },
          streamingUpdatedAt: Date.now(),
        };
        messages.set(channelId, channelMessages);
      }

      return { messages };
    });
  },

  handleStreamingBlock: (data: {
    messageId: string;
    channelId: string;
    index: number;
    block: Record<string, unknown> & { type: string };
    status: "streaming" | "complete";
  }) => {
    const { messageId, channelId, index, block, status } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const message = channelMessages[idx];
      if (idx !== -1 && message && message.streamingComponents) {
        const sc = { ...message.streamingComponents };
        const blocks = [...sc.blocks];

        // Ensure array is large enough
        while (blocks.length <= index) {
          blocks.push({ type: "text", phase: "skeleton", data: null });
        }

        blocks[index] = {
          type: block.type,
          phase: status === "complete" ? "complete" : "partial",
          data: block as Partial<ComponentBlock>,
        };

        sc.blocks = blocks;
        sc.phase = "filling";

        channelMessages[idx] = {
          ...message,
          streamingComponents: sc,
          streamingUpdatedAt: Date.now(),
        };
        messages.set(channelId, channelMessages);
      }

      return { messages };
    });
  },

  // Agent status handler with minimum display time
  handleAgentStatusUpdate: (data: {
    channelId: string;
    userId: string;
    username: string;
    text: string;
    color: string;
  }) => {
    const { channelId, userId, username, text, color } = data;
    const timerKey = `${channelId}:${userId}`;

    // Cancel any pending delayed update for this user
    const pendingTimer = agentStatusPendingTimers.get(timerKey);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      agentStatusPendingTimers.delete(timerKey);
    }

    const applyUpdate = () => {
      set((state) => {
        const agentStatuses = new Map(state.agentStatuses);
        const channelStatuses = new Map(
          agentStatuses.get(channelId) || new Map(),
        );

        if (text === "") {
          // Clear status
          channelStatuses.delete(userId);
        } else {
          // Set status
          channelStatuses.set(userId, {
            userId,
            username,
            text,
            color,
            receivedAt: Date.now(),
            displayUntil: Date.now() + AGENT_STATUS_MIN_DISPLAY_MS,
          });
        }

        if (channelStatuses.size === 0) {
          agentStatuses.delete(channelId);
        } else {
          agentStatuses.set(channelId, channelStatuses);
        }

        return { agentStatuses };
      });
    };

    // Check if the current status needs minimum display time
    const currentState = get();
    const currentStatus = currentState.agentStatuses
      .get(channelId)
      ?.get(userId);

    if (currentStatus && currentStatus.displayUntil > Date.now()) {
      // Current status hasn't been displayed long enough — delay the update
      const delay = currentStatus.displayUntil - Date.now();
      const timer = setTimeout(applyUpdate, delay);
      agentStatusPendingTimers.set(timerKey, timer);
    } else {
      // No minimum display constraint — apply immediately
      applyUpdate();
    }
  },

  getChannelMessages: (channelId: string) => {
    return get().messages.get(channelId) || [];
  },

  clearChannelMessages: (channelId: string) => {
    set((state) => {
      const messages = new Map(state.messages);
      messages.delete(channelId);
      return { messages };
    });
  },
}));

// Streaming staleness cleanup interval (15s check, 30s threshold)
const STREAMING_STALE_CHECK_MS = 15_000;
const STREAMING_STALE_THRESHOLD_MS = 30_000;
const AGENT_STATUS_STALE_THRESHOLD_MS = 120_000; // 2 minutes

// Setup WebSocket event handlers
export function setupMessageHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const {
    handleMessageNew,
    handleMessageUpdated,
    handleMessageDeleted,
    handleTypingUpdate,
    handleReactionAdded,
    handleReactionRemoved,
    handleMessagePinned,
    handleMessageUnpinned,
    handleStreamingUpdate,
    handleStreamingEnd,
    handleComponentStart,
    handleStreamingBlock,
    handleAgentStatusUpdate,
  } = useMessagesStore.getState();

  // Wrap handlers to handle unknown type from WebSocket store
  const onMessageNew = (data: unknown) =>
    handleMessageNew(
      data as { message: Message; nonce?: string; streaming?: boolean },
    );
  const onMessageUpdated = (data: unknown) =>
    handleMessageUpdated(data as { message: Message });
  const onMessageDeleted = (data: unknown) =>
    handleMessageDeleted(data as { messageId: string; channelId: string });
  const onTypingUpdate = (data: unknown) =>
    handleTypingUpdate(data as { channelId: string; users: TypingUser[] });
  // Reaction handlers (F012)
  const onReactionAdded = (data: unknown) =>
    handleReactionAdded(
      data as {
        messageId: string;
        channelId: string;
        reaction: { emoji: string; userId: string; username: string };
      },
    );
  const onReactionRemoved = (data: unknown) =>
    handleReactionRemoved(
      data as {
        messageId: string;
        channelId: string;
        emoji: string;
        userId: string;
      },
    );
  // Pin handlers (F016)
  const onMessagePinned = (data: unknown) =>
    handleMessagePinned(
      data as {
        messageId: string;
        channelId: string;
        pinnedBy: {
          id: string;
          username: string;
          displayName: string;
          avatarUrl: string | null;
        };
        pinnedAt: string;
        message: PinnedMessageWithAuthor;
      },
    );
  const onMessageUnpinned = (data: unknown) =>
    handleMessageUnpinned(data as { messageId: string; channelId: string });
  // Streaming handlers
  const onStreamingUpdate = (data: unknown) =>
    handleStreamingUpdate(
      data as { messageId: string; channelId: string; content: string },
    );
  const onStreamingEnd = (data: unknown) =>
    handleStreamingEnd(
      data as {
        messageId: string;
        channelId: string;
        finalContent: string;
        components?: ComponentMessage;
      },
    );
  // Component streaming handlers (F050)
  const onComponentStart = (data: unknown) =>
    handleComponentStart(
      data as {
        messageId: string;
        channelId: string;
        container?: ContainerStyle;
        text?: string;
      },
    );
  const onStreamingBlock = (data: unknown) =>
    handleStreamingBlock(
      data as {
        messageId: string;
        channelId: string;
        index: number;
        block: Record<string, unknown> & { type: string };
        status: "streaming" | "complete";
      },
    );
  // Agent status handler
  const onAgentStatusUpdate = (data: unknown) =>
    handleAgentStatusUpdate(
      data as {
        channelId: string;
        userId: string;
        username: string;
        text: string;
        color: string;
      },
    );

  addHandler("message:new", onMessageNew);
  addHandler("message:updated", onMessageUpdated);
  addHandler("message:deleted", onMessageDeleted);
  addHandler("typing:update", onTypingUpdate);
  addHandler("reaction:added", onReactionAdded);
  addHandler("reaction:removed", onReactionRemoved);
  addHandler("message:pinned", onMessagePinned);
  addHandler("message:unpinned", onMessageUnpinned);
  addHandler("message:streaming:update", onStreamingUpdate);
  addHandler("message:streaming:end", onStreamingEnd);
  addHandler("message:streaming:component:start", onComponentStart);
  addHandler("message:streaming:block", onStreamingBlock);
  addHandler("agent:status:update", onAgentStatusUpdate);
  // Component interaction handler (GenUI) - updates message components from server
  const onComponentInteraction = (data: unknown) => {
    // Server echoes back interaction events; no local state update needed for now
    // Future: could show visual feedback (e.g., disable clicked button)
    void data;
  };
  addHandler("component:interaction", onComponentInteraction);

  // Staleness cleanup: remove streaming flag from messages not updated in 30s
  const stalenessInterval = setInterval(() => {
    const state = useMessagesStore.getState();
    const now = Date.now();
    let changed = false;

    const messages = new Map(state.messages);
    for (const [channelId, channelMessages] of messages) {
      const updated = channelMessages.map((m) => {
        if (
          m.streaming &&
          m.streamingUpdatedAt &&
          now - m.streamingUpdatedAt > STREAMING_STALE_THRESHOLD_MS
        ) {
          changed = true;
          return {
            ...m,
            streaming: undefined,
            streamingUpdatedAt: undefined,
            streamingComponents: undefined,
          };
        }
        return m;
      });
      if (changed) {
        messages.set(channelId, updated);
      }
    }

    if (changed) {
      useMessagesStore.setState({ messages });
    }

    // Agent status staleness cleanup (120s threshold)
    const agentState = useMessagesStore.getState();
    let agentChanged = false;
    const agentStatuses = new Map(agentState.agentStatuses);
    for (const [channelId, channelStatuses] of agentStatuses) {
      const updated = new Map(channelStatuses);
      for (const [userId, entry] of updated) {
        if (now - entry.receivedAt > AGENT_STATUS_STALE_THRESHOLD_MS) {
          updated.delete(userId);
          agentChanged = true;
        }
      }
      if (updated.size === 0) {
        agentStatuses.delete(channelId);
      } else {
        agentStatuses.set(channelId, updated);
      }
    }
    if (agentChanged) {
      useMessagesStore.setState({ agentStatuses });
    }
  }, STREAMING_STALE_CHECK_MS);

  // Return cleanup function
  return () => {
    removeHandler("message:new", onMessageNew);
    removeHandler("message:updated", onMessageUpdated);
    removeHandler("message:deleted", onMessageDeleted);
    removeHandler("typing:update", onTypingUpdate);
    removeHandler("reaction:added", onReactionAdded);
    removeHandler("reaction:removed", onReactionRemoved);
    removeHandler("message:pinned", onMessagePinned);
    removeHandler("message:unpinned", onMessageUnpinned);
    removeHandler("message:streaming:update", onStreamingUpdate);
    removeHandler("message:streaming:end", onStreamingEnd);
    removeHandler("message:streaming:component:start", onComponentStart);
    removeHandler("message:streaming:block", onStreamingBlock);
    removeHandler("agent:status:update", onAgentStatusUpdate);
    removeHandler("component:interaction", onComponentInteraction);
    clearInterval(stalenessInterval);
  };
}
