// Messages store with optimistic updates (F004c)

import { create } from 'zustand';
import { useWebSocketStore, getAuthToken } from './websocket';

const API_BASE = '/api/v1';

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

  // Actions
  fetchMessages: (channelId: string, before?: string) => Promise<void>;
  sendMessage: (channelId: string, content: string) => void;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  startTyping: (channelId: string) => void;
  stopTyping: (channelId: string) => void;
  setEditingMessage: (messageId: string | null) => void;

  // WebSocket event handlers
  handleMessageNew: (data: { message: Message; nonce?: string }) => void;
  handleMessageUpdated: (data: { message: Message }) => void;
  handleMessageDeleted: (data: { messageId: string; channelId: string }) => void;
  handleTypingUpdate: (data: { channelId: string; users: TypingUser[] }) => void;

  // Helpers
  getChannelMessages: (channelId: string) => Message[];
  clearChannelMessages: (channelId: string) => void;
}

// Get auth headers from localStorage
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('accessToken');
  return token
    ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };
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

  fetchMessages: async (channelId: string, before?: string) => {
    // Set loading state
    set((state) => {
      const loading = new Map(state.loading);
      loading.set(channelId, true);
      return { loading };
    });

    try {
      const params = new URLSearchParams({ limit: '50' });
      if (before) params.set('before', before);

      const response = await fetch(
        `${API_BASE}/channels/${channelId}/messages?${params}`,
        { headers: getAuthHeaders() }
      );

      if (!response.ok) {
        throw new Error('Failed to fetch messages');
      }

      const data = await response.json();

      set((state) => {
        const messages = new Map(state.messages);
        const existing = messages.get(channelId) || [];

        if (before) {
          // Prepend older messages
          messages.set(channelId, [...data.messages, ...existing]);
        } else {
          // Replace with new messages
          messages.set(channelId, data.messages);
        }

        const hasMore = new Map(state.hasMore);
        hasMore.set(channelId, data.hasMore);

        const loading = new Map(state.loading);
        loading.set(channelId, false);

        return { messages, hasMore, loading };
      });
    } catch (error) {
      console.error('Failed to fetch messages:', error);
      set((state) => {
        const loading = new Map(state.loading);
        loading.set(channelId, false);
        return { loading };
      });
    }
  },

  sendMessage: (channelId: string, content: string) => {
    const nonce = generateNonce();
    const user = JSON.parse(localStorage.getItem('user') || '{}');

    // Create optimistic message
    const optimisticMessage: Message = {
      id: nonce, // Temporary ID
      channelId,
      content,
      author: {
        id: user.id || '',
        username: user.username || 'You',
        displayName: user.displayName || user.username || 'You',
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

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: 'message:send',
      channelId,
      content,
      nonce,
    });
  },

  editMessage: (messageId: string, content: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: 'message:edit',
      messageId,
      content,
    });

    // Clear editing state
    set({ editingMessageId: null });
  },

  deleteMessage: (messageId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: 'message:delete',
      messageId,
    });
  },

  startTyping: (channelId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: 'typing:start',
      channelId,
    });
  },

  stopTyping: (channelId: string) => {
    const { send } = useWebSocketStore.getState();
    send({
      type: 'typing:stop',
      channelId,
    });
  },

  setEditingMessage: (messageId: string | null) => {
    set({ editingMessageId: messageId });
  },

  handleMessageNew: (data: { message: Message; nonce?: string }) => {
    const { message, nonce } = data;

    set((state) => {
      const messages = new Map(state.messages);
      const channelMessages = [...(messages.get(message.channelId) || [])];

      if (nonce) {
        // Find and replace optimistic message
        const idx = channelMessages.findIndex((m) => m.nonce === nonce);
        if (idx !== -1) {
          channelMessages[idx] = { ...message, pending: false };
          messages.set(message.channelId, channelMessages);
          return { messages };
        }
      }

      // Check if message already exists (prevent duplicates)
      const exists = channelMessages.some((m) => m.id === message.id);
      if (!exists) {
        messages.set(message.channelId, [...channelMessages, message]);
      }

      return { messages };
    });
  },

  handleMessageUpdated: (data: { message: Message }) => {
    const { message } = data;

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
          content: '[deleted]',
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

// Setup WebSocket event handlers
export function setupMessageHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const { handleMessageNew, handleMessageUpdated, handleMessageDeleted, handleTypingUpdate } =
    useMessagesStore.getState();

  // Wrap handlers to handle unknown type from WebSocket store
  const onMessageNew = (data: unknown) =>
    handleMessageNew(data as { message: Message; nonce?: string });
  const onMessageUpdated = (data: unknown) =>
    handleMessageUpdated(data as { message: Message });
  const onMessageDeleted = (data: unknown) =>
    handleMessageDeleted(data as { messageId: string; channelId: string });
  const onTypingUpdate = (data: unknown) =>
    handleTypingUpdate(data as { channelId: string; users: TypingUser[] });

  addHandler('message:new', onMessageNew);
  addHandler('message:updated', onMessageUpdated);
  addHandler('message:deleted', onMessageDeleted);
  addHandler('typing:update', onTypingUpdate);

  // Return cleanup function
  return () => {
    removeHandler('message:new', onMessageNew);
    removeHandler('message:updated', onMessageUpdated);
    removeHandler('message:deleted', onMessageDeleted);
    removeHandler('typing:update', onTypingUpdate);
  };
}
