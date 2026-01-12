// Server state management with Zustand

import { create } from 'zustand';
import type { Server, Member, Channel } from '@commune/types';
import type { SerializedRole } from './roles';

const API_BASE = '/api/v1';

// ServerDetails uses SerializedRole because the API returns permissions as strings
// (BigInt cannot be serialized to JSON directly)
interface ServerDetails {
  member: Member;
  channels: Channel[];
  roles: SerializedRole[];
}

interface ServerState {
  // State
  servers: Server[];
  currentServer: Server | null;
  currentServerDetails: ServerDetails | null;
  loading: boolean;
  error: string | null;

  // Actions
  fetchServers: () => Promise<void>;
  createServer: (
    name: string,
    description?: string,
    iconFile?: File
  ) => Promise<Server>;
  selectServer: (serverId: string) => Promise<void>;
  updateServer: (
    serverId: string,
    updates: { name?: string; description?: string; iconFile?: File }
  ) => Promise<void>;
  deleteServer: (serverId: string) => Promise<void>;
  leaveServer: (serverId: string) => Promise<void>;
  createInvite: (
    serverId: string,
    maxUses?: number,
    expiresIn?: number
  ) => Promise<{ code: string; url: string; expiresAt: string | null }>;
  joinViaInvite: (code: string) => Promise<Server>;
  clearError: () => void;
  reset: () => void;
}

function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('accessToken');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const useServerStore = create<ServerState>((set, get) => ({
  servers: [],
  currentServer: null,
  currentServerDetails: null,
  loading: false,
  error: null,

  fetchServers: async () => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers`, {
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to fetch servers');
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
      formData.append('name', name);
      if (description) formData.append('description', description);
      if (iconFile) formData.append('icon', iconFile);

      const response = await fetch(`${API_BASE}/servers`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create server');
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
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to fetch server details');
      }

      const data = await response.json();
      set({
        currentServer: data.server,
        currentServerDetails: {
          member: data.member,
          channels: data.channels,
          roles: data.roles,
        },
        loading: false,
      });
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
    }
  },

  updateServer: async (serverId, updates) => {
    set({ loading: true, error: null });
    try {
      const formData = new FormData();
      if (updates.name) formData.append('name', updates.name);
      if (updates.description !== undefined)
        formData.append('description', updates.description);
      if (updates.iconFile) formData.append('icon', updates.iconFile);

      const response = await fetch(`${API_BASE}/servers/${serverId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update server');
      }

      const data = await response.json();
      set((state) => ({
        servers: state.servers.map((s) =>
          s.id === serverId ? data.server : s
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
      const response = await fetch(`${API_BASE}/servers/${serverId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete server');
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
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/members/@me`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to leave server');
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
      const response = await fetch(`${API_BASE}/servers/${serverId}/invites`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ maxUses, expiresIn }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create invite');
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
      const response = await fetch(`${API_BASE}/invites/${code}/join`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to join server');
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

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      servers: [],
      currentServer: null,
      currentServerDetails: null,
      loading: false,
      error: null,
    }),
}));
