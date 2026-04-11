// F031: Admin Feedback Store
// State management for admin feedback management dashboard

import { create } from "zustand";
import type {
  FeedbackType,
  FeedbackStatus,
  BugSeverity,
  FeedbackReportListItem,
  FeedbackReportWithDetails,
  FeedbackStats,
} from "@commune/types/feedback";
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";

interface Assignee {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

interface AdminFeedbackState {
  // Reports list
  reports: FeedbackReportListItem[];
  reportsTotal: number;
  reportsLoading: boolean;
  reportsError: string | null;

  // Filters
  typeFilter: FeedbackType | null;
  statusFilter: FeedbackStatus | null;
  severityFilter: BugSeverity | null;
  assigneeFilter: string | null;
  searchQuery: string;
  sortBy: "created_at" | "updated_at" | "status";
  sortOrder: "asc" | "desc";

  // Pagination
  page: number;
  pageSize: number;

  // Selected report detail
  selectedReport: FeedbackReportWithDetails | null;
  selectedReportLoading: boolean;
  selectedReportError: string | null;

  // Stats
  stats: FeedbackStats | null;
  statsLoading: boolean;
  statsError: string | null;

  // Assignees list
  assignees: Assignee[];
  assigneesLoading: boolean;

  // Update state
  updating: boolean;
  updateError: string | null;

  // Actions
  fetchReports: () => Promise<void>;
  fetchReport: (id: string) => Promise<void>;
  fetchStats: () => Promise<void>;
  fetchAssignees: () => Promise<void>;
  updateReport: (id: string, data: UpdateReportData) => Promise<void>;
  deleteReport: (id: string) => Promise<void>;

  // Filter setters
  setTypeFilter: (type: FeedbackType | null) => void;
  setStatusFilter: (status: FeedbackStatus | null) => void;
  setSeverityFilter: (severity: BugSeverity | null) => void;
  setAssigneeFilter: (assigneeId: string | null) => void;
  setSearchQuery: (query: string) => void;
  setSortBy: (sortBy: "created_at" | "updated_at" | "status") => void;
  setSortOrder: (order: "asc" | "desc") => void;
  setPage: (page: number) => void;

