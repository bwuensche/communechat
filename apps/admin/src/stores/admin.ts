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
import { apiCall, withLoading } from "../lib/api-helpers";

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
  fetchActivityLogs: (
    page?: number,
    actionType?: string,
    dateFrom?: string,
    dateTo?: string,
  ) => Promise<void>;

  // UI state
  setUserSearchQuery: (query: string) => void;
  setUserFilters: (filters: AdminState["userFilters"]) => void;
  setUserPage: (page: number) => void;
  setActivityPage: (page: number) => void;
}

// Module-level AbortController for activity log fetches — cancels in-flight
// requests when a new fetch is triggered (pagination, filter changes).
let activityAbortController: AbortController | null = null;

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
    await withLoading(
      set,
      async () => {
        const data = await apiCall<PlatformStats>(
          api.api.v1.admin.stats.$get(),
          "Failed to fetch stats",
        );
        set({ stats: data });
      },
      { loadingKey: "statsLoading", errorKey: "statsError" },
    );
  },

  searchUsers: async (query = "", filters = {}, page = 0) => {
    set({ userPage: page });
    await withLoading(
      set,
      async () => {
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

        const data = await apiCall<{
          users: UserWithActivity[];
          total: number;
          hasMore: boolean;
        }>(
          api.api.v1.admin.users.$get({ query: queryParams }),
          "Failed to fetch users",
        );
        set({
          users: data.users,
          usersTotal: data.total,
        });
      },
      { loadingKey: "usersLoading", errorKey: "usersError" },
    );
  },

  suspendUser: async (userId: string, reason: string, expiresAt?: Date) => {
    try {
      await apiCall<unknown>(
        api.api.v1.admin.users[":id"].suspend.$patch({
          param: { id: userId },
          json: {
            reason,
            ...(expiresAt && { expiresAt: expiresAt.toISOString() }),
          },
        }),
        "Failed to suspend user",
      );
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
      await apiCall<unknown>(
        api.api.v1.admin.users[":id"].unsuspend.$patch({
          param: { id: userId },
        }),
        "Failed to unsuspend user",
      );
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
      await apiCall<unknown>(
        api.api.v1.admin.users[":id"]["force-reset"].$post({
          param: { id: userId },
          json: {},
        }),
        "Failed to force password reset",
      );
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
      await apiCall<unknown>(
        api.api.v1.admin.users.$post({
          json: {
            email,
            username,
            password,
            grantGlobalAdmin: grantAdmin,
          },
        }),
        "Failed to create user",
      );
      const state = get();
      await state.searchUsers(state.userSearchQuery, state.userFilters, 0);
    } catch (error) {
      set({ usersError: String(error) });
      throw error;
    }
  },

  grantAdmin: async (userId: string) => {
    try {
      await apiCall<unknown>(
        api.api.v1.admin.users[":id"]["grant-admin"].$post({
          param: { id: userId },
        }),
        "Failed to grant admin",
      );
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
      await apiCall<unknown>(
        api.api.v1.admin.users[":id"]["revoke-admin"].$delete({
          param: { id: userId },
        }),
        "Failed to revoke admin",
      );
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
    await withLoading(
      set,
      async () => {
        const data = await apiCall<{
          servers: ServerSummary[];
          total: number;
          hasMore: boolean;
        }>(
          api.api.v1.admin.servers.$get({
            query: {
              limit: "50",
              offset: String(page * 50),
            },
          }),
          "Failed to fetch servers",
        );
        set({
          servers: data.servers,
          serversTotal: data.total,
        });
      },
      { loadingKey: "serversLoading", errorKey: "serversError" },
    );
  },

  fetchActivityLogs: async (
    page = 0,
    actionType?: string,
    dateFrom?: string,
    dateTo?: string,
  ) => {
    // Abort any in-flight request before starting a new one
    if (activityAbortController) {
      activityAbortController.abort();
    }
    activityAbortController = new AbortController();
    const currentController = activityAbortController;

    set({ activityPage: page });
    await withLoading(
      set,
      async () => {
        const queryParams: Record<string, string> = {
          limit: String(get().activityPageSize),
          offset: String(page * get().activityPageSize),
        };
        if (actionType) queryParams.actionType = actionType;
        if (dateFrom) queryParams.dateFrom = dateFrom;
        if (dateTo) queryParams.dateTo = dateTo;

        const data = await apiCall<{
          logs: GlobalActivityLog[];
          total: number;
          hasMore: boolean;
        }>(
          api.api.v1.admin.activity.$get({ query: queryParams }),
          "Failed to fetch activity logs",
        );

        // Discard results if a newer request has already been initiated
        if (currentController.signal.aborted) return;

        set({
          activityLogs: data.logs,
          activityTotal: data.total,
        });
      },
      { loadingKey: "activityLoading", errorKey: "activityError" },
    );
  },

  // UI state setters
  setUserSearchQuery: (query) => set({ userSearchQuery: query }),
  setUserFilters: (filters) => set({ userFilters: filters }),
  setUserPage: (page) => set({ userPage: page }),
  setActivityPage: (page) => set({ activityPage: page }),
}));
