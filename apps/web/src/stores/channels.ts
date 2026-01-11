// Channel state management with Zustand

import { create } from 'zustand';
import type { Channel, Category } from '@commune/types';

const API_BASE = '/api/v1';

interface CategoryWithChannels extends Category {
  channels: Channel[];
}

interface ChannelsResponse {
  categories: CategoryWithChannels[];
  uncategorized: Channel[];
}

interface ChannelState {
  // State
  categories: CategoryWithChannels[];
  uncategorized: Channel[];
  currentChannel: Channel | null;
  loading: boolean;
  error: string | null;

  // Actions
  fetchChannels: (serverId: string) => Promise<void>;
  createCategory: (serverId: string, name: string) => Promise<Category>;
  updateCategory: (
    categoryId: string,
    updates: { name?: string; position?: number }
  ) => Promise<void>;
  deleteCategory: (categoryId: string) => Promise<void>;
  createChannel: (
    serverId: string,
    data: {
      name: string;
      type: 'text' | 'voice';
      categoryId?: string | null;
      topic?: string;
    }
  ) => Promise<Channel>;
  updateChannel: (
    channelId: string,
    updates: {
      name?: string;
      topic?: string | null;
      categoryId?: string | null;
      position?: number;
    }
  ) => Promise<void>;
  deleteChannel: (channelId: string) => Promise<void>;
  selectChannel: (channelId: string | null) => void;
  reorderChannels: (
    serverId: string,
    positions: Array<{ id: string; position: number; categoryId?: string | null }>
  ) => Promise<void>;
  clearError: () => void;
  reset: () => void;
}

function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('accessToken');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const useChannelStore = create<ChannelState>((set, get) => ({
  categories: [],
  uncategorized: [],
  currentChannel: null,
  loading: false,
  error: null,

  fetchChannels: async (serverId) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}/channels`, {
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to fetch channels');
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
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/categories`,
        {
          method: 'POST',
          headers: {
            ...getAuthHeaders(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create category');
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
      const response = await fetch(`${API_BASE}/categories/${categoryId}`, {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update category');
      }

      const data = await response.json();

      set((state) => ({
        categories: state.categories.map((cat) =>
          cat.id === categoryId ? { ...cat, ...data.category } : cat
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
      const response = await fetch(`${API_BASE}/categories/${categoryId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete category');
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
      const response = await fetch(`${API_BASE}/servers/${serverId}/channels`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create channel');
      }

      const result = await response.json();
      const newChannel: Channel = result.channel;

      set((state) => {
        if (newChannel.categoryId) {
          // Add to category
          return {
            categories: state.categories.map((cat) =>
              cat.id === newChannel.categoryId
                ? { ...cat, channels: [...cat.channels, newChannel] }
                : cat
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
      const response = await fetch(`${API_BASE}/channels/${channelId}`, {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update channel');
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
          const idx = state.uncategorized.findIndex((ch) => ch.id === channelId);
          if (idx !== -1) {
            channelToMove = state.uncategorized[idx];
            newUncategorized = state.uncategorized.filter(
              (ch) => ch.id !== channelId
            );
          }
        }

        // Add updated channel to new location
        if (updatedChannel.categoryId) {
          return {
            categories: newCategories.map((cat) =>
              cat.id === updatedChannel.categoryId
                ? { ...cat, channels: [...cat.channels, updatedChannel] }
                : cat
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
      const response = await fetch(`${API_BASE}/channels/${channelId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete channel');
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

  reorderChannels: async (serverId, positions) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/channels/positions`,
        {
          method: 'PATCH',
          headers: {
            ...getAuthHeaders(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ channels: positions }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to reorder channels');
      }

      // Refetch to get updated order
      await get().fetchChannels(serverId);
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      categories: [],
      uncategorized: [],
      currentChannel: null,
      loading: false,
      error: null,
    }),
}));