  // UI state
  clearSelectedReport: () => void;
  clearUpdateError: () => void;
}

interface UpdateReportData {
  status?: FeedbackStatus;
  assigneeId?: string | null;
  adminNotes?: string;
  resolution?: string;
}

export const useAdminFeedbackStore = create<AdminFeedbackState>((set, get) => ({
  // Initial state
  reports: [],
  reportsTotal: 0,
  reportsLoading: false,
  reportsError: null,

  typeFilter: null,
  statusFilter: null,
  severityFilter: null,
  assigneeFilter: null,
  searchQuery: "",
  sortBy: "created_at",
  sortOrder: "desc",

  page: 0,
  pageSize: 20,

  selectedReport: null,
  selectedReportLoading: false,
  selectedReportError: null,

  stats: null,
  statsLoading: false,
  statsError: null,

  assignees: [],
  assigneesLoading: false,

  updating: false,
  updateError: null,

  // Actions
  fetchReports: async () => {
    const state = get();
    const query: Record<string, string> = {
      limit: String(state.pageSize),
      offset: String(state.page * state.pageSize),
      sortBy: state.sortBy,
      sortOrder: state.sortOrder,
    };

    if (state.typeFilter) query.type = state.typeFilter;
    if (state.statusFilter) query.status = state.statusFilter;
    if (state.severityFilter) query.severity = state.severityFilter;
    if (state.assigneeFilter) query.assigneeId = state.assigneeFilter;
    if (state.searchQuery) query.search = state.searchQuery;

    await withLoading(
      set,
      async () => {
        const data = await apiCall<{
          reports: FeedbackReportListItem[];
          total: number;
          hasMore: boolean;
        }>(
          api.api.v1.admin.feedback.$get({ query }),
          "Failed to fetch reports",
        );
        set({ reports: data.reports, reportsTotal: data.total });
      },
      { loadingKey: "reportsLoading", errorKey: "reportsError" },
    );
  },

  fetchReport: async (id: string) => {
    await withLoading(
      set,
      async () => {
        const data = await apiCall<FeedbackReportWithDetails>(
          api.api.v1.admin.feedback[":id"].$get({ param: { id } }),
          "Failed to fetch report",
        );
        set({ selectedReport: data });
      },
      { loadingKey: "selectedReportLoading", errorKey: "selectedReportError" },
    );
  },

  fetchStats: async () => {
    await withLoading(
      set,
      async () => {
        const data = await apiCall<FeedbackStats>(
          api.api.v1.admin.feedback.stats.$get(),
          "Failed to fetch stats",
        );
        set({ stats: data });
      },
      { loadingKey: "statsLoading", errorKey: "statsError" },
    );
  },

  fetchAssignees: async () => {
    set({ assigneesLoading: true });
    try {
      const data = await apiCall<{ assignees: Assignee[] }>(
        api.api.v1.admin.feedback.assignees.$get(),
        "Failed to fetch assignees",
      );
      set({ assignees: data.assignees, assigneesLoading: false });
    } catch {
      set({ assigneesLoading: false });
    }
  },

  updateReport: async (id: string, data: UpdateReportData) => {
    await withLoading(
      set,
      async () => {
        const updated = await apiCall<
          Partial<FeedbackReportListItem & FeedbackReportWithDetails>
        >(
          api.api.v1.admin.feedback[":id"].$patch({
            param: { id },
            json: data,
          }) as unknown as Promise<Response>,
          "Failed to update report",
        );

        // Update in the reports list
        set((state) => ({
          reports: state.reports.map((r) =>
            r.id === id ? { ...r, ...updated } : r,
          ),
          selectedReport:
            state.selectedReport?.id === id
              ? { ...state.selectedReport, ...updated }
              : state.selectedReport,
        }));

        // Refresh stats
        get().fetchStats();
      },
      { loadingKey: "updating", errorKey: "updateError", rethrow: true },
    );
  },

  deleteReport: async (id: string) => {
    await withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.admin.feedback[":id"].$delete({
            param: { id },
          }) as unknown as Promise<Response>,
          "Failed to delete report",
        );

        // Remove from the reports list
        set((state) => ({
          reports: state.reports.filter((r) => r.id !== id),
          reportsTotal: state.reportsTotal - 1,
          selectedReport:
            state.selectedReport?.id === id ? null : state.selectedReport,
        }));

        // Refresh stats
        get().fetchStats();
      },
      { loadingKey: "updating", errorKey: "updateError", rethrow: true },
    );
  },

  // Filter setters - each resets to page 0 and re-fetches
  setTypeFilter: (type) => {
    set({ typeFilter: type, page: 0 });
    get().fetchReports();
  },

  setStatusFilter: (status) => {
    set({ statusFilter: status, page: 0 });
    get().fetchReports();
  },

  setSeverityFilter: (severity) => {
    set({ severityFilter: severity, page: 0 });
    get().fetchReports();
  },

  setAssigneeFilter: (assigneeId) => {
    set({ assigneeFilter: assigneeId, page: 0 });
    get().fetchReports();
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query, page: 0 });
    get().fetchReports();
  },

  setSortBy: (sortBy) => {
    set({ sortBy });
    get().fetchReports();
  },

  setSortOrder: (order) => {
    set({ sortOrder: order });
    get().fetchReports();
  },

  setPage: (page) => {
    set({ page });
    get().fetchReports();
  },

  // UI state
  clearSelectedReport: () => {
    set({ selectedReport: null, selectedReportError: null });
  },

  clearUpdateError: () => {
    set({ updateError: null });
  },
}));
