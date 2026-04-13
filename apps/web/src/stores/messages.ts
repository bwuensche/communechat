// Messages store with optimistic updates (F004c)

import { create } from "zustand";
import { useWebSocketStore, registerReconnectBackfill } from "./websocket";
import { useAuthStore } from "./auth";
import {
  applyReactionAdd,
  applyReactionRemove,
  applyWSReactionAdded,
  applyWSReactionRemoved,
} from "./helpers/reaction-utils";
import type {
  User,
  ComponentMessage,
  ComponentBlock,
  ContainerStyle,
  Attachment,
  ReactionSummary,
  LinkPreview,
  ArtifactRef,
} from "@commune/types";

export type { ArtifactRef };
import {
  playMessageSentSound,
  playUploadCompleteSound,
  playErrorSound,
} from "../hooks/useAudioNotifications";
import { handleIfRateLimited, RateLimitError } from "../lib/api";
import { api } from "../lib/rpc";
import { apiCall, formDataFetch } from "../lib/api-helpers";
import { usePinStore, type PinnedMessageWithAuthor } from "./pins";
import { useUploadStore } from "./uploads";
import { useAgentStatusStore, cleanupStaleAgentStatuses } from "./agentStatus";

export type { Attachment, ReactionSummary, LinkPreview };

// Re-export types that consumers previously imported from messages store
export type { PinnedMessageWithAuthor } from "./pins";
export type { UploadProgress } from "./uploads";
export type { AgentStatusEntry } from "./agentStatus";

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
  // Artifact references (F058)
  artifactRefs?: ArtifactRef[];
  // Optimistic update fields
  nonce?: string;
  pending?: boolean;
  error?: string;
}

// Typing user
export interface TypingUser {
  id: string;
  username: string;
}

interface MessagesState {
  // State
  messages: Map<string, Message[]>; // channelId -> messages
  hasMore: Map<string, boolean>; // channelId -> hasMore
  loading: Map<string, boolean>; // channelId -> loading
  typingUsers: Map<string, TypingUser[]>; // channelId -> users
  editingMessageId: string | null;
  // Pin panel visibility — kept here so App.tsx can read it without touching App.tsx (F016)
  showPinnedPanel: Map<string, boolean>; // channelId -> panel visibility
  // F035: Unread state
  firstUnreadMessageId: Map<string, string | null>; // channelId -> first unread message ID

  // Actions
  fetchMessages: (channelId: string, before?: string) => Promise<void>;
  sendMessage: (
    channelId: string,
    content: string,
    fileIds?: string[],
    artifactIds?: string[],
  ) => void;
  sendMessageWithFiles: (
    channelId: string,
    content: string,
    files: File[],
    artifactIds?: string[],
  ) => Promise<void>;
  uploadFile: (channelId: string, file: File) => Promise<Attachment | null>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  startTyping: (channelId: string) => void;
  stopTyping: (channelId: string) => void;
  setEditingMessage: (messageId: string | null) => void;
  // Delegates to upload store for backward compat
  clearUploadProgress: () => void;
  // Reaction actions (F012)
  addReaction: (messageId: string, channelId: string, emoji: string) => void;
  removeReaction: (messageId: string, channelId: string, emoji: string) => void;
  // Pin actions (F016) — delegate to pin store but also update messages array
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
  // Pin event handlers (F016) — update messages array and delegate to pin store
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
  // Agent status handler — delegates to agentStatus store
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
  showPinnedPanel: new Map(),
  // F035: Unread state
  firstUnreadMessageId: new Map(),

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

