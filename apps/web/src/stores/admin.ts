// F020: Global Admin Store
// State management for admin dashboard

import { create } from "zustand";
import type {
  PlatformStats,
  UserWithActivity,
  ServerSummary,
  GlobalActivityLog,
} from "@commune/types/admin";
import { api } from "../lib/rpc";

interface AdminState {
  // Platform stats
  stats: PlatformStats | null;
  statsLoading: boolean;
  statsError: string | null;

  // User management
  users: UserWithActivity[];
  usersTotal: number;
  usersLoading: boolean;
  usersError: string | null;
  userSearchQuery: string;
  userFilters: {
    verified?: boolean;
    suspended?: boolean;
    admin?: boolean;
  };

  // Server management
  servers: ServerSummary[];
  serversTotal: number;
  serversLoading: boolean;
  serversError: string | null;

  // Activity logs
  activityLogs: GlobalActivityLog[];
  activityTotal: number;
  activityLoading: boolean;
  activityError: string | null;

  // Pagination
  userPage: number;
  userPageSize: number;
  activityPage: number;
  activityPageSize: number;

  // Actions
  fetchStats: () => Promise<void>;
  searchUsers: (
    query: string,
    filters?: AdminState["userFilters"],
    page?: number,
  ) => Promise<void>;
  suspendUser: (
    userId: string,
    reason: string,
    expiresAt?: Date,
  ) => Promise<void>;
  unsuspendUser: (userId: string) => Promise<void>;
  forcePasswordReset: (userId: string) => Promise<void>;
  createUser: (
    email: string,
    username: string,
    password: string,
    grantAdmin?: boolean,
  ) => Promise<void>;
  grantAdmin: (userId: string) => Promise<void>;
  revokeAdmin: (userId: string) => Promise<void>;
  fetchServers: (page?: number) => Promise<void>;
  fetchActivityLogs: (page?: number, actionType?: string) => Promise<void>;

  // UI state
  setUserSearchQuery: (query: string) => void;
  setUserFilters: (filters: AdminState["userFilters"]) => void;
  setUserPage: (page: number) => void;
  setActivityPage: (page: number) => void;
}

export const useAdminStore = create<AdminState>((set, get) => ({
  // Initial state
  stats: null,
  statsLoading: false,
  statsError: null,

  users: [],
  usersTotal: 0,
  usersLoading: false,
  usersError: null,
  userSearchQuery: "",
  userFilters: {},

  servers: [],
  serversTotal: 0,
  serversLoading: false,
  serversError: null,

  activityLogs: [],
  activityTotal: 0,
  activityLoading: false,
  activityError: null,

  userPage: 0,
  userPageSize: 20,
  activityPage: 0,
  activityPageSize: 50,

  // Actions
  fetchStats: async () => {
    set({ statsLoading: true, statsError: null });
    try {
      const res = await api.api.v1.admin.stats.$get();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      set({ stats: data, statsLoading: false });
    } catch (error) {
      set({ statsError: String(error), statsLoading: false });
    }
  },

  searchUsers: async (query = "", filters = {}, page = 0) => {
    set({ usersLoading: true, usersError: null, userPage: page });
    try {
      const queryParams: Record<string, string> = {
        limit: String(get().userPageSize),
        offset: String(page * get().userPageSize),
      };
      if (query) queryParams.search = query;
      if (filters.verified !== undefined)
        queryParams.verified = String(filters.verified);
      if (filters.suspended !== undefined)
        queryParams.suspended = String(filters.suspended);
      if (filters.admin !== undefined)
        queryParams.admin = String(filters.admin);

      const res = await api.api.v1.admin.users.$get({ query: queryParams });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as unknown as {
        users: UserWithActivity[];
        total: number;
        hasMore: boolean;
      };
      set({
        users: data.users,
        usersTotal: data.total,
        usersLoading: false,
      });
    } catch (error) {
      set({ usersError: String(error), usersLoading: false });
    }
  },

  suspendUser: async (userId: string, reason: string, expiresAt?: Date) => {
    try {
      const res = await api.api.v1.admin.users[":id"].suspend.$patch({
        param: { id: userId },
        json: {
          reason,
          ...(expiresAt && { expiresAt: expiresAt.toISOString() }),
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Refresh user list
      const state = get();
      await state.searchUsers(
        state.userSearchQuery,
        state.userFilters,
        state.userPage,
      );
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  unsuspendUser: async (userId: string) => {
    try {
      const res = await api.api.v1.admin.users[":id"].unsuspend.$patch({
        param: { id: userId },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Refresh user list
      const state = get();
      await state.searchUsers(
        state.userSearchQuery,
        state.userFilters,
        state.userPage,
      );
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  forcePasswordReset: async (userId: string) => {
    try {
      const res = await api.api.v1.admin.users[":id"]["force-reset"].$post({
        param: { id: userId },
        json: {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Refresh user list
      const state = get();
      await state.searchUsers(
        state.userSearchQuery,
        state.userFilters,
        state.userPage,
      );
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  createUser: async (
    email: string,
    username: string,
    password: string,
    grantAdmin = false,
  ) => {
    try {
      const res = await api.api.v1.admin.users.$post({
        json: {
          email,
          username,
          password,
          grantGlobalAdmin: grantAdmin,
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Refresh user list
      const state = get();
      await state.searchUsers(state.userSearchQuery, state.userFilters, 0);
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  grantAdmin: async (userId: string) => {
    try {
      const res = await api.api.v1.admin.users[":id"]["grant-admin"].$post({
        param: { id: userId },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Refresh user list
      const state = get();
      await state.searchUsers(
        state.userSearchQuery,
        state.userFilters,
        state.userPage,
      );
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  revokeAdmin: async (userId: string) => {
    try {
      const res = await api.api.v1.admin.users[":id"]["revoke-admin"].$delete({
        param: { id: userId },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Refresh user list
      const state = get();
      await state.searchUsers(
        state.userSearchQuery,
        state.userFilters,
        state.userPage,
      );
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  fetchServers: async (page = 0) => {
    set({ serversLoading: true, serversError: null });
    try {
      const res = await api.api.v1.admin.servers.$get({
        query: {
          limit: "50",
          offset: String(page * 50),
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as unknown as {
        servers: ServerSummary[];
        total: number;
        hasMore: boolean;
      };
      set({
        servers: data.servers,
        serversTotal: data.total,
        serversLoading: false,
      });
    } catch (error) {
      set({ serversError: String(error), serversLoading: false });
    }
  },

  fetchActivityLogs: async (page = 0, actionType?: string) => {
    set({ activityLoading: true, activityError: null, activityPage: page });
    try {
      const queryParams: Record<string, string> = {
        limit: String(get().activityPageSize),
        offset: String(page * get().activityPageSize),
      };
      if (actionType) queryParams.actionType = actionType;

      const res = await api.api.v1.admin.activity.$get({ query: queryParams });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as unknown as {
        logs: GlobalActivityLog[];
        total: number;
        hasMore: boolean;
      };
      set({
        activityLogs: data.logs,
        activityTotal: data.total,
        activityLoading: false,
      });
    } catch (error) {
      set({ activityError: String(error), activityLoading: false });
    }
  },

  // UI state setters
  setUserSearchQuery: (query) => set({ userSearchQuery: query }),
  setUserFilters: (filters) => set({ userFilters: filters }),
  setUserPage: (page) => set({ userPage: page }),
  setActivityPage: (page) => set({ activityPage: page }),
}));
