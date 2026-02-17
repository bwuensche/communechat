// F045e: Agent state management
// Agent profiles, status, server settings

import { create } from "zustand";
import type {
  AgentProfile,
  AgentServerSettings,
  AgentMeta,
  AgentCreateResponse,
  SubagentInfo,
} from "@commune/types";
import type { PresenceData } from "@commune/types";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";
import { useWebSocketStore } from "./websocket";
import { usePresenceStore } from "./presence";

const API_BASE = "/api/v1";

interface AgentState {
  // State - keyed by serverId
  agentsByServer: Map<string, AgentProfile[]>;
  settingsByServer: Map<string, AgentServerSettings>;
  subagentsByUser: Map<string, SubagentInfo[]>;
  selectedAgentId: string | null;
  loading: boolean;
  error: string | null;

  // Actions
  fetchAgents: (serverId: string) => Promise<void>;
  createAgent: (
    serverId: string,
    data: {
      username: string;
      displayName?: string;
      description?: string;
      capabilities?: string[];
      ownerId: string;
    },
  ) => Promise<AgentCreateResponse>;
  updateAgent: (
    userId: string,
    data: {
      displayName?: string;
      description?: string;
      capabilities?: string[];
    },
  ) => Promise<void>;
  deleteAgent: (userId: string) => Promise<void>;
  fetchAgentSettings: (serverId: string) => Promise<void>;
  updateAgentSettings: (
    serverId: string,
    settings: Partial<AgentServerSettings>,
  ) => Promise<void>;
  selectAgent: (agentId: string | null) => void;

  // Getters
  getAgents: (serverId: string) => AgentProfile[];
  getSettings: (serverId: string) => AgentServerSettings | null;
  getSubagents: (userId: string) => SubagentInfo[];

  // WS handlers
  handleAgentStatus: (data: unknown) => void;

  clearError: () => void;
}

export const useAgentStore = create<AgentState>((set, get) => ({
  agentsByServer: new Map(),
  settingsByServer: new Map(),
  subagentsByUser: new Map(),
  selectedAgentId: null,
  loading: false,
  error: null,

  fetchAgents: async (serverId: string) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}/agents`, {
        credentials: "include",
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Failed to fetch agents");
      }
      const agents: AgentProfile[] = await response.json();
      const { agentsByServer } = get();
      const newMap = new Map(agentsByServer);
      newMap.set(serverId, agents);
      set({ agentsByServer: newMap, loading: false });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to fetch agents",
        loading: false,
      });
    }
  },

  createAgent: async (serverId, data) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers/${serverId}/agents`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Failed to create agent");
      }
      const result: AgentCreateResponse = await response.json();
      const { agentsByServer } = get();
      const newMap = new Map(agentsByServer);
      const existing = newMap.get(serverId) || [];
      newMap.set(serverId, [...existing, result.agent]);
      set({ agentsByServer: newMap, loading: false });
      return result;
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to create agent",
        loading: false,
      });
      throw err;
    }
  },

  updateAgent: async (userId, data) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/agents/${userId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Failed to update agent");
      }
      const updated: AgentProfile = await response.json();
      // Update in all server maps
      const { agentsByServer } = get();
      const newMap = new Map(agentsByServer);
      for (const [serverId, agents] of newMap) {
        const idx = agents.findIndex((a) => a.id === userId);
        if (idx !== -1) {
          const updatedList = [...agents];
          updatedList[idx] = updated;
          newMap.set(serverId, updatedList);
        }
      }
      set({ agentsByServer: newMap, loading: false });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to update agent",
        loading: false,
      });
      throw err;
    }
  },

  deleteAgent: async (userId) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/agents/${userId}`, {
        method: "DELETE",
        headers: {
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Failed to delete agent");
      }
      // Remove from all server maps
      const { agentsByServer, selectedAgentId } = get();
      const newMap = new Map(agentsByServer);
      for (const [serverId, agents] of newMap) {
        newMap.set(
          serverId,
          agents.filter((a) => a.id !== userId),
        );
      }
      set({
        agentsByServer: newMap,
        loading: false,
        selectedAgentId: selectedAgentId === userId ? null : selectedAgentId,
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to delete agent",
        loading: false,
      });
      throw err;
    }
  },

  fetchAgentSettings: async (serverId) => {
    try {
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/settings/agents`,
        { credentials: "include" },
      );
      if (!response.ok) return;
      const settings: AgentServerSettings = await response.json();
      const { settingsByServer } = get();
      const newMap = new Map(settingsByServer);
      newMap.set(serverId, settings);
      set({ settingsByServer: newMap });
    } catch {
      // Non-critical, silently fail
    }
  },

  updateAgentSettings: async (serverId, settings) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/settings/agents`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify(settings),
        },
      );
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Failed to update settings");
      }
      const updated: AgentServerSettings = await response.json();
      const { settingsByServer } = get();
      const newMap = new Map(settingsByServer);
      newMap.set(serverId, updated);
      set({ settingsByServer: newMap, loading: false });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to update settings",
        loading: false,
      });
      throw err;
    }
  },

  selectAgent: (agentId) => set({ selectedAgentId: agentId }),

  getAgents: (serverId) => get().agentsByServer.get(serverId) || [],

  getSettings: (serverId) => get().settingsByServer.get(serverId) || null,

  getSubagents: (userId) => get().subagentsByUser.get(userId) || [],

  handleAgentStatus: (data: unknown) => {
    const event = data as {
      type: string;
      userId: string;
      status: string;
      activity?: string;
      activityDetail?: string;
      channelId?: string;
      subagents?: SubagentInfo[];
    };
    // Update presence store with agent fields
    const { userPresence } = usePresenceStore.getState();
    const existing = userPresence.get(event.userId);
    const newPresence = new Map(userPresence);
    newPresence.set(event.userId, {
      status: event.status as PresenceData["status"],
      lastSeen: Date.now(),
      customStatus: existing?.customStatus,
      agentActivity: event.activity,
      agentActivityDetail: event.activityDetail,
      agentChannelId: event.channelId,
    });
    usePresenceStore.setState({ userPresence: newPresence });

    // Update subagents if present
    if (event.subagents) {
      const newSubagents = new Map(get().subagentsByUser);
      newSubagents.set(event.userId, event.subagents);
      set({ subagentsByUser: newSubagents });
    }
  },

  clearError: () => set({ error: null }),
}));

/**
 * Setup WebSocket event handlers for agent events.
 * Call when WebSocket connects.
 */
export function setupAgentHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useAgentStore.getState();

  const onAgentStatus = (data: unknown) => {
    store.handleAgentStatus(data);
  };

  addHandler("agent:status", onAgentStatus);

  return () => {
    removeHandler("agent:status", onAgentStatus);
  };
}
