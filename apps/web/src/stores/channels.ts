// Channel state management with Zustand

import { create } from "zustand";
import type { Channel, Category } from "@commune/types";
import {
  getCsrfToken,
  CSRF_HEADER_NAME,
  handleIfRateLimited,
} from "../lib/api";
import { useWebSocketStore } from "./websocket";

const API_BASE = "/api/v1";

interface CategoryWithChannels extends Category {
  channels: Channel[];
}

interface ChannelsResponse {
  categories: CategoryWithChannels[];
  uncategorized: Channel[];
}

// Channel permission override type
export interface ChannelOverride {
  channelId: string;
  roleId: string;
  allow: string; // BigInt as string
  deny: string;
  role: {
    id: string;
    name: string;
    color: string | null;
    position: number;
  };
}

interface ChannelState {
  // State
  categories: CategoryWithChannels[];
  uncategorized: Channel[];
  currentChannel: Channel | null;
  channelOverrides: Map<string, ChannelOverride[]>;
  loading: boolean;
  error: string | null;

  // Actions
  fetchChannels: (serverId: string) => Promise<void>;
  createCategory: (serverId: string, name: string) => Promise<Category>;
  updateCategory: (
    categoryId: string,
    updates: { name?: string; position?: number },
  ) => Promise<void>;
  deleteCategory: (categoryId: string) => Promise<void>;
  createChannel: (
    serverId: string,
    data: {
      name: string;
      type: "text" | "voice";
      categoryId?: string | null;
      topic?: string;
    },
  ) => Promise<Channel>;
  updateChannel: (
    channelId: string,
    updates: {
      name?: string;
      topic?: string | null;
      categoryId?: string | null;
      position?: number;
    },
  ) => Promise<void>;
  deleteChannel: (channelId: string) => Promise<void>;
  selectChannel: (channelId: string | null) => void;
  setCurrentChannel: (channel: Channel | null) => void;
  reorderChannels: (
    serverId: string,
    positions: Array<{
      id: string;
      position: number;
      categoryId?: string | null;
    }>,
  ) => Promise<void>;

  // Channel override actions (F005)
  fetchChannelOverrides: (channelId: string) => Promise<ChannelOverride[]>;
  setChannelOverride: (
    channelId: string,
    roleId: string,
    allow: string,
    deny: string,
  ) => Promise<ChannelOverride>;
  deleteChannelOverride: (channelId: string, roleId: string) => Promise<void>;
  getOverridesForChannel: (channelId: string) => ChannelOverride[];

  clearError: () => void;
  reset: () => void;
}

