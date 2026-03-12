// Server state management with Zustand

import { create } from "zustand";
import type { Server, Member, Channel } from "@commune/types";
import type { SerializedRole } from "./roles";
import { apiCall, withLoading, formDataFetch } from "../lib/api-helpers";
import { api } from "../lib/rpc";

// Used only for FormData (multipart) requests that can't use the RPC client
const API_BASE = "/api/v1";
import { useChannelStore } from "./channels";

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

  fetchServers: () =>
    withLoading(set as any, async () => {
      const data = await apiCall<{ servers: Server[] }>(
        api.api.v1.servers.$get(),
        "Failed to fetch servers",
      );
      set({ servers: (data as any).servers });
    }),

  createServer: async (name, description, iconFile) =>
    withLoading(
      set as any,
      async () => {
        const formData = new FormData();
        formData.append("name", name);
        if (description) formData.append("description", description);
        if (iconFile) formData.append("icon", iconFile);

        const data = await formDataFetch<{ server: Server }>(
          `${API_BASE}/servers`,
          "POST",
          formData,
          "Failed to create server",
        );

        set((state) => ({
          servers: [...(state as ServerState).servers, data.server],
        }));

        return data.server;
      },
      { rethrow: true },
    ) as Promise<Server>,

  selectServer: (serverId) =>
    withLoading(set as any, async () => {
      const data = (await apiCall<{
        server: Server;
        member: Member;
        channels: Channel[];
        roles: SerializedRole[];
      }>(
        api.api.v1.servers[":id"].$get({ param: { id: serverId } }),
        "Failed to fetch server details",
      )) as unknown as {
        server: Server;
        member: Member;
        channels: Channel[];
        roles: SerializedRole[];
      };

      // Find first text channel to auto-select
      const firstTextChannel = data.channels.find((ch) => ch.type === "text");

      set({
        currentServer: data.server,
        currentServerDetails: {
          member: data.member,
          channels: data.channels,
          roles: data.roles,
        },
      });

      // Auto-select first text channel via channels store
      // Use setCurrentChannel to directly set the channel object, avoiding
      // race condition where selectChannel would look up the ID in the old
      // server's channels (which haven't been replaced yet)
      if (firstTextChannel) {
        const { setCurrentChannel } = useChannelStore.getState();
        setCurrentChannel(firstTextChannel);
      }
    }) as Promise<void>,

  updateServer: async (serverId, updates) =>
    withLoading(
      set as any,
      async () => {
        const formData = new FormData();
        if (updates.name) formData.append("name", updates.name);
        if (updates.description !== undefined)
          formData.append("description", updates.description);
        if (updates.iconFile) formData.append("icon", updates.iconFile);

        const data = await formDataFetch<{ server: Server }>(
          `${API_BASE}/servers/${serverId}`,
          "PATCH",
          formData,
          "Failed to update server",
        );

        set((state) => ({
          servers: (state as ServerState).servers.map((s) =>
            s.id === serverId ? data.server : s,
          ),
          currentServer:
            (state as ServerState).currentServer?.id === serverId
              ? data.server
              : (state as ServerState).currentServer,
        }));
      },
      { rethrow: true },
    ) as Promise<void>,

  deleteServer: (serverId) =>
    withLoading(
      set as any,
      async () => {
        await apiCall<Record<string, never>>(
          api.api.v1.servers[":id"].$delete({ param: { id: serverId } }),
          "Failed to delete server",
        );

        set((state) => ({
          servers: (state as ServerState).servers.filter(
            (s) => s.id !== serverId,
          ),
          currentServer:
            (state as ServerState).currentServer?.id === serverId
              ? null
              : (state as ServerState).currentServer,
          currentServerDetails:
            (state as ServerState).currentServer?.id === serverId
              ? null
              : (state as ServerState).currentServerDetails,
        }));
      },
      { rethrow: true },
    ) as Promise<void>,

  leaveServer: (serverId) =>
    withLoading(
      set as any,
      async () => {
        await apiCall<Record<string, never>>(
          api.api.v1.servers[":id"]["members"]["@me"].$delete({
            param: { id: serverId },
          }),
          "Failed to leave server",
        );

        set((state) => ({
          servers: (state as ServerState).servers.filter(
            (s) => s.id !== serverId,
          ),
          currentServer:
            (state as ServerState).currentServer?.id === serverId
              ? null
              : (state as ServerState).currentServer,
          currentServerDetails:
            (state as ServerState).currentServer?.id === serverId
              ? null
              : (state as ServerState).currentServerDetails,
        }));
      },
      { rethrow: true },
    ) as Promise<void>,

  createInvite: (serverId, maxUses, expiresIn) =>
    withLoading(
      set as any,
      async () => {
        const data = await apiCall<{
          code: string;
          url: string;
          expiresAt: string | null;
        }>(
          api.api.v1.servers[":id"].invites.$post({
            param: { id: serverId },
            json: { maxUses, expiresIn },
          }),
          "Failed to create invite",
        );
        return data;
      },
      { rethrow: true },
    ) as Promise<{ code: string; url: string; expiresAt: string | null }>,

  joinViaInvite: (code) =>
    withLoading(
      set as any,
      async () => {
        const data = (await apiCall<{ server: Server; member: Member }>(
          api.api.v1.invites[":code"].join.$post({ param: { code } }),
          "Failed to join server",
        )) as unknown as { server: Server; member: Member };

        set((state) => ({
          servers: [...(state as ServerState).servers, data.server],
        }));

        return data.server;
      },
      { rethrow: true },
    ) as Promise<Server>,

  getInviteDetails: (code) =>
    withLoading(
      set as any,
      async () => {
        const data = await apiCall<InviteDetails>(
          api.api.v1.invites[":code"].$get({ param: { code } }),
          "Invalid invite",
        );
        set({ inviteDetails: data });
      },
      { loadingKey: "inviteLoading", errorKey: "inviteError" },
    ) as Promise<void>,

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