  sendMessage: (
    channelId: string,
    content: string,
    fileIds?: string[],
    artifactIds?: string[],
  ) => {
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

    const hasFiles = fileIds && fileIds.length > 0;
    const hasArtifacts = artifactIds && artifactIds.length > 0;

    // If there are file attachments or artifact IDs, use REST API; otherwise use WebSocket
    if (hasFiles || hasArtifacts) {
      // Send via REST API to include file/artifact IDs
      // Include nonce so the Redis broadcast can reconcile with the optimistic message.
      // Do NOT call handleMessageNew from the REST response — the event arrives
      // via the single Redis pub/sub → WebSocket broadcast path to avoid duplicates.
      api.api.v1.channels[":channelId"].messages
        .$post({
          param: { channelId },
          json: {
            content,
            nonce,
            ...(hasFiles ? { fileIds } : {}),
            ...(hasArtifacts ? { artifactIds } : {}),
          },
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
    const uploadStore = useUploadStore.getState();

    // Add to progress tracking
    uploadStore.addUpload(tempId, file.name);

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
      useUploadStore.getState().markUploadComplete(tempId);

      // F018: Play upload complete sound
      playUploadCompleteSound();

      return data.file;
    } catch (error) {
      console.error("File upload failed:", error);

      // F018: Play error sound
      playErrorSound();

      // Mark as failed
      useUploadStore
        .getState()
        .markUploadFailed(
          tempId,
          error instanceof Error ? error.message : "Upload failed",
        );

      return null;
    }
  },

  // Upload files and send message together
  sendMessageWithFiles: async (
    channelId: string,
    content: string,
    files: File[],
    artifactIds?: string[],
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

    // Send message with file IDs (and artifact IDs if present)
    get().sendMessage(
      channelId,
      content,
      fileIds.length > 0 ? fileIds : undefined,
      artifactIds,
    );

    // Clear upload progress after a delay
    setTimeout(() => useUploadStore.getState().clearUploadProgress(), 2000);
  },

  clearUploadProgress: () => {
    useUploadStore.getState().clearUploadProgress();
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

    // F061: Update the last-seen cursor so backfill knows where to resume on
    // reconnect. The rawMessage.id is always the real server-assigned ID in
    // events coming from the WS bus (optimistic messages live only in local
    // store state and never arrive through this handler path).
    useWebSocketStore
      .getState()
      .updateLastSeen(rawMessage.channelId, rawMessage.id);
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

    // F061: Track latest seen message ID for reconnect backfill cursor.
    useWebSocketStore
      .getState()
      .updateLastSeen(rawMessage.channelId, rawMessage.id);
  },

  handleMessageDeleted: (data: { messageId: string; channelId: string }) => {
    const { messageId, channelId } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];

      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const existingMessage = channelMessages[idx];
      if (idx !== -1 && existingMessage) {
        // Show as deleted and clear any streaming state
        channelMessages[idx] = {
          ...existingMessage,
          content: "[deleted]",
          streaming: undefined,
          streamingUpdatedAt: undefined,
          streamingComponents: undefined,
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

      const updatedReactions = applyReactionAdd(
        message.reactions || [],
        emoji,
        user.id,
      );
      // applyReactionAdd returns the original array reference when it's a no-op
      if (updatedReactions === message.reactions) return state;

      channelMessages[idx] = {
        ...message,
        reactions: updatedReactions,
      } as Message;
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

      const updatedReactions = applyReactionRemove(
        message.reactions || [],
        emoji,
        user.id,
      );
      // applyReactionRemove returns the original array reference when it's a no-op
      if (updatedReactions === message.reactions) return state;

      channelMessages[idx] = {
        ...message,
        reactions: updatedReactions,
      } as Message;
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

      const updatedReactions = applyWSReactionAdded(
        message.reactions || [],
        reaction.emoji,
        reaction.userId,
        currentUserId,
      );
      if (updatedReactions === message.reactions) return state;

      channelMessages[idx] = {
        ...message,
        reactions: updatedReactions,
      } as Message;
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

      const updatedReactions = applyWSReactionRemoved(
        message.reactions || [],
        emoji,
        userId,
        currentUserId,
      );
      if (updatedReactions === message.reactions) return state;

      channelMessages[idx] = {
        ...message,
        reactions: updatedReactions,
      } as Message;
      messages.set(channelId, channelMessages);

      return { messages };
    });
  },

  // Pin actions (F016)
  // These update the messages array AND delegate to usePinStore for pin cache
  fetchPinnedMessages: async (channelId: string) => {
    return usePinStore.getState().fetchPinnedMessages(channelId);
  },

  pinMessage: (messageId: string, channelId: string) => {
    const user = getCurrentUser() || ({} as User);
    const pinnedAt = new Date().toISOString();

    // Optimistic update - mark message as pinned immediately in messages array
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

      // F016: Also add to pin store cache (prepend - newest first)
      const newPinnedMessage = {
        id: message.id,
        channelId,
        content: message.content,
        author: message.author,
        createdAt: message.createdAt,
        editedAt: message.editedAt || null,
        isPinned: true as const,
        pinnedAt,
        pinnedBy,
        attachments: message.attachments,
        reactions: message.reactions,
        linkPreviews: message.linkPreviews,
      };
      usePinStore.getState().pinMessageInCache(channelId, newPinnedMessage);

      return { messages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "message:pin",
      messageId,
    });
  },