export const useChannelStore = create<ChannelState>((set, get) => ({
  categories: [],
  uncategorized: [],
  currentChannel: null,
  channelOverrides: new Map(),
  loading: false,
  error: null,

  fetchChannels: async (serverId) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}/channels`, {
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch channels");
      }

      const data: ChannelsResponse = await response.json();
      set({
        categories: data.categories,
        uncategorized: data.uncategorized,
        loading: false,
      });
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
    }
  },

  createCategory: async (serverId, name) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/categories`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ name }),
        },
      );

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to create category");
      }

      const data = await response.json();
      const newCategory: CategoryWithChannels = {
        ...data.category,
        channels: [],
      };

      set((state) => ({
        categories: [...state.categories, newCategory],
        loading: false,
      }));

      return data.category;
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  updateCategory: async (categoryId, updates) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/categories/${categoryId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to update category");
      }

      const data = await response.json();

      set((state) => ({
        categories: state.categories.map((cat) =>
          cat.id === categoryId ? { ...cat, ...data.category } : cat,
        ),
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  deleteCategory: async (categoryId) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/categories/${categoryId}`, {
        method: "DELETE",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to delete category");
      }

      // Move channels to uncategorized
      const state = get();
      const deletedCategory = state.categories.find((c) => c.id === categoryId);
      const channelsToMove = deletedCategory?.channels || [];

      set((state) => ({
        categories: state.categories.filter((c) => c.id !== categoryId),
        uncategorized: [
          ...state.uncategorized,
          ...channelsToMove.map((ch) => ({ ...ch, categoryId: null })),
        ],
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  createChannel: async (serverId, data) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers/${serverId}/channels`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to create channel");
      }

      const result = await response.json();
      const newChannel: Channel = result.channel;

      set((state) => {
        // Skip if already added by WebSocket event (race condition)
        const exists =
          state.uncategorized.some((ch) => ch.id === newChannel.id) ||
          state.categories.some((cat) =>
            cat.channels.some((ch) => ch.id === newChannel.id),
          );
        if (exists) return { loading: false };

        if (newChannel.categoryId) {
          // Add to category
          return {
            categories: state.categories.map((cat) =>
              cat.id === newChannel.categoryId
                ? { ...cat, channels: [...cat.channels, newChannel] }
                : cat,
            ),
            loading: false,
          };
        } else {
          // Add to uncategorized
          return {
            uncategorized: [...state.uncategorized, newChannel],
            loading: false,
          };
        }
      });

      return newChannel;
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  updateChannel: async (channelId, updates) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/channels/${channelId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to update channel");
      }

      const data = await response.json();
      const updatedChannel: Channel = data.channel;

      set((state) => {
        // Find and remove channel from its current location
        let channelToMove: Channel | undefined;

        const newCategories = state.categories.map((cat) => {
          const idx = cat.channels.findIndex((ch) => ch.id === channelId);
          if (idx !== -1) {
            channelToMove = cat.channels[idx];
            return {
              ...cat,
              channels: cat.channels.filter((ch) => ch.id !== channelId),
            };
          }
          return cat;
        });

        let newUncategorized = state.uncategorized;
        if (!channelToMove) {
          const idx = state.uncategorized.findIndex(
            (ch) => ch.id === channelId,
          );
          if (idx !== -1) {
            channelToMove = state.uncategorized[idx];
            newUncategorized = state.uncategorized.filter(
              (ch) => ch.id !== channelId,
            );
          }
        }

        // Add updated channel to new location
        if (updatedChannel.categoryId) {
          return {
            categories: newCategories.map((cat) =>
              cat.id === updatedChannel.categoryId
                ? { ...cat, channels: [...cat.channels, updatedChannel] }
                : cat,
            ),
            uncategorized: newUncategorized,
            currentChannel:
              state.currentChannel?.id === channelId
                ? updatedChannel
                : state.currentChannel,
            loading: false,
          };
        } else {
          return {
            categories: newCategories,
            uncategorized: [...newUncategorized, updatedChannel],
            currentChannel:
              state.currentChannel?.id === channelId
                ? updatedChannel
                : state.currentChannel,
            loading: false,
          };
        }
      });
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  deleteChannel: async (channelId) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/channels/${channelId}`, {
        method: "DELETE",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to delete channel");
      }

      set((state) => ({
        categories: state.categories.map((cat) => ({
          ...cat,
          channels: cat.channels.filter((ch) => ch.id !== channelId),
        })),
        uncategorized: state.uncategorized.filter((ch) => ch.id !== channelId),
        currentChannel:
          state.currentChannel?.id === channelId ? null : state.currentChannel,
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  selectChannel: (channelId) => {
    if (!channelId) {
      set({ currentChannel: null });
      return;
    }

    const state = get();

    // Search in categories
    for (const cat of state.categories) {
      const channel = cat.channels.find((ch) => ch.id === channelId);
      if (channel) {
        set({ currentChannel: channel });
        return;
      }
    }

    // Search in uncategorized
    const channel = state.uncategorized.find((ch) => ch.id === channelId);
    if (channel) {
      set({ currentChannel: channel });
    }
  },

  // Direct channel setter - bypasses lookup, used during server switch
  // to avoid race condition where channels haven't been populated yet
  setCurrentChannel: (channel) => set({ currentChannel: channel }),

  reorderChannels: async (serverId, positions) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/channels/positions`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ channels: positions }),
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to reorder channels");
      }

      // Refetch to get updated order
      await get().fetchChannels(serverId);
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  // Channel override actions (F005)
  fetchChannelOverrides: async (channelId) => {
    try {
      const response = await fetch(
        `${API_BASE}/channels/${channelId}/overrides`,
        {
          credentials: "include",
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch channel overrides");
      }

      const data = await response.json();
      const overrides: ChannelOverride[] = data.overrides;

      set((state) => {
        const newOverrides = new Map(state.channelOverrides);
        newOverrides.set(channelId, overrides);
        return { channelOverrides: newOverrides };
      });

      return overrides;
    } catch (error) {
      set({ error: (error as Error).message });
      throw error;
    }
  },

  setChannelOverride: async (channelId, roleId, allow, deny) => {
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/channels/${channelId}/overrides/${roleId}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ allow, deny }),
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to set channel override");
      }

      const data = await response.json();
      const override: ChannelOverride = data.override;

      set((state) => {
        const newOverrides = new Map(state.channelOverrides);
        const existing = newOverrides.get(channelId) || [];
        const idx = existing.findIndex((o) => o.roleId === roleId);
        if (idx >= 0) {
          existing[idx] = override;
        } else {
          existing.push(override);
        }
        newOverrides.set(channelId, [...existing]);
        return { channelOverrides: newOverrides };
      });

      return override;
    } catch (error) {
      set({ error: (error as Error).message });
      throw error;
    }
  },

  deleteChannelOverride: async (channelId, roleId) => {
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/channels/${channelId}/overrides/${roleId}`,
        {
          method: "DELETE",
          credentials: "include",
          headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to delete channel override");
      }

      set((state) => {
        const newOverrides = new Map(state.channelOverrides);
        const existing = newOverrides.get(channelId) || [];
        newOverrides.set(
          channelId,
          existing.filter((o) => o.roleId !== roleId),
        );
        return { channelOverrides: newOverrides };
      });
    } catch (error) {
      set({ error: (error as Error).message });
      throw error;
    }
  },

  getOverridesForChannel: (channelId) => {
    return get().channelOverrides.get(channelId) || [];
  },

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      categories: [],
      uncategorized: [],
      currentChannel: null,
      channelOverrides: new Map(),
      loading: false,
      error: null,
    }),
}));

// Channel/category CRUD event types from WebSocket
interface ChannelCreateEvent {
  type: "channel:create";
  serverId: string;
  channelId: string;
  name: string;
  channelType: "text" | "voice";
  categoryId: string | null;
  topic: string | null;
  position: number;
  createdAt?: string;
}

interface ChannelUpdateEvent {
  type: "channel:update";
  serverId: string;
  channelId: string;
  name: string;
  channelType: "text" | "voice";
  categoryId: string | null;
  topic: string | null;
  position: number;
  createdAt?: string;
}

interface ChannelDeleteEventData {
  type: "channel:delete";
  serverId: string;
  channelId: string;
}

interface CategoryCreateEvent {
  type: "category:create";
  serverId: string;
  categoryId: string;
  name: string;
  position: number;
  createdAt?: string;
}

interface CategoryUpdateEvent {
  type: "category:update";
  serverId: string;
  categoryId: string;
  name: string;
  position: number;
}

interface CategoryDeleteEventData {
  type: "category:delete";
  serverId: string;
  categoryId: string;
}

interface ChannelsReorderEvent {
  type: "channels:reorder";
  serverId: string;
  positions: Array<{
    id: string;
    position: number;
    categoryId?: string | null;
  }>;
}

/**
 * Setup WebSocket event handlers for channel/category CRUD events.
 * Call this when WebSocket connects.
 */
export function setupChannelHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();

  const onChannelCreated = (data: unknown) => {
    const event = data as ChannelCreateEvent;
    const state = useChannelStore.getState();

    // Build the new Channel object
    const newChannel: Channel = {
      id: event.channelId,
      serverId: event.serverId,
      name: event.name,
      type: event.channelType,
      categoryId: event.categoryId,
      topic: event.topic,
      position: event.position,
      createdAt: event.createdAt ? new Date(event.createdAt) : new Date(),
    };

    // Skip if channel already exists (idempotent for the creator)
    const exists =
      state.uncategorized.some((ch) => ch.id === newChannel.id) ||
      state.categories.some((cat) =>
        cat.channels.some((ch) => ch.id === newChannel.id),
      );
    if (exists) return;

    if (newChannel.categoryId) {
      useChannelStore.setState((s) => ({
        categories: s.categories.map((cat) =>
          cat.id === newChannel.categoryId
            ? { ...cat, channels: [...cat.channels, newChannel] }
            : cat,
        ),
      }));
    } else {
      useChannelStore.setState((s) => ({
        uncategorized: [...s.uncategorized, newChannel],
      }));
    }
  };

  const onChannelUpdated = (data: unknown) => {
    const event = data as ChannelUpdateEvent;

    const updatedChannel: Channel = {
      id: event.channelId,
      serverId: event.serverId,
      name: event.name,
      type: event.channelType,
      categoryId: event.categoryId,
      topic: event.topic,
      position: event.position,
      createdAt: event.createdAt ? new Date(event.createdAt) : new Date(), // Will be overwritten if channel exists
    };

    useChannelStore.setState((s) => {
      // Remove from old location, preserving createdAt
      let existingCreatedAt: Date | undefined;

      const newCategories = s.categories.map((cat) => {
        const existing = cat.channels.find((ch) => ch.id === event.channelId);
        if (existing) {
          existingCreatedAt = existing.createdAt;
          return {
            ...cat,
            channels: cat.channels.filter((ch) => ch.id !== event.channelId),
          };
        }
        return cat;
      });

      let newUncategorized = s.uncategorized;
      const existingUncat = s.uncategorized.find(
        (ch) => ch.id === event.channelId,
      );
      if (existingUncat) {
        existingCreatedAt = existingUncat.createdAt;
        newUncategorized = s.uncategorized.filter(
          (ch) => ch.id !== event.channelId,
        );
      }

      if (existingCreatedAt) {
        updatedChannel.createdAt = existingCreatedAt;
      }

      // Add to new location
      if (updatedChannel.categoryId) {
        return {
          categories: newCategories.map((cat) =>
            cat.id === updatedChannel.categoryId
              ? { ...cat, channels: [...cat.channels, updatedChannel] }
              : cat,
          ),
          uncategorized: newUncategorized,
          currentChannel:
            s.currentChannel?.id === event.channelId
              ? updatedChannel
              : s.currentChannel,
        };
      } else {
        return {
          categories: newCategories,
          uncategorized: [...newUncategorized, updatedChannel],
          currentChannel:
            s.currentChannel?.id === event.channelId
              ? updatedChannel
              : s.currentChannel,
        };
      }
    });
  };

  const onChannelDeleted = (data: unknown) => {
    const event = data as ChannelDeleteEventData;

    useChannelStore.setState((s) => ({
      categories: s.categories.map((cat) => ({
        ...cat,
        channels: cat.channels.filter((ch) => ch.id !== event.channelId),
      })),
      uncategorized: s.uncategorized.filter((ch) => ch.id !== event.channelId),
      currentChannel:
        s.currentChannel?.id === event.channelId ? null : s.currentChannel,
    }));
  };

  const onCategoryCreated = (data: unknown) => {
    const event = data as CategoryCreateEvent;
    const state = useChannelStore.getState();

    // Skip if already exists
    if (state.categories.some((cat) => cat.id === event.categoryId)) return;

    useChannelStore.setState((s) => ({
      categories: [
        ...s.categories,
        {
          id: event.categoryId,
          serverId: event.serverId,
          name: event.name,
          position: event.position,
          createdAt: event.createdAt ? new Date(event.createdAt) : new Date(),
          channels: [],
        },
      ],
    }));
  };

  const onCategoryUpdated = (data: unknown) => {
    const event = data as CategoryUpdateEvent;

    useChannelStore.setState((s) => ({
      categories: s.categories.map((cat) =>
        cat.id === event.categoryId
          ? { ...cat, name: event.name, position: event.position }
          : cat,
      ),
    }));
  };

  const onCategoryDeleted = (data: unknown) => {
    const event = data as CategoryDeleteEventData;

    useChannelStore.setState((s) => {
      const deletedCategory = s.categories.find(
        (c) => c.id === event.categoryId,
      );
      const channelsToMove = deletedCategory?.channels || [];

      return {
        categories: s.categories.filter((c) => c.id !== event.categoryId),
        uncategorized: [
          ...s.uncategorized,
          ...channelsToMove.map((ch) => ({ ...ch, categoryId: null })),
        ],
      };
    });
  };

  const onChannelsReordered = (data: unknown) => {
    const event = data as ChannelsReorderEvent;

    useChannelStore.setState((s) => {
      // Build a lookup from the reorder positions
      const posMap = new Map(event.positions.map((p) => [p.id, p]));

      // Update positions and category assignments for all affected channels
      const updateChannel = (ch: Channel): Channel => {
        const pos = posMap.get(ch.id);
        if (!pos) return ch;
        return {
          ...ch,
          position: pos.position,
          categoryId:
            pos.categoryId !== undefined
              ? (pos.categoryId ?? null)
              : ch.categoryId,
        };
      };

      // Collect all channels, apply updates, then redistribute
      const allChannels: Channel[] = [
        ...s.uncategorized.map(updateChannel),
        ...s.categories.flatMap((cat) => cat.channels.map(updateChannel)),
      ];

      const newUncategorized = allChannels
        .filter((ch) => !ch.categoryId)
        .sort((a, b) => a.position - b.position);

      const newCategories = s.categories.map((cat) => {
        const catPos = posMap.get(cat.id);
        return {
          ...cat,
          position: catPos ? catPos.position : cat.position,
          channels: allChannels
            .filter((ch) => ch.categoryId === cat.id)
            .sort((a, b) => a.position - b.position),
        };
      });

      return {
        categories: newCategories.sort((a, b) => a.position - b.position),
        uncategorized: newUncategorized,
      };
    });
  };

  addHandler("channel:create", onChannelCreated);
  addHandler("channel:update", onChannelUpdated);
  addHandler("channel:delete", onChannelDeleted);
  addHandler("category:create", onCategoryCreated);
  addHandler("category:update", onCategoryUpdated);
  addHandler("category:delete", onCategoryDeleted);
  addHandler("channels:reorder", onChannelsReordered);

  return () => {
    removeHandler("channel:create", onChannelCreated);
    removeHandler("channel:update", onChannelUpdated);
    removeHandler("channel:delete", onChannelDeleted);
    removeHandler("category:create", onCategoryCreated);
    removeHandler("category:update", onCategoryUpdated);
    removeHandler("category:delete", onCategoryDeleted);
    removeHandler("channels:reorder", onChannelsReordered);
  };
}
