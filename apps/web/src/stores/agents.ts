import { create } from "zustand";
import type {
  AgentProfile,
  AgentServerSettings,
  AgentMeta,
  AgentCreateResponse,
  SubagentInfo,
} from "@commune/types";
import type { PresenceData } from "@commune/types";
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";
import { useWebSocketStore } from "./websocket";
import { usePresenceStore } from "./presence";

const API_BASE = "/api/v1";

type AgentStoreGet = () => { agentsByServer: Map<string, AgentProfile[]> };
type AgentStoreSet = (
  partial: Partial<{ agentsByServer: Map<string, AgentProfile[]> }>,
) => void;

function replaceAgentInStore(
  get: AgentStoreGet,
  set: AgentStoreSet,
  serverId: string,
  updated: AgentProfile,
): void {
  const current = get().agentsByServer.get(serverId);
  if (!current) return;
  const idx = current.findIndex((a) => a.id === updated.id);
  if (idx === -1) return;
  const nextList = [...current];
  nextList[idx] = updated;
  const nextMap = new Map(get().agentsByServer);
  nextMap.set(serverId, nextList);
  set({ agentsByServer: nextMap });
}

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
    serverId: string,
    userId: string,
    data: {
      displayName?: string;
      description?: string;
      capabilities?: string[];
    },
  ) => Promise<void>;
  deleteAgent: (serverId: string, userId: string) => Promise<void>;
  transferOwnership: (
    serverId: string,
    agentId: string,
    newOwnerId: string,
  ) => Promise<void>;
  uploadAgentAvatar: (
    serverId: string,
    agentId: string,
    file: File,
  ) => Promise<void>;
  removeAgentAvatar: (serverId: string, agentId: string) => Promise<void>;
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
    return withLoading(set, async () => {
      const agents = await apiCall<AgentProfile[]>(
        api.api.v1.servers[":serverId"].agents.$get({ param: { serverId } }),
        "Failed to fetch agents",
      );
      const { agentsByServer } = get();
      const newMap = new Map(agentsByServer);
      newMap.set(serverId, agents);
      set({ agentsByServer: newMap });
    });
  },

  createAgent: async (serverId, data) => {
    return withLoading(
      set,
      async () => {
        const result = await apiCall<AgentCreateResponse>(
          api.api.v1.servers[":serverId"].agents.$post({
            param: { serverId },
            json: data,
          }),
          "Failed to create agent",
        );
        const { agentsByServer } = get();
        const newMap = new Map(agentsByServer);
        const existing = newMap.get(serverId) || [];
        newMap.set(serverId, [...existing, result.agent]);
        set({ agentsByServer: newMap });
        return result;
      },
      { rethrow: true },
    ) as Promise<AgentCreateResponse>;
  },

  updateAgent: async (serverId, userId, data) => {
    return withLoading(
      set,
      async () => {
        const updated = await apiCall<AgentProfile>(
          api.api.v1.servers[":serverId"].agents[":userId"].$patch({
            param: { serverId, userId },
            json: data,
          }),
          "Failed to update agent",
        );
        const { agentsByServer } = get();
        const newMap = new Map(agentsByServer);
        for (const [sid, agents] of newMap) {
          const idx = agents.findIndex((a) => a.id === userId);
          if (idx !== -1) {
            const updatedList = [...agents];
            updatedList[idx] = updated;
            newMap.set(sid, updatedList);
          }
        }
        set({ agentsByServer: newMap });
      },
      { rethrow: true },
    );
  },

  deleteAgent: async (serverId, userId) => {
    return withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.servers[":serverId"].agents[":userId"].$delete({
            param: { serverId, userId },
          }),
          "Failed to delete agent",
        );
        const { agentsByServer, selectedAgentId } = get();
        const newMap = new Map(agentsByServer);
        for (const [sid, agents] of newMap) {
          newMap.set(
            sid,
            agents.filter((a) => a.id !== userId),
          );
        }
        set({
          agentsByServer: newMap,
          selectedAgentId: selectedAgentId === userId ? null : selectedAgentId,
        });
      },
      { rethrow: true },
    );
  },

  fetchAgentSettings: async (serverId) => {
    try {
      const response = await api.api.v1.servers[
        ":serverId"
      ].settings.agents.$get({
        param: { serverId },
      });
      if (!response.ok) return;
      const settings = (await response.json()) as AgentServerSettings;
      const { settingsByServer } = get();
      const newMap = new Map(settingsByServer);
      newMap.set(serverId, settings);
      set({ settingsByServer: newMap });
    } catch {
      // Non-critical, silently fail
    }
  },

  updateAgentSettings: async (serverId, settings) => {
    return withLoading(
      set,
      async () => {
        const updated = await apiCall<AgentServerSettings>(
          api.api.v1.servers[":serverId"].settings.agents.$patch({
            param: { serverId },
            json: settings,
          }),
          "Failed to update settings",
        );
        const { settingsByServer } = get();
        const newMap = new Map(settingsByServer);
        newMap.set(serverId, updated);
        set({ settingsByServer: newMap });
      },
      { rethrow: true },
    );
  },

  transferOwnership: async (serverId, agentId, newOwnerId) => {
    return withLoading(
      set,
      async () => {
        const updated = await apiCall<AgentProfile>(
          api.api.v1.servers[":serverId"].agents[":userId"].transfer.$post({
            param: { serverId, userId: agentId },
            json: { newOwnerId },
          }),
          "Failed to transfer ownership",
        );
        const { agentsByServer } = get();
        const newMap = new Map(agentsByServer);
        for (const [sid, agents] of newMap) {
          const idx = agents.findIndex((a) => a.id === agentId);
          if (idx !== -1) {
            const updatedList = [...agents];
            updatedList[idx] = updated;
            newMap.set(sid, updatedList);
          }
        }
        set({ agentsByServer: newMap });
      },
      { rethrow: true },
    );
  },

  uploadAgentAvatar: async (serverId, agentId, file) => {
    return withLoading(
      set,
      async () => {
        const formData = new FormData();
        formData.append("avatar", file);

        const csrfToken = getCsrfToken();
        const response = await fetch(
          `${API_BASE}/servers/${encodeURIComponent(serverId)}/agents/${encodeURIComponent(agentId)}/avatar`,
          {
            method: "POST",
            headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
            credentials: "include",
            body: formData,
          },
        );

        if (!response.ok) {
          const error = (await response.json().catch(() => ({}))) as {
            code?: string;
            message?: string;
          };
          if (error.code === "FILE_TOO_LARGE") {
            throw new Error("Avatar must be under 15MB");
          }
          if (error.code === "INVALID_TYPE") {
            throw new Error("Avatar must be PNG, JPG, GIF, or WebP");
          }
          throw new Error(error.message ?? "Failed to upload avatar");
        }

        const body = (await response.json()) as {
          data: { agent: AgentProfile };
        };
        replaceAgentInStore(get, set, serverId, body.data.agent);
      },
      { rethrow: true },
    );
  },

  removeAgentAvatar: async (serverId, agentId) => {
    return withLoading(
      set,
      async () => {
        const body = await apiCall<{ data: { agent: AgentProfile } }>(
          api.api.v1.servers[":serverId"].agents[":userId"].avatar.$delete({
            param: { serverId, userId: agentId },
          }),
          "Failed to remove avatar",
        );
        replaceAgentInStore(get, set, serverId, body.data.agent);
      },
      { rethrow: true },
    );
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
