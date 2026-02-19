// Audit logs store (F017)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";

const API_BASE = "/api/v1";

// Actor info
export interface AuditActor {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

// Target info
export interface AuditTarget {
  id: string;
  name?: string;
  username?: string;
}

// Change data
export interface AuditChanges {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

// Audit log entry
export interface AuditLogEntry {
  id: string;
  serverId: string;
  actorId: string;
  actionType: string;
  targetType: string | null;
  targetId: string | null;
  changes: AuditChanges | null;
  reason: string | null;
  createdAt: string;
  actor: AuditActor;
  target?: AuditTarget;
}

// Filter options
export interface AuditFilters {
  actionType?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
}

interface AuditState {
  // Entries by server ID
  entries: Map<string, AuditLogEntry[]>;
  loading: Map<string, boolean>;
  hasMore: Map<string, boolean>;
  filters: Map<string, AuditFilters>;
  error: string | null;

  // Actions
  fetchAuditLogs: (serverId: string, filters?: AuditFilters) => Promise<void>;
  loadMore: (serverId: string) => Promise<void>;
  setFilters: (serverId: string, filters: AuditFilters) => void;
  clearFilters: (serverId: string) => void;

  // WebSocket handler
  handleAuditLogEntry: (data: {
    type: "audit:log_entry";
    serverId: string;
    entry: AuditLogEntry;
  }) => void;
}

export const useAuditStore = create<AuditState>((set, get) => ({
  entries: new Map(),
  loading: new Map(),
  hasMore: new Map(),
  filters: new Map(),
  error: null,

  fetchAuditLogs: async (serverId: string, filters?: AuditFilters) => {
    // Set loading state
    set((state) => {
      const newLoading = new Map(state.loading);
      newLoading.set(serverId, true);
      return { loading: newLoading, error: null };
    });

    try {
      // Build query params
      const params = new URLSearchParams();
      if (filters?.actionType) params.set("actionType", filters.actionType);
      if (filters?.actorId) params.set("actorId", filters.actorId);
      if (filters?.targetType) params.set("targetType", filters.targetType);
      if (filters?.targetId) params.set("targetId", filters.targetId);

      const queryString = params.toString();
      const url = `${API_BASE}/servers/${serverId}/audit-logs${queryString ? `?${queryString}` : ""}`;

      const response = await fetch(url, {
        headers: {
          "X-Auth-Token": localStorage.getItem("accessToken") || "",
        },
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch audit logs");
      }

      const data = await response.json();

      set((state) => {
        const newEntries = new Map(state.entries);
        const newLoading = new Map(state.loading);
        const newHasMore = new Map(state.hasMore);
        const newFilters = new Map(state.filters);

        newEntries.set(serverId, data.entries);
        newLoading.set(serverId, false);
        newHasMore.set(serverId, data.hasMore);
        if (filters) {
          newFilters.set(serverId, filters);
        }

        return {
          entries: newEntries,
          loading: newLoading,
          hasMore: newHasMore,
          filters: newFilters,
        };
      });
    } catch (error) {
      console.error("Failed to fetch audit logs:", error);
      set((state) => {
        const newLoading = new Map(state.loading);
        newLoading.set(serverId, false);
        return {
          loading: newLoading,
          error:
            error instanceof Error
              ? error.message
              : "Failed to fetch audit logs",
        };
      });
    }
  },

  loadMore: async (serverId: string) => {
    const state = get();
    const currentEntries = state.entries.get(serverId) || [];
    const hasMore = state.hasMore.get(serverId);
    const isLoading = state.loading.get(serverId);

    if (!hasMore || isLoading || currentEntries.length === 0) return;

    // Set loading state
    set((state) => {
      const newLoading = new Map(state.loading);
      newLoading.set(serverId, true);
      return { loading: newLoading };
    });

    try {
      // Get the last entry ID for cursor pagination
      const lastEntry = currentEntries[currentEntries.length - 1];
      if (!lastEntry) return; // No entries to load more from

      const filters = state.filters.get(serverId);

      // Build query params
      const params = new URLSearchParams();
      params.set("before", lastEntry.id);
      if (filters?.actionType) params.set("actionType", filters.actionType);
      if (filters?.actorId) params.set("actorId", filters.actorId);
      if (filters?.targetType) params.set("targetType", filters.targetType);
      if (filters?.targetId) params.set("targetId", filters.targetId);

      const url = `${API_BASE}/servers/${serverId}/audit-logs?${params.toString()}`;

      const response = await fetch(url, {
        headers: {
          "X-Auth-Token": localStorage.getItem("accessToken") || "",
        },
      });

      if (!response.ok) {
        throw new Error("Failed to load more audit logs");
      }

      const data = await response.json();

      set((state) => {
        const newEntries = new Map(state.entries);
        const newLoading = new Map(state.loading);
        const newHasMore = new Map(state.hasMore);

        const existing = newEntries.get(serverId) || [];
        newEntries.set(serverId, [...existing, ...data.entries]);
        newLoading.set(serverId, false);
        newHasMore.set(serverId, data.hasMore);

        return {
          entries: newEntries,
          loading: newLoading,
          hasMore: newHasMore,
        };
      });
    } catch (error) {
      console.error("Failed to load more audit logs:", error);
      set((state) => {
        const newLoading = new Map(state.loading);
        newLoading.set(serverId, false);
        return { loading: newLoading };
      });
    }
  },

  setFilters: (serverId: string, filters: AuditFilters) => {
    set((state) => {
      const newFilters = new Map(state.filters);
      newFilters.set(serverId, filters);
      return { filters: newFilters };
    });
    // Refetch with new filters
    get().fetchAuditLogs(serverId, filters);
  },

  clearFilters: (serverId: string) => {
    set((state) => {
      const newFilters = new Map(state.filters);
      newFilters.delete(serverId);
      return { filters: newFilters };
    });
    // Refetch without filters
    get().fetchAuditLogs(serverId);
  },

  handleAuditLogEntry: (data) => {
    set((state) => {
      const newEntries = new Map(state.entries);
      const existing = newEntries.get(data.serverId) || [];

      // Add new entry at the beginning (newest first)
      newEntries.set(data.serverId, [data.entry, ...existing]);

      return { entries: newEntries };
    });
  },
}));

// Action type labels for display
export const ACTION_TYPE_LABELS: Record<string, string> = {
  SERVER_UPDATE: "Server Updated",
  SERVER_DELETE: "Server Deleted",
  ROLE_CREATE: "Role Created",
  ROLE_UPDATE: "Role Updated",
  ROLE_DELETE: "Role Deleted",
  ROLES_REORDER: "Roles Reordered",
  MEMBER_JOIN: "Member Joined",
  MEMBER_LEAVE: "Member Left",
  MEMBER_KICK: "Member Kicked",
  MEMBER_BAN: "Member Banned",
  MEMBER_UNBAN: "Member Unbanned",
  MEMBER_ROLES_UPDATE: "Member Roles Updated",
  MEMBER_NICKNAME_UPDATE: "Nickname Changed",
  CHANNEL_CREATE: "Channel Created",
  CHANNEL_UPDATE: "Channel Updated",
  CHANNEL_DELETE: "Channel Deleted",
  CATEGORY_CREATE: "Category Created",
  CATEGORY_UPDATE: "Category Updated",
  CATEGORY_DELETE: "Category Deleted",
  MESSAGE_DELETE_MOD: "Message Deleted",
  MESSAGES_BULK_DELETE: "Messages Bulk Deleted",
  MESSAGE_PIN: "Message Pinned",
  MESSAGE_UNPIN: "Message Unpinned",
  INVITE_CREATE: "Invite Created",
  INVITE_DELETE: "Invite Deleted",
  PERMISSION_OVERRIDE_CREATE: "Permission Override Created",
  PERMISSION_OVERRIDE_UPDATE: "Permission Override Updated",
  PERMISSION_OVERRIDE_DELETE: "Permission Override Deleted",
};

// Setup WebSocket handlers
export function setupAuditHandlers(): void {
  const { addHandler } = useWebSocketStore.getState();

  // Register handler for audit log events
  addHandler("audit:log_entry", (data: unknown) => {
    useAuditStore
      .getState()
      .handleAuditLogEntry(
        data as Parameters<AuditState["handleAuditLogEntry"]>[0],
      );
  });
}
