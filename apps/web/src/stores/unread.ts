// Unread state management for channel indicators (F036)
// Tracks unread counts and mention counts per channel

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import { useChannelStore } from "./channels";
import { api } from "../lib/rpc";

// Unread info for a channel
export interface UnreadInfo {
  unreadCount: number;
  hasUnread: boolean;
  mentionCount: number;
  hasMention: boolean;
}

interface UnreadState {
  // Map of channelId -> unread info
  unreadCounts: Map<string, UnreadInfo>;
  // Loading state per server
  loading: Map<string, boolean>;
  // Current server ID (for filtering updates)
  currentServerId: string | null;

  // Actions
  fetchUnreadCounts: (serverId: string) => Promise<void>;
  updateChannelUnread: (channelId: string, info: UnreadInfo) => void;
  clearChannelUnread: (channelId: string) => void;
  incrementUnread: (
    channelId: string,
    hasMention: boolean,
    authorId?: string,
  ) => void;
  setCurrentServer: (serverId: string | null) => void;

  // Getters
  getUnreadInfo: (channelId: string) => UnreadInfo | undefined;
  hasAnyUnread: () => boolean;
  getTotalMentionCount: () => number;

  // Reset
  reset: () => void;
}

// Default empty unread info
const emptyUnreadInfo: UnreadInfo = {
  unreadCount: 0,
  hasUnread: false,
  mentionCount: 0,
  hasMention: false,
};

export const useUnreadStore = create<UnreadState>((set, get) => ({
  unreadCounts: new Map(),
  loading: new Map(),
  currentServerId: null,

  fetchUnreadCounts: async (serverId: string) => {
    // Set loading state
    set((state) => {
      const loading = new Map(state.loading);
      loading.set(serverId, true);
      return { loading, currentServerId: serverId };
    });

    try {
      const response = await api.api.v1.servers[":serverId"][
        "unread-counts"
      ].$get({
        param: { serverId },
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        console.error("Fetch unread counts error:", response.status, error);
        return;
      }

      const data = (await response.json()) as {
        value?: Array<{
          channelId: string;
          unreadCount: number;
          hasUnread: boolean;
          mentionCount: number;
          hasMention: boolean;
        }>;
      };
      const counts = data.value || [];

      set((state) => {
        const unreadCounts = new Map(state.unreadCounts);

        // Update counts for each channel
        for (const count of counts) {
          unreadCounts.set(count.channelId, {
            unreadCount: count.unreadCount,
            hasUnread: count.hasUnread,
            mentionCount: count.mentionCount,
            hasMention: count.hasMention,
          });
        }

        const loading = new Map(state.loading);
        loading.set(serverId, false);

        return { unreadCounts, loading };
      });
    } catch (error) {
      console.error("Failed to fetch unread counts:", error);
      set((state) => {
        const loading = new Map(state.loading);
        loading.set(serverId, false);
        return { loading };
      });
    }
  },

  updateChannelUnread: (channelId: string, info: UnreadInfo) => {
    set((state) => {
      const unreadCounts = new Map(state.unreadCounts);
      unreadCounts.set(channelId, info);
      return { unreadCounts };
    });
  },

  clearChannelUnread: (channelId: string) => {
    set((state) => {
      const unreadCounts = new Map(state.unreadCounts);
      unreadCounts.set(channelId, { ...emptyUnreadInfo });
      return { unreadCounts };
    });
  },

  incrementUnread: (
    channelId: string,
    hasMention: boolean,
    authorId?: string,
  ) => {
    // Don't increment for own messages
    const currentUserId = useAuthStore.getState().user?.id;
    if (authorId && authorId === currentUserId) {
      return;
    }

    // Don't increment for the channel the user is currently viewing
    const activeChannelId = useChannelStore.getState().currentChannel?.id;
    if (channelId === activeChannelId) {
      return;
    }

    set((state) => {
      const unreadCounts = new Map(state.unreadCounts);
      const current = unreadCounts.get(channelId) || { ...emptyUnreadInfo };

      unreadCounts.set(channelId, {
        unreadCount: current.unreadCount + 1,
        hasUnread: true,
        mentionCount: hasMention
          ? current.mentionCount + 1
          : current.mentionCount,
        hasMention: hasMention || current.hasMention,
      });

      return { unreadCounts };
    });
  },

  setCurrentServer: (serverId: string | null) => {
    set({ currentServerId: serverId });
  },

  getUnreadInfo: (channelId: string) => {
    return get().unreadCounts.get(channelId);
  },

  hasAnyUnread: () => {
    const counts = get().unreadCounts;
    for (const info of counts.values()) {
      if (info.hasUnread) return true;
    }
    return false;
  },

  getTotalMentionCount: () => {
    const counts = get().unreadCounts;
    let total = 0;
    for (const info of counts.values()) {
      total += info.mentionCount;
    }
    return total;
  },

  reset: () => {
    set({
      unreadCounts: new Map(),
      loading: new Map(),
      currentServerId: null,
    });
  },
}));

// Setup WebSocket handler for message:new events to update unread counts
export function setupUnreadHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();

  const onMessageNew = (data: unknown) => {
    const event = data as {
      type: string;
      channelId: string;
      message: {
        id: string;
        author: { id: string };
        mentionsUserIds?: string[];
        mentionsEveryone?: boolean;
      };
    };

    if (event.type !== "message:new") return;

    const { channelId, message } = event;
    const currentUserId = useAuthStore.getState().user?.id;

    // Check if user is mentioned
    const isMentioned =
      (currentUserId && message.mentionsUserIds?.includes(currentUserId)) ||
      message.mentionsEveryone === true;

    // Increment unread count
    useUnreadStore
      .getState()
      .incrementUnread(channelId, isMentioned, message.author?.id);
  };

  addHandler("message:new", onMessageNew);

  return () => {
    removeHandler("message:new", onMessageNew);
  };
}