  unpinMessage: (messageId: string, channelId: string) => {
    // Optimistic update - unpin message immediately in messages array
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

      return { messages };
    });

    // Remove from pin store cache
    usePinStore.getState().unpinMessageFromCache(messageId, channelId);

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

    // If opening for first time, fetch pinned messages via pin store
    const isNowOpen = get().showPinnedPanel.get(channelId);
    const hasPins = usePinStore.getState().pinnedMessages.has(channelId);
    if (isNowOpen && !hasPins) {
      usePinStore.getState().fetchPinnedMessages(channelId);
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
  // Update messages array AND delegate to pin store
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

    const fullPinnedBy = {
      id: pinnedBy.id,
      username: pinnedBy.username,
      displayName: pinnedBy.displayName || pinnedBy.username,
      avatarUrl: pinnedBy.avatarUrl || null,
    };

    set((state) => {
      // Update message in main messages array
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(channelId) || [])];
      const idx = channelMessages.findIndex((m) => m.id === messageId);
      const existingMessage = channelMessages[idx];

      if (idx !== -1 && existingMessage) {
        channelMessages[idx] = {
          ...existingMessage,
          isPinned: true,
          pinnedAt,
          pinnedBy: fullPinnedBy,
        } as Message;
        messages.set(channelId, channelMessages);
      }

      return { messages };
    });

    // Delegate pin cache update to pin store
    usePinStore.getState().handleMessagePinned({
      messageId,
      channelId,
      pinnedBy: fullPinnedBy,
      pinnedAt,
      message: pinnedMessage,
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

      return { messages };
    });

    // Delegate pin cache update to pin store
    usePinStore.getState().handleMessageUnpinned({ messageId, channelId });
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
      // Guard: do not update a message that has been deleted
      if (idx !== -1 && message && message.content !== "[deleted]") {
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
      // Guard: do not update a message that has been deleted
      if (idx !== -1 && message && message.content !== "[deleted]") {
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

  // Agent status handler — delegates to agentStatus store
  handleAgentStatusUpdate: (data: {
    channelId: string;
    userId: string;
    username: string;
    text: string;
    color: string;
  }) => {
    useAgentStatusStore.getState().handleAgentStatusUpdate(data);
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

    // Agent status staleness cleanup — delegate to agentStatus store
    cleanupStaleAgentStatuses(now);
  }, STREAMING_STALE_CHECK_MS);

  // F061: Reconnect backfill — fetch messages missed during the disconnect gap
  // and feed them through the same reducer as live events to keep dedup/ordering.
  const BACKFILL_LIMIT = 100;
  const BACKFILL_BAIL_THRESHOLD = 500;

  const backfillHandler = async (
    lastSeen: Map<string, string>,
  ): Promise<void> => {
    const backfillPromises = Array.from(lastSeen.entries()).map(
      async ([channelId, afterId]) => {
        try {
          const response = await api.api.v1.channels[
            ":channelId"
          ].messages.$get({
            param: { channelId },
            query: { after: afterId, limit: String(BACKFILL_LIMIT) },
          });

          if (!response.ok) {
            console.warn(
              `[F061] Backfill fetch failed for channel ${channelId}: HTTP ${response.status}`,
            );
            return;
          }

          const data = (await response.json()) as {
            messages: Message[];
            hasMore: boolean;
          };

          // Bail out if the gap is too large — live events will cover from here.
          if (data.messages.length > BACKFILL_BAIL_THRESHOLD) {
            console.warn(
              `[F061] Backfill gap > ${BACKFILL_BAIL_THRESHOLD} messages for channel ${channelId}. ` +
                "Skipping backfill; live events will resume from current position.",
            );
            return;
          }

          if (data.messages.length === 0) {
            return;
          }

          // Feed each message through the live event reducer (dedup is built-in).
          const { handleMessageNew: handleNew } = useMessagesStore.getState();
          for (const message of data.messages) {
            handleNew({ message });
          }
        } catch (err) {
          // A per-channel backfill failure must NOT break the reconnect flow.
          console.warn(`[F061] Backfill error for channel ${channelId}:`, err);
        }
      },
    );

    await Promise.allSettled(backfillPromises);
  };

  const unregisterBackfill = registerReconnectBackfill(backfillHandler);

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
    unregisterBackfill();
    clearInterval(stalenessInterval);
  };
}
