// Pin store (F016)
// Manages pinned message state, fetching, and panel visibility

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import type {
  User,
  Attachment,
  ReactionSummary,
  LinkPreview,
} from "@commune/types";
import { api } from "../lib/rpc";
import { apiCall } from "../lib/api-helpers";

export type { Attachment, ReactionSummary, LinkPreview };

// Message author (re-exported here for consumers that only need pin types)
export interface MessageAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

// Pinned message with full author details (F016)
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

interface PinState {
  // State
  pinnedMessages: Map<string, PinnedMessageWithAuthor[]>; // channelId -> pinned messages
  pinnedMessagesLoading: Map<string, boolean>; // channelId -> loading

  // Actions
  fetchPinnedMessages: (channelId: string) => Promise<void>;

  // Pin/unpin actions (called from messages store, also exposed directly)
  pinMessageInCache: (
    channelId: string,
    message: PinnedMessageWithAuthor,
  ) => void;
  unpinMessageFromCache: (messageId: string, channelId: string) => void;

  // WebSocket event handlers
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
  }) => void;
  handleMessageUnpinned: (data: {
    messageId: string;
    channelId: string;
  }) => void;
}

function getCurrentUser() {
  return useAuthStore.getState().user;
}

export const usePinStore = create<PinState>((set) => ({
  pinnedMessages: new Map(),
  pinnedMessagesLoading: new Map(),

  fetchPinnedMessages: async (channelId: string) => {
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

  pinMessageInCache: (channelId: string, message: PinnedMessageWithAuthor) => {
    set((state) => {
      const pinnedMessages = new Map(state.pinnedMessages);
      const existing = pinnedMessages.get(channelId) || [];
      // Only add if not already in cache
      if (existing.some((p) => p.id === message.id)) {
        return state;
      }
      pinnedMessages.set(channelId, [message, ...existing]);
      return { pinnedMessages };
    });
  },

  unpinMessageFromCache: (messageId: string, channelId: string) => {
    set((state) => {
      const pinnedMessages = new Map(state.pinnedMessages);
      const pins = (pinnedMessages.get(channelId) || []).filter(
        (m) => m.id !== messageId,
      );
      pinnedMessages.set(channelId, pins);
      return { pinnedMessages };
    });
  },

  handleMessagePinned: (data) => {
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
      const pinnedMessages = new Map(state.pinnedMessages);
      const existingPins = pinnedMessages.get(channelId) || [];

      // Skip if already in cache (from optimistic update)
      if (existingPins.some((p) => p.id === messageId)) {
        return state;
      }

      if (pinnedMessage) {
        pinnedMessages.set(channelId, [pinnedMessage, ...existingPins]);
      } else {
        // Build a minimal entry with available data
        const entry: PinnedMessageWithAuthor = {
          id: messageId,
          channelId,
          content: "",
          author: { id: "", username: "", displayName: "", avatarUrl: null },
          createdAt: new Date().toISOString(),
          editedAt: null,
          isPinned: true,
          pinnedAt,
          pinnedBy: fullPinnedBy,
        };
        pinnedMessages.set(channelId, [entry, ...existingPins]);
      }

      return { pinnedMessages };
    });
  },

  handleMessageUnpinned: (data) => {
    const { messageId, channelId } = data;
    set((state) => {
      const pinnedMessages = new Map(state.pinnedMessages);
      const pins = (pinnedMessages.get(channelId) || []).filter(
        (m) => m.id !== messageId,
      );
      pinnedMessages.set(channelId, pins);
      return { pinnedMessages };
    });
  },
}));

// Expose pinMessage / unpinMessage as convenience wrappers that also send WS events
// These are called from components that previously used useMessagesStore
export function pinMessageAction(messageId: string, channelId: string): void {
  const user = getCurrentUser() || ({} as User);
  const pinnedAt = new Date().toISOString();
  const pinnedBy = {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl || null,
  };

  // We don't have the full message here — optimistic cache add happens in
  // handleMessagePinned when the WS event arrives.
  // Just send the WS event.
  const { send } = useWebSocketStore.getState();
  send({ type: "message:pin", messageId });

  void pinnedAt;
  void pinnedBy;
}

export function unpinMessageAction(messageId: string, channelId: string): void {
  // Optimistically remove from cache
  usePinStore.getState().unpinMessageFromCache(messageId, channelId);

  const { send } = useWebSocketStore.getState();
  send({ type: "message:unpin", messageId });
}

// WebSocket handler setup
export function setupPinHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const { handleMessagePinned, handleMessageUnpinned } = usePinStore.getState();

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

  addHandler("message:pinned", onMessagePinned);
  addHandler("message:unpinned", onMessageUnpinned);

  return () => {
    removeHandler("message:pinned", onMessagePinned);
    removeHandler("message:unpinned", onMessageUnpinned);
  };
}
