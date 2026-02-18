// Server state management with Zustand

import { create } from "zustand";
import type { Server, Member, Channel } from "@commune/types";
import type { SerializedRole } from "./roles";
import {
  getCsrfToken,
  CSRF_HEADER_NAME,
  handleIfRateLimited,
} from "../lib/api";
import { useChannelStore } from "./channels";

const API_BASE = "/api/v1";

// ServerDetails uses SerializedRole because the API returns permissions as strings
// (BigInt cannot be serialized to JSON directly)
interface ServerDetails {
  member: Member;
  channels: Channel[];
  roles: SerializedRole[];
}

// Invite details for server preview
interface InviteDetails {
  server: {
    id: string;
    name: string;
    iconUrl: string | null;
    description: string | null;
    memberCount: number;
  };
  invite: {
    code: string;
    expiresAt: string | null;
  };
}

interface ServerState {
  // State
  servers: Server[];
  currentServer: Server | null;
  currentServerDetails: ServerDetails | null;
  loading: boolean;
  error: string | null;

  // Invite preview state
  inviteDetails: InviteDetails | null;
  inviteLoading: boolean;
  inviteError: string | null;

  // Actions
  fetchServers: () => Promise<void>;
  createServer: (
    name: string,
    description?: string,
    iconFile?: File,
  ) => Promise<Server>;
  selectServer: (serverId: string) => Promise<void>;
  updateServer: (
    serverId: string,
    updates: { name?: string; description?: string; iconFile?: File },
  ) => Promise<void>;
  deleteServer: (serverId: string) => Promise<void>;
  leaveServer: (serverId: string) => Promise<void>;
  createInvite: (
    serverId: string,
    maxUses?: number,
    expiresIn?: number,
  ) => Promise<{ code: string; url: string; expiresAt: string | null }>;
  joinViaInvite: (code: string) => Promise<Server>;
  getInviteDetails: (code: string) => Promise<void>;
  clearInviteDetails: () => void;
  clearError: () => void;
  reset: () => void;
}

export const useServerStore = create<ServerState>((set) => ({
  servers: [],
  currentServer: null,
  currentServerDetails: null,
  loading: false,
  error: null,

  // Invite preview state
  inviteDetails: null,
  inviteLoading: false,
  inviteError: null,

  fetchServers: async () => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers`, {
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch servers");
      }

      const data = await response.json();
      set({ servers: data.servers, loading: false });
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
    }
  },

  createServer: async (name, description, iconFile) => {
    set({ loading: true, error: null });
    try {
      const formData = new FormData();
      formData.append("name", name);
      if (description) formData.append("description", description);
      if (iconFile) formData.append("icon", iconFile);

      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        body: formData,
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to create server");
      }

      const data = await response.json();
      set((state) => ({
        servers: [...state.servers, data.server],
        loading: false,
      }));

      return data.server;
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  selectServer: async (serverId) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}`, {
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch server details");
      }

      const data = await response.json();

      // Find first text channel to auto-select
      const firstTextChannel = (data.channels as Channel[]).find(
        (ch) => ch.type === "text",
      );

      set({
        currentServer: data.server,
        currentServerDetails: {
          member: data.member,
          channels: data.channels,
          roles: data.roles,
        },
        loading: false,
      });

      // Auto-select first text channel via channels store
      // Use setCurrentChannel to directly set the channel object, avoiding
      // race condition where selectChannel would look up the ID in the old
      // server's channels (which haven't been replaced yet)
      if (firstTextChannel) {
        const { setCurrentChannel } = useChannelStore.getState();
        setCurrentChannel(firstTextChannel);
      }
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
    }
  },

  updateServer: async (serverId, updates) => {
    set({ loading: true, error: null });
    try {
      const formData = new FormData();
      if (updates.name) formData.append("name", updates.name);
      if (updates.description !== undefined)
        formData.append("description", updates.description);
      if (updates.iconFile) formData.append("icon", updates.iconFile);

      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers/${serverId}`, {
        method: "PATCH",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        body: formData,
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to update server");
      }

      const data = await response.json();
      set((state) => ({
        servers: state.servers.map((s) =>
          s.id === serverId ? data.server : s,
        ),
        currentServer:
          state.currentServer?.id === serverId
            ? data.server
            : state.currentServer,
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  deleteServer: async (serverId) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers/${serverId}`, {
        method: "DELETE",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to delete server");
      }

      set((state) => ({
        servers: state.servers.filter((s) => s.id !== serverId),
        currentServer:
          state.currentServer?.id === serverId ? null : state.currentServer,
        currentServerDetails:
          state.currentServer?.id === serverId
            ? null
            : state.currentServerDetails,
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  leaveServer: async (serverId) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/members/@me`,
        {
          method: "DELETE",
          credentials: "include",
          headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to leave server");
      }

      set((state) => ({
        servers: state.servers.filter((s) => s.id !== serverId),
        currentServer:
          state.currentServer?.id === serverId ? null : state.currentServer,
        currentServerDetails:
          state.currentServer?.id === serverId
            ? null
            : state.currentServerDetails,
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  createInvite: async (serverId, maxUses, expiresIn) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers/${serverId}/invites`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ maxUses, expiresIn }),
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to create invite");
      }

      const data = await response.json();
      set({ loading: false });
      return data;
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  joinViaInvite: async (code) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/invites/${code}/join`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to join server");
      }

      const data = await response.json();
      set((state) => ({
        servers: [...state.servers, data.server],
        loading: false,
      }));

      return data.server;
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  getInviteDetails: async (code) => {
    set({ inviteLoading: true, inviteError: null });
    try {
      const response = await fetch(`${API_BASE}/invites/${code}`, {
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Invalid invite");
      }

      const data = await response.json();
      set({ inviteDetails: data, inviteLoading: false });
    } catch (error) {
      set({ inviteError: (error as Error).message, inviteLoading: false });
    }
  },

  clearInviteDetails: () =>
    set({ inviteDetails: null, inviteError: null, inviteLoading: false }),

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      servers: [],
      currentServer: null,
      currentServerDetails: null,
      loading: false,
      error: null,
      inviteDetails: null,
      inviteLoading: false,
      inviteError: null,
    }),
}));
