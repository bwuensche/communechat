// Bot management store (F024a) - CRUD for server bots

import { create } from "zustand";
import { apiGet, apiPost, apiPatch, apiDelete } from "../lib/api";

export interface Bot {
  id: string;
  serverId: string;
  userId: string;
  ownerId: string;
  name: string;
  webhookUrl: string;
  webhookSecret?: string;
  description: string | null;
  avatarUrl: string | null;
  enabled: boolean;
  config: { triggers?: { onMention?: boolean; keywords?: string[] } } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBotInput {
  name: string;
  webhookUrl: string;
  description?: string;
  config?: { triggers?: { onMention?: boolean; keywords?: string[] } };
}

export interface UpdateBotInput {
  name?: string;
  webhookUrl?: string;
  description?: string;
  enabled?: boolean;
  config?: { triggers?: { onMention?: boolean; keywords?: string[] } };
}

interface BotState {
  bots: Map<string, Bot[]>;
  loading: Map<string, boolean>;
  error: Map<string, string | null>;
  updatingBotId: string | null;

  fetchBots(serverId: string): Promise<void>;
  createBot(serverId: string, data: CreateBotInput): Promise<Bot>;
  updateBot(
    botId: string,
    serverId: string,
    data: UpdateBotInput,
  ): Promise<Bot>;
  toggleBotEnabled(
    botId: string,
    serverId: string,
    enabled: boolean,
  ): Promise<void>;
  deleteBot(botId: string, serverId: string): Promise<void>;
  regenerateSecret(botId: string): Promise<string>;
  clearError(serverId: string): void;
  getBots(serverId: string): Bot[];
  isLoading(serverId: string): boolean;
  getError(serverId: string): string | null;
}

export const useBotsStore = create<BotState>((set, get) => ({
  bots: new Map(),
  loading: new Map(),
  error: new Map(),
  updatingBotId: null,

  fetchBots: async (serverId: string) => {
    set((state) => {
      const loading = new Map(state.loading);
      const error = new Map(state.error);
      loading.set(serverId, true);
      error.set(serverId, null);
      return { loading, error };
    });

    try {
      const response = await apiGet(`/servers/${serverId}/bots`);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to fetch bots");
      }

      const data = await response.json();

      set((state) => {
        const bots = new Map(state.bots);
        const loading = new Map(state.loading);
        bots.set(serverId, data);
        loading.set(serverId, false);
        return { bots, loading };
      });
    } catch (err) {
      console.error("Failed to fetch bots:", err);
      set((state) => {
        const loading = new Map(state.loading);
        const error = new Map(state.error);
        loading.set(serverId, false);
        error.set(
          serverId,
          err instanceof Error ? err.message : "Failed to fetch bots",
        );
        return { loading, error };
      });
    }
  },

  createBot: async (serverId: string, data: CreateBotInput) => {
    const response = await apiPost(`/servers/${serverId}/bots`, data);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message = errorData.message || "Failed to create bot";
      set((state) => {
        const error = new Map(state.error);
        error.set(serverId, message);
        return { error };
      });
      throw new Error(message);
    }

    const bot: Bot = await response.json();

    set((state) => {
      const bots = new Map(state.bots);
      const serverBots = [...(bots.get(serverId) || []), bot];
      bots.set(serverId, serverBots);
      return { bots };
    });

    return bot;
  },

  updateBot: async (botId: string, serverId: string, data: UpdateBotInput) => {
    set({ updatingBotId: botId });

    try {
      const response = await apiPatch(`/bots/${botId}`, data);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to update bot");
      }

      const updated: Bot = await response.json();

      set((state) => {
        const bots = new Map(state.bots);
        const serverBots = [...(bots.get(serverId) || [])];
        const index = serverBots.findIndex((b) => b.id === botId);
        if (index >= 0) {
          serverBots[index] = updated;
          bots.set(serverId, serverBots);
        }
        return { bots, updatingBotId: null };
      });

      return updated;
    } catch (err) {
      console.error("Failed to update bot:", err);
      set((state) => {
        const error = new Map(state.error);
        error.set(
          serverId,
          err instanceof Error ? err.message : "Failed to update bot",
        );
        return { error, updatingBotId: null };
      });
      throw err;
    }
  },

  toggleBotEnabled: async (
    botId: string,
    serverId: string,
    enabled: boolean,
  ) => {
    // Optimistic update
    const previousBots = get().bots.get(serverId) || [];

    set((state) => {
      const bots = new Map(state.bots);
      const serverBots = [...(bots.get(serverId) || [])];
      const index = serverBots.findIndex((b) => b.id === botId);
      if (index >= 0 && serverBots[index]) {
        serverBots[index] = { ...serverBots[index], enabled };
        bots.set(serverId, serverBots);
      }
      return { bots, updatingBotId: botId };
    });

    try {
      const response = await apiPatch(`/bots/${botId}`, { enabled });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to update bot");
      }

      const updated: Bot = await response.json();

      set((state) => {
        const bots = new Map(state.bots);
        const serverBots = [...(bots.get(serverId) || [])];
        const index = serverBots.findIndex((b) => b.id === botId);
        if (index >= 0) {
          serverBots[index] = updated;
          bots.set(serverId, serverBots);
        }
        return { bots, updatingBotId: null };
      });
    } catch (err) {
      console.error("Failed to toggle bot:", err);
      // Revert optimistic update
      set((state) => {
        const bots = new Map(state.bots);
        bots.set(serverId, previousBots);
        const error = new Map(state.error);
        error.set(
          serverId,
          err instanceof Error ? err.message : "Failed to update bot",
        );
        return { bots, error, updatingBotId: null };
      });
    }
  },

  deleteBot: async (botId: string, serverId: string) => {
    set({ updatingBotId: botId });

    try {
      const response = await apiDelete(`/bots/${botId}`);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to delete bot");
      }

      set((state) => {
        const bots = new Map(state.bots);
        const serverBots = (bots.get(serverId) || []).filter(
          (b) => b.id !== botId,
        );
        bots.set(serverId, serverBots);
        return { bots, updatingBotId: null };
      });
    } catch (err) {
      console.error("Failed to delete bot:", err);
      set((state) => {
        const error = new Map(state.error);
        error.set(
          serverId,
          err instanceof Error ? err.message : "Failed to delete bot",
        );
        return { error, updatingBotId: null };
      });
      throw err;
    }
  },

  regenerateSecret: async (botId: string) => {
    const response = await apiPost(`/bots/${botId}/regenerate-secret`, {});

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || "Failed to regenerate secret");
    }

    const data = (await response.json()) as { webhookSecret: string };
    return data.webhookSecret;
  },

  clearError: (serverId: string) => {
    set((state) => {
      const error = new Map(state.error);
      error.set(serverId, null);
      return { error };
    });
  },

  getBots: (serverId: string) => {
    return get().bots.get(serverId) || [];
  },

  isLoading: (serverId: string) => {
    return get().loading.get(serverId) || false;
  },

  getError: (serverId: string) => {
    return get().error.get(serverId) || null;
  },
}));
