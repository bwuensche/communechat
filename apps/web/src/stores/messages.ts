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

// Attachment type (F009)
export interface Attachment {
  id: string;
  filename: string;
  size: number;
  url: string;
  contentType: string;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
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

// Upload progress tracking (F009)
export interface UploadProgress {
  fileId: string;
  filename: string;
  progress: number; // 0-100
  error?: string;
}

interface MessagesState {
  // State
  messages: Map<string, Message[]>; // channelId -> messages
  hasMore: Map<string, boolean>; // channelId -> hasMore
  loading: Map<string, boolean>; // channelId -> loading
  typingUsers: Map<string, TypingUser[]>; // channelId -> users
  editingMessageId: string | null;
  uploadingFiles: UploadProgress[]; // F009: Track file uploads

  // Actions
  fetchMessages: (channelId: string, before?: string) => Promise<void>;
  sendMessage: (channelId: string, content: string, fileIds?: string[]) => void;
  sendMessageWithFiles: (channelId: string, content: string, files: File[]) => Promise<void>;
  uploadFile: (channelId: string, file: File) => Promise<Attachment | null>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  startTyping: (channelId: string) => void;
  stopTyping: (channelId: string) => void;
  setEditingMessage: (messageId: string | null) => void;
  clearUploadProgress: () => void;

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
  uploadingFiles: [],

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

  sendMessage: (channelId: string, content: string, fileIds?: string[]) => {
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

    // If there are file attachments, use REST API; otherwise use WebSocket
    if (fileIds && fileIds.length > 0) {
      // Send via REST API to include file IDs
      fetch(`${API_BASE}/channels/${channelId}/messages`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ content, fileIds }),
      })
        .then((response) => {
          if (!response.ok) throw new Error('Failed to send message');
          return response.json();
        })
        .then((data) => {
          // Replace optimistic message with real message
          get().handleMessageNew({ message: data.message, nonce });
        })
        .catch((error) => {
          console.error('Failed to send message:', error);
          // Mark message as failed
          set((state) => {
            const messages = new Map(state.messages);
            const channelMessages = [...(messages.get(channelId) || [])];
            const idx = channelMessages.findIndex((m) => m.nonce === nonce);
            if (idx !== -1) {
              channelMessages[idx] = { ...channelMessages[idx], error: 'Failed to send', pending: false } as Message;
              messages.set(channelId, channelMessages);
            }
            return { messages };
          });
        });
    } else {
      // Send via WebSocket
      const { send } = useWebSocketStore.getState();
      send({
        type: 'message:send',
        channelId,
        content,
        nonce,
      });
    }
  },

  // Upload a single file and return the attachment
  uploadFile: async (channelId: string, file: File): Promise<Attachment | null> => {
    const tempId = generateNonce();

    // Add to progress tracking
    set((state) => ({
      uploadingFiles: [...state.uploadingFiles, { fileId: tempId, filename: file.name, progress: 0 }],
    }));

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`${API_BASE}/channels/${channelId}/files`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${localStorage.getItem('accessToken')}`,
        },
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Upload failed');
      }

      const data = await response.json();

      // Update progress to complete
      set((state) => ({
        uploadingFiles: state.uploadingFiles.map((u) =>
          u.fileId === tempId ? { ...u, progress: 100 } : u
        ),
      }));

      return data.file as Attachment;
    } catch (error) {
      console.error('File upload failed:', error);

      // Mark as failed
      set((state) => ({
        uploadingFiles: state.uploadingFiles.map((u) =>
          u.fileId === tempId
            ? { ...u, error: error instanceof Error ? error.message : 'Upload failed' }
            : u
        ),
      }));

      return null;
    }
  },

  // Upload files and send message together
  sendMessageWithFiles: async (channelId: string, content: string, files: File[]) => {
    // Upload all files first
    const uploadPromises = files.map((file) => get().uploadFile(channelId, file));
    const attachments = await Promise.all(uploadPromises);

    // Filter out failed uploads
    const successfulAttachments = attachments.filter((a): a is Attachment => a !== null);
    const fileIds = successfulAttachments.map((a) => a.id);

    // Send message with file IDs
    get().sendMessage(channelId, content, fileIds.length > 0 ? fileIds : undefined);

    // Clear upload progress after a delay
    setTimeout(() => get().clearUploadProgress(), 2000);
  },

  clearUploadProgress: () => {
    set({ uploadingFiles: [] });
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
        const optimisticIdx = channelMessages.findIndex((m) => m.nonce === nonce);
        if (optimisticIdx !== -1) {
          // Check if real message already exists (from WebSocket that arrived first)
          const realMessageIdx = channelMessages.findIndex((m) => m.id === message.id);
          if (realMessageIdx !== -1 && realMessageIdx !== optimisticIdx) {
            // Real message already exists, remove optimistic and keep real
            channelMessages.splice(optimisticIdx, 1);
          } else {
            // Replace optimistic with real message
            channelMessages[optimisticIdx] = { ...message, pending: false };
          }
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
