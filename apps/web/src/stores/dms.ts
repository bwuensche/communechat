// DM store with optimistic updates (F013)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import type {
  DMConversationPreview,
  DMConversationWithParticipants,
  DMMessageWithAuthor,
  ReactionSummary,
  User,
} from "@commune/types";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

const API_BASE = "/api/v1";

// Typing user for DMs
export interface DMTypingUser {
  userId: string;
  username: string;
}

// User search result
export interface UserSearchResult {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

// Extended DM message with optimistic update fields
export interface DMMessageOptimistic extends DMMessageWithAuthor {
  nonce?: string;
  pending?: boolean;
  error?: string;
}

interface DMState {
  // Conversations
  conversations: DMConversationPreview[];
  conversationsLoading: boolean;
  currentConversationId: string | null;
  currentConversation: DMConversationWithParticipants | null;

  // Messages (conversationId -> messages)
  messages: Map<string, DMMessageOptimistic[]>;
  messagesLoading: Map<string, boolean>;
  messagesHasMore: Map<string, boolean>;

  // Real-time
  typingUsers: Map<string, DMTypingUser[]>;

  // User search
  searchQuery: string;
  searchResults: UserSearchResult[];
  searchLoading: boolean;

  // UI state
  sidebarOpen: boolean;
  createModalOpen: boolean;
  editingMessageId: string | null;

  // Actions - Conversations
  fetchConversations: () => Promise<void>;
  openConversation: (conversationId: string) => Promise<void>;
  closeConversation: () => void;
  findOrCreateDM: (
    userId: string,
  ) => Promise<DMConversationWithParticipants | null>;
  createGroupDM: (
    userIds: string[],
    name?: string,
  ) => Promise<DMConversationWithParticipants | null>;

  // Actions - Messages
  fetchMessages: (conversationId: string, before?: string) => Promise<void>;
  sendMessage: (conversationId: string, content: string) => void;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  setEditingMessage: (messageId: string | null) => void;

  // Actions - Typing
  startTyping: (conversationId: string) => void;

  // Actions - Reactions
  addReaction: (
    messageId: string,
    conversationId: string,
    emoji: string,
  ) => void;
  removeReaction: (
    messageId: string,
    conversationId: string,
    emoji: string,
  ) => void;

  // Actions - User search
  searchUsers: (query: string) => Promise<void>;
  clearSearch: () => void;

  // Actions - UI
  toggleSidebar: () => void;
  openCreateModal: () => void;
  closeCreateModal: () => void;

  // WebSocket event handlers
  handleDMMessageNew: (data: {
    message: DMMessageWithAuthor;
    conversationId: string;
    nonce?: string;
  }) => void;
  handleDMMessageUpdated: (data: {
    message: DMMessageWithAuthor;
    conversationId: string;
  }) => void;
  handleDMMessageDeleted: (data: {
    messageId: string;
    conversationId: string;
  }) => void;
  handleDMTypingUpdate: (data: {
    conversationId: string;
    users: DMTypingUser[];
  }) => void;
  handleDMReactionAdded: (data: {
    messageId: string;
    conversationId: string;
    emoji: string;
    userId: string;
    username: string;
  }) => void;
  handleDMReactionRemoved: (data: {
    messageId: string;
    conversationId: string;
    emoji: string;
    userId: string;
  }) => void;
  handleDMConversationNew: (data: {
    conversation: DMConversationPreview;
  }) => void;

