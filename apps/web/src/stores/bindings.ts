// F060: Agent binding state management
// CRUD for agent-to-conversation bindings within a server

import { create } from "zustand";
import type { AgentBinding, BindingTargetType } from "@commune/types";
import { apiCall, withLoading } from "../lib/api-helpers";
import { api } from "../lib/rpc";

interface CreateBindingData {
  agentId: string;
  targetType: BindingTargetType;
  targetId: string;
  priority?: number;
  enabled?: boolean;
  requireMentionOverride?: boolean | null;
}

interface UpdateBindingData {
  priority?: number;
  enabled?: boolean;
  requireMentionOverride?: boolean | null;
}

interface BindingsState {
  bindingsByServer: Map<string, AgentBinding[]>;
  loading: boolean;
  error: string | null;

  fetchBindings: (serverId: string) => Promise<void>;
  createBinding: (serverId: string, data: CreateBindingData) => Promise<void>;
  updateBinding: (
    serverId: string,
    bindingId: string,
    data: UpdateBindingData,
  ) => Promise<void>;
  deleteBinding: (serverId: string, bindingId: string) => Promise<void>;
  getBindings: (serverId: string) => AgentBinding[];
  clearError: () => void;
}

export const useBindingStore = create<BindingsState>((set, get) => ({
  bindingsByServer: new Map(),
  loading: false,
  error: null,

  fetchBindings: async (serverId) => {
    return withLoading(set, async () => {
      const bindings = await apiCall<AgentBinding[]>(
        api.api.v1.servers[":serverId"]["agent-bindings"].$get({
          param: { serverId },
          query: {},
        }),
        "Failed to fetch bindings",
      );
      const { bindingsByServer } = get();
      const newMap = new Map(bindingsByServer);
      newMap.set(serverId, bindings);
      set({ bindingsByServer: newMap });
    });
  },

  createBinding: async (serverId, data) => {
    return withLoading(
      set,
      async () => {
        const binding = await apiCall<AgentBinding>(
          api.api.v1.servers[":serverId"]["agent-bindings"].$post({
            param: { serverId },
            json: data,
          }),
          "Failed to create binding",
        );
        const { bindingsByServer } = get();
        const newMap = new Map(bindingsByServer);
        const existing = newMap.get(serverId) || [];
        newMap.set(serverId, [...existing, binding]);
        set({ bindingsByServer: newMap });
      },
      { rethrow: true },
    );
  },

  updateBinding: async (serverId, bindingId, data) => {
    return withLoading(
      set,
      async () => {
        const updated = await apiCall<AgentBinding>(
          api.api.v1.servers[":serverId"]["agent-bindings"][
            ":bindingId"
          ].$patch({
            param: { serverId, bindingId },
            json: data,
          }),
          "Failed to update binding",
        );
        const { bindingsByServer } = get();
        const newMap = new Map(bindingsByServer);
        const existing = newMap.get(serverId) || [];
        const idx = existing.findIndex((b) => b.id === bindingId);
        if (idx !== -1) {
          const updated_list = [...existing];
          updated_list[idx] = updated;
          newMap.set(serverId, updated_list);
        }
        set({ bindingsByServer: newMap });
      },
      { rethrow: true },
    );
  },

  deleteBinding: async (serverId, bindingId) => {
    return withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.servers[":serverId"]["agent-bindings"][
            ":bindingId"
          ].$delete({
            param: { serverId, bindingId },
          }),
          "Failed to delete binding",
        );
        const { bindingsByServer } = get();
        const newMap = new Map(bindingsByServer);
        const existing = newMap.get(serverId) || [];
        newMap.set(
          serverId,
          existing.filter((b) => b.id !== bindingId),
        );
        set({ bindingsByServer: newMap });
      },
      { rethrow: true },
    );
  },

  getBindings: (serverId) => get().bindingsByServer.get(serverId) || [],

  clearError: () => set({ error: null }),
}));
