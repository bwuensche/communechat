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
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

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

const API_BASE = "/api/v1/admin/feedback";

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
    set({ reportsLoading: true, reportsError: null });

    try {
      const params = new URLSearchParams({
        limit: String(state.pageSize),
        offset: String(state.page * state.pageSize),
        sortBy: state.sortBy,
        sortOrder: state.sortOrder,
      });

      if (state.typeFilter) params.set("type", state.typeFilter);
      if (state.statusFilter) params.set("status", state.statusFilter);
      if (state.severityFilter) params.set("severity", state.severityFilter);
      if (state.assigneeFilter) params.set("assigneeId", state.assigneeFilter);
      if (state.searchQuery) params.set("search", state.searchQuery);

      const res = await fetch(`${API_BASE}?${params}`, {
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      set({
        reports: data.reports,
        reportsTotal: data.total,
        reportsLoading: false,
      });
    } catch (error) {
      set({
        reportsError:
          error instanceof Error ? error.message : "Failed to fetch reports",
        reportsLoading: false,
      });
    }
  },

  fetchReport: async (id: string) => {
    set({ selectedReportLoading: true, selectedReportError: null });

    try {
      const res = await fetch(`${API_BASE}/${id}`, {
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      set({
        selectedReport: data,
        selectedReportLoading: false,
      });
    } catch (error) {
      set({
        selectedReportError:
          error instanceof Error ? error.message : "Failed to fetch report",
        selectedReportLoading: false,
      });
    }
  },

  fetchStats: async () => {
    set({ statsLoading: true, statsError: null });

    try {
      const res = await fetch(`${API_BASE}/stats`, {
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      set({
        stats: data,
        statsLoading: false,
      });
    } catch (error) {
      set({
        statsError:
          error instanceof Error ? error.message : "Failed to fetch stats",
        statsLoading: false,
      });
    }
  },

  fetchAssignees: async () => {
    set({ assigneesLoading: true });

    try {
      const res = await fetch(`${API_BASE}/assignees`, {
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      set({
        assignees: data.assignees,
        assigneesLoading: false,
      });
    } catch (error) {
      set({ assigneesLoading: false });
    }
  },

  updateReport: async (id: string, data: UpdateReportData) => {
    set({ updating: true, updateError: null });

    try {
      const csrfToken = getCsrfToken();
      const res = await fetch(`${API_BASE}/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || "Failed to update report");
      }

      const updated = await res.json();

      // Update in the reports list
      set((state) => ({
        reports: state.reports.map((r) =>
          r.id === id ? { ...r, ...updated } : r,
        ),
        selectedReport:
          state.selectedReport?.id === id
            ? { ...state.selectedReport, ...updated }
            : state.selectedReport,
        updating: false,
      }));

      // Refresh stats
      get().fetchStats();
    } catch (error) {
      set({
        updateError:
          error instanceof Error ? error.message : "Failed to update",
        updating: false,
      });
      throw error;
    }
  },

  deleteReport: async (id: string) => {
    set({ updating: true, updateError: null });

    try {
      const csrfToken = getCsrfToken();
      const res = await fetch(`${API_BASE}/${id}`, {
        method: "DELETE",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || "Failed to delete report");
      }

      // Remove from the reports list
      set((state) => ({
        reports: state.reports.filter((r) => r.id !== id),
        reportsTotal: state.reportsTotal - 1,
        selectedReport:
          state.selectedReport?.id === id ? null : state.selectedReport,
        updating: false,
      }));

      // Refresh stats
      get().fetchStats();
    } catch (error) {
      set({
        updateError:
          error instanceof Error ? error.message : "Failed to delete",
        updating: false,
      });
      throw error;
    }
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