  // Helpers
  getConversationMessages: (conversationId: string) => DMMessageOptimistic[];
  getTotalUnreadCount: () => number;
}

// Helper to get current user from auth store
function getCurrentUser() {
  return useAuthStore.getState().user;
}

// Generate a unique nonce for optimistic updates
function generateNonce(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export const useDMStore = create<DMState>((set, get) => ({
  // Initial state
  conversations: [],
  conversationsLoading: false,
  currentConversationId: null,
  currentConversation: null,
  messages: new Map(),
  messagesLoading: new Map(),
  messagesHasMore: new Map(),
  typingUsers: new Map(),
  searchQuery: "",
  searchResults: [],
  searchLoading: false,
  sidebarOpen: false,
  createModalOpen: false,
  editingMessageId: null,

  // Fetch all DM conversations
  fetchConversations: async () => {
    set({ conversationsLoading: true });

    try {
      const response = await fetch(`${API_BASE}/dm/conversations`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to fetch DM conversations");
      }

      const data = await response.json();
      set({ conversations: data.conversations, conversationsLoading: false });
    } catch (error) {
      console.error("Failed to fetch DM conversations:", error);
      set({ conversationsLoading: false });
    }
  },

  // Open a conversation and fetch its details
  openConversation: async (conversationId: string) => {
    set({ currentConversationId: conversationId });

    try {
      const response = await fetch(
        `${API_BASE}/dm/conversations/${conversationId}`,
        {
          headers: { "Content-Type": "application/json" },
          credentials: "include",
        },
      );

      if (!response.ok) {
        throw new Error("Failed to fetch conversation");
      }

      const data = await response.json();
      set({ currentConversation: data.conversation });

      // Fetch messages if not already loaded
      const { messages } = get();
      if (!messages.has(conversationId)) {
        await get().fetchMessages(conversationId);
      }
    } catch (error) {
      console.error("Failed to open conversation:", error);
    }
  },

  closeConversation: () => {
    set({ currentConversationId: null, currentConversation: null });
  },

  // Find or create 1:1 DM
  findOrCreateDM: async (userId: string) => {
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/dm/conversations/find-or-create`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ targetUserId: userId }),
        },
      );

      if (!response.ok) {
        throw new Error("Failed to find or create DM");
      }

      const data = await response.json();
      const conversation = data.conversation as DMConversationWithParticipants;

      // Refresh conversations list
      await get().fetchConversations();

      return conversation;
    } catch (error) {
      console.error("Failed to find or create DM:", error);
      return null;
    }
  },

  // Create group DM
  createGroupDM: async (userIds: string[], name?: string) => {
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/dm/conversations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ participantIds: userIds, name }),
      });

      if (!response.ok) {
        throw new Error("Failed to create group DM");
      }

      const data = await response.json();
      const conversation = data.conversation as DMConversationWithParticipants;

      // Refresh conversations list
      await get().fetchConversations();

      return conversation;
    } catch (error) {
      console.error("Failed to create group DM:", error);
      return null;
    }
  },

  // Fetch messages for a conversation
  fetchMessages: async (conversationId: string, before?: string) => {
    set((state) => {
      const loading = new Map(state.messagesLoading);
      loading.set(conversationId, true);
      return { messagesLoading: loading };
    });

    try {
      const params = new URLSearchParams({ limit: "50" });
      if (before) params.set("before", before);

      const response = await fetch(
        `${API_BASE}/dm/conversations/${conversationId}/messages?${params}`,
        { credentials: "include" },
      );

      if (!response.ok) {
        throw new Error("Failed to fetch DM messages");
      }

      const data = await response.json();

      set((state) => {
        const messages = new Map(state.messages);
        const existing = messages.get(conversationId) || [];

        if (before) {
          // Prepend older messages
          messages.set(conversationId, [...data.messages, ...existing]);
        } else {
          // Replace with new messages
          messages.set(conversationId, data.messages);
        }

        const hasMore = new Map(state.messagesHasMore);
        hasMore.set(conversationId, data.hasMore);

        const loading = new Map(state.messagesLoading);
        loading.set(conversationId, false);

        return { messages, messagesHasMore: hasMore, messagesLoading: loading };
      });
    } catch (error) {
      console.error("Failed to fetch DM messages:", error);
      set((state) => {
        const loading = new Map(state.messagesLoading);
        loading.set(conversationId, false);
        return { messagesLoading: loading };
      });
    }
  },

  // Send a DM message
  sendMessage: (conversationId: string, content: string) => {
    const nonce = generateNonce();
    const user = getCurrentUser() || ({} as User);

    // Create optimistic message
    const optimisticMessage: DMMessageOptimistic = {
      id: nonce,
      conversationId,
      authorId: user.id || "",
      content,
      editedAt: null,
      deletedAt: null,
      createdAt: new Date(),
      author: {
        id: user.id || "",
        username: user.username || "You",
        displayName: user.displayName || user.username || "You",
        avatarUrl: user.avatarUrl || null,
      },
      nonce,
      pending: true,
    };

    // Add optimistic message to state
    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = messages.get(conversationId) || [];
      messages.set(conversationId, [
        ...conversationMessages,
        optimisticMessage,
      ]);
      return { messages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "dm:send",
      conversationId,
      content,
      nonce,
    });
  },

  // Edit a DM message
  editMessage: (messageId: string, content: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "dm:edit",
      messageId,
      content,
    });

    set({ editingMessageId: null });
  },

  // Delete a DM message
  deleteMessage: (messageId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "dm:delete",
      messageId,
    });
  },

  setEditingMessage: (messageId: string | null) => {
    set({ editingMessageId: messageId });
  },

  // Start typing in a DM
  startTyping: (conversationId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: "dm:typing",
      conversationId,
    });
  },

  // Add reaction to a DM message
  // One reaction per user per message - adding a new reaction replaces any existing one
  addReaction: (messageId: string, conversationId: string, emoji: string) => {
    const user = getCurrentUser() || ({} as User);

    // Optimistic update - add reaction immediately (replacing any existing)
    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      const idx = conversationMessages.findIndex((m) => m.id === messageId);
      const message = conversationMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])] as ReactionSummary[];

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

      conversationMessages[idx] = {
        ...message,
        reactions,
      } as DMMessageOptimistic;
      messages.set(conversationId, conversationMessages);

      return { messages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "dm:reaction:add",
      messageId,
      emoji,
    });
  },

  // Remove reaction from a DM message
  removeReaction: (
    messageId: string,
    conversationId: string,
    emoji: string,
  ) => {
    const user = getCurrentUser() || ({} as User);

    // Optimistic update
    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      const idx = conversationMessages.findIndex((m) => m.id === messageId);
      const message = conversationMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])] as ReactionSummary[];

      const reactionIdx = reactions.findIndex((r) => r.emoji === emoji);
      const reaction = reactions[reactionIdx];
      if (reaction && reaction.hasReacted) {
        if (reaction.count === 1) {
          reactions.splice(reactionIdx, 1);
        } else {
          reactions[reactionIdx] = {
            ...reaction,
            count: reaction.count - 1,
            userIds: reaction.userIds.filter((id) => id !== user.id),
            hasReacted: false,
          };
        }
      }

      conversationMessages[idx] = {
        ...message,
        reactions,
      } as DMMessageOptimistic;
      messages.set(conversationId, conversationMessages);

      return { messages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "dm:reaction:remove",
      messageId,
      emoji,
    });
  },

  // Search users
  searchUsers: async (query: string) => {
    if (query.length < 3) {
      set({ searchResults: [], searchQuery: query });
      return;
    }

    set({ searchLoading: true, searchQuery: query });

    try {
      const response = await fetch(
        `${API_BASE}/users/search?q=${encodeURIComponent(query)}`,
        { credentials: "include" },
      );

      if (!response.ok) {
        throw new Error("Failed to search users");
      }

      const data = await response.json();
      set({ searchResults: data.users, searchLoading: false });
    } catch (error) {
      console.error("Failed to search users:", error);
      set({ searchResults: [], searchLoading: false });
    }
  },

  clearSearch: () => {
    set({ searchQuery: "", searchResults: [] });
  },

  // UI actions
  toggleSidebar: () => {
    set((state) => ({ sidebarOpen: !state.sidebarOpen }));
  },

  openCreateModal: () => {
    set({ createModalOpen: true });
  },

  closeCreateModal: () => {
    set({ createModalOpen: false, searchQuery: "", searchResults: [] });
  },

  // WebSocket event handlers
  handleDMMessageNew: (data) => {
    const { message, conversationId, nonce } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      if (nonce) {
        // Find and replace optimistic message
        const optimisticIdx = conversationMessages.findIndex(
          (m) => m.nonce === nonce,
        );
        if (optimisticIdx !== -1) {
          const realMessageIdx = conversationMessages.findIndex(
            (m) => m.id === message.id,
          );
          if (realMessageIdx !== -1 && realMessageIdx !== optimisticIdx) {
            conversationMessages.splice(optimisticIdx, 1);
          } else {
            conversationMessages[optimisticIdx] = {
              ...message,
              pending: false,
            };
          }
          messages.set(conversationId, conversationMessages);
          return { messages };
        }
      }

      // Check if message already exists
      const exists = conversationMessages.some((m) => m.id === message.id);
      if (!exists) {
        messages.set(conversationId, [...conversationMessages, message]);
      }

      // Update conversation preview
      const conversations = state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              lastMessageAt: message.createdAt,
              lastMessagePreview: message.content.substring(0, 100),
            }
          : c,
      );

      return { messages, conversations };
    });
  },

  handleDMMessageUpdated: (data) => {
    const { message, conversationId } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      const idx = conversationMessages.findIndex((m) => m.id === message.id);
      if (idx !== -1) {
        conversationMessages[idx] = message;
        messages.set(conversationId, conversationMessages);
      }

      return { messages };
    });
  },

  handleDMMessageDeleted: (data) => {
    const { messageId, conversationId } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      const idx = conversationMessages.findIndex((m) => m.id === messageId);
      const existingMessage = conversationMessages[idx];
      if (idx !== -1 && existingMessage) {
        conversationMessages[idx] = {
          ...existingMessage,
          content: "[deleted]",
          deletedAt: new Date(),
        };
        messages.set(conversationId, conversationMessages);
      }

      return { messages };
    });
  },

  handleDMTypingUpdate: (data) => {
    const { conversationId, users } = data;

    set((state) => {
      const typingUsers = new Map(state.typingUsers);
      typingUsers.set(conversationId, users);
      return { typingUsers };
    });
  },

  handleDMReactionAdded: (data) => {
    const { messageId, conversationId, emoji, userId } = data;
    const currentUserId = getCurrentUser()?.id || "";

    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      const idx = conversationMessages.findIndex((m) => m.id === messageId);
      const message = conversationMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])] as ReactionSummary[];

      const reactionIdx = reactions.findIndex((r) => r.emoji === emoji);
      const existingReaction = reactions[reactionIdx];
      if (existingReaction) {
        if (!existingReaction.userIds.includes(userId)) {
          reactions[reactionIdx] = {
            ...existingReaction,
            count: existingReaction.count + 1,
            userIds: [...existingReaction.userIds, userId],
            hasReacted: existingReaction.hasReacted || userId === currentUserId,
          };
        }
      } else {
        reactions.push({
          emoji,
          count: 1,
          userIds: [userId],
          hasReacted: userId === currentUserId,
        });
      }

      conversationMessages[idx] = {
        ...message,
        reactions,
      } as DMMessageOptimistic;
      messages.set(conversationId, conversationMessages);

      return { messages };
    });
  },

  handleDMReactionRemoved: (data) => {
    const { messageId, conversationId, emoji, userId } = data;
    const currentUserId = getCurrentUser()?.id || "";

    set((state) => {
      const messages = new Map(state.messages);
      const conversationMessages = [...(messages.get(conversationId) || [])];

      const idx = conversationMessages.findIndex((m) => m.id === messageId);
      const message = conversationMessages[idx];
      if (idx === -1 || !message) return state;

      const reactions = [...(message.reactions || [])] as ReactionSummary[];

      const reactionIdx = reactions.findIndex((r) => r.emoji === emoji);
      const reaction = reactions[reactionIdx];
      if (reaction) {
        if (reaction.count === 1) {
          reactions.splice(reactionIdx, 1);
        } else {
          reactions[reactionIdx] = {
            ...reaction,
            count: reaction.count - 1,
            userIds: reaction.userIds.filter((id) => id !== userId),
            hasReacted: userId === currentUserId ? false : reaction.hasReacted,
          };
        }
      }

      conversationMessages[idx] = {
        ...message,
        reactions,
      } as DMMessageOptimistic;
      messages.set(conversationId, conversationMessages);

      return { messages };
    });
  },

  handleDMConversationNew: (data) => {
    const { conversation } = data;

    set((state) => {
      // Check if already exists
      const exists = state.conversations.some((c) => c.id === conversation.id);
      if (exists) return state;

      return {
        conversations: [conversation, ...state.conversations],
      };
    });
  },

  // Helpers
  getConversationMessages: (conversationId: string) => {
    return get().messages.get(conversationId) || [];
  },

  getTotalUnreadCount: () => {
    return get().conversations.reduce(
      (total, c) => total + (c.unreadCount || 0),
      0,
    );
  },
}));

// Setup WebSocket event handlers for DMs
export function setupDMHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const {
    handleDMMessageNew,
    handleDMMessageUpdated,
    handleDMMessageDeleted,
    handleDMTypingUpdate,
    handleDMReactionAdded,
    handleDMReactionRemoved,
    handleDMConversationNew,
  } = useDMStore.getState();

  // Wrap handlers for type safety
  const onDMMessageNew = (data: unknown) =>
    handleDMMessageNew(
      data as {
        message: DMMessageWithAuthor;
        conversationId: string;
        nonce?: string;
      },
    );
  const onDMMessageUpdated = (data: unknown) =>
    handleDMMessageUpdated(
      data as { message: DMMessageWithAuthor; conversationId: string },
    );
  const onDMMessageDeleted = (data: unknown) =>
    handleDMMessageDeleted(
      data as { messageId: string; conversationId: string },
    );
  const onDMTypingUpdate = (data: unknown) =>
    handleDMTypingUpdate(
      data as { conversationId: string; users: DMTypingUser[] },
    );
  const onDMReactionAdded = (data: unknown) =>
    handleDMReactionAdded(
      data as {
        messageId: string;
        conversationId: string;
        emoji: string;
        userId: string;
        username: string;
      },
    );
  const onDMReactionRemoved = (data: unknown) =>
    handleDMReactionRemoved(
      data as {
        messageId: string;
        conversationId: string;
        emoji: string;
        userId: string;
      },
    );
  const onDMConversationNew = (data: unknown) =>
    handleDMConversationNew(data as { conversation: DMConversationPreview });

  addHandler("dm:message:new", onDMMessageNew);
  addHandler("dm:message:updated", onDMMessageUpdated);
  addHandler("dm:message:deleted", onDMMessageDeleted);
  addHandler("dm:typing:update", onDMTypingUpdate);
  addHandler("dm:reaction:added", onDMReactionAdded);
  addHandler("dm:reaction:removed", onDMReactionRemoved);
  addHandler("dm:conversation:new", onDMConversationNew);

  // Return cleanup function
  return () => {
    removeHandler("dm:message:new", onDMMessageNew);
    removeHandler("dm:message:updated", onDMMessageUpdated);
    removeHandler("dm:message:deleted", onDMMessageDeleted);
    removeHandler("dm:typing:update", onDMTypingUpdate);
    removeHandler("dm:reaction:added", onDMReactionAdded);
    removeHandler("dm:reaction:removed", onDMReactionRemoved);
    removeHandler("dm:conversation:new", onDMConversationNew);
  };
}
