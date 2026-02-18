// F031: Feedback Store
// State management for bug report and feature request modal

import { create } from "zustand";
import type {
  FeedbackType,
  BugSeverity,
  FeedbackSystemInfo,
  FeedbackReport,
  FeedbackReportListItem,
  FeedbackAttachment,
} from "@commune/types/feedback";
import {
  MAX_ATTACHMENTS_PER_REPORT,
  MAX_ATTACHMENT_SIZE,
  ALLOWED_ATTACHMENT_TYPES,
} from "@commune/types/feedback";
import {
  getCsrfToken,
  CSRF_HEADER_NAME,
  handleIfRateLimited,
  RateLimitError,
} from "../lib/api";

interface FeedbackState {
  // Modal state
  isModalOpen: boolean;
  modalType: FeedbackType | null;
  submitting: boolean;
  submitError: string | null;
  submitSuccess: boolean;

  // Staged files for upload
  stagedFiles: File[];
  uploadingFiles: boolean;
  uploadErrors: string[];

  // Last submitted report (for uploading attachments)
  lastSubmittedReportId: string | null;

  // User's own reports
  myReports: FeedbackReportListItem[];
  myReportsLoading: boolean;
  myReportsError: string | null;
  myReportsTotal: number;

  // Actions
  openModal: (type?: FeedbackType) => void;
  closeModal: () => void;
  setModalType: (type: FeedbackType) => void;
  submitBugReport: (data: BugReportData) => Promise<string | null>;
  submitFeatureRequest: (data: FeatureRequestData) => Promise<string | null>;
  fetchMyReports: (limit?: number, offset?: number) => Promise<void>;
  clearSubmitState: () => void;

  // File attachment actions
  addStagedFiles: (files: File[]) => { added: File[]; errors: string[] };
  removeStagedFile: (index: number) => void;
  clearStagedFiles: () => void;
  uploadAttachmentsToReport: (reportId: string) => Promise<void>;
}

interface BugReportData {
  title: string;
  description: string;
  severity: BugSeverity;
  stepsToReproduce?: string;
  expectedBehavior?: string;
  actualBehavior?: string;
}

interface FeatureRequestData {
  title: string;
  description: string;
  useCase?: string;
  prioritySuggestion?: BugSeverity;
}

const API_BASE = "/api/v1/feedback";

// Capture system info automatically
function captureSystemInfo(): FeedbackSystemInfo {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    screenWidth: window.innerWidth,
    screenHeight: window.innerHeight,
    currentUrl: window.location.href,
    timestamp: new Date().toISOString(),
  };
}

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  // Initial state
  isModalOpen: false,
  modalType: null,
  submitting: false,
  submitError: null,
  submitSuccess: false,

  stagedFiles: [],
  uploadingFiles: false,
  uploadErrors: [],
  lastSubmittedReportId: null,

  myReports: [],
  myReportsLoading: false,
  myReportsError: null,
  myReportsTotal: 0,

  // Actions
  openModal: (type) => {
    set({
      isModalOpen: true,
      modalType: type ?? "bug",
      submitError: null,
      submitSuccess: false,
      stagedFiles: [],
      uploadErrors: [],
      lastSubmittedReportId: null,
    });
  },

  closeModal: () => {
    set({
      isModalOpen: false,
      modalType: null,
      submitError: null,
      submitSuccess: false,
      stagedFiles: [],
      uploadErrors: [],
      lastSubmittedReportId: null,
    });
  },

  setModalType: (type) => {
    set({ modalType: type, submitError: null });
  },

  clearSubmitState: () => {
    set({ submitError: null, submitSuccess: false });
  },

  // File attachment actions
  addStagedFiles: (files) => {
    const { stagedFiles } = get();
    const added: File[] = [];
    const errors: string[] = [];

    const remainingSlots = MAX_ATTACHMENTS_PER_REPORT - stagedFiles.length;
    if (remainingSlots <= 0) {
      errors.push(`Maximum ${MAX_ATTACHMENTS_PER_REPORT} files allowed`);
      return { added, errors };
    }

    for (const file of files.slice(0, remainingSlots)) {
      if (file.size > MAX_ATTACHMENT_SIZE) {
        errors.push(`${file.name}: File too large (max 5MB)`);
        continue;
      }
      if (!ALLOWED_ATTACHMENT_TYPES.includes(file.type)) {
        errors.push(`${file.name}: Unsupported file type`);
        continue;
      }
      added.push(file);
    }

    if (files.length > remainingSlots) {
      errors.push(`Only ${remainingSlots} more files can be added`);
    }

    if (added.length > 0) {
      set({ stagedFiles: [...stagedFiles, ...added] });
    }
    if (errors.length > 0) {
      set({ uploadErrors: errors });
    }

    return { added, errors };
  },

  removeStagedFile: (index) => {
    const { stagedFiles } = get();
    set({
      stagedFiles: stagedFiles.filter((_, i) => i !== index),
      uploadErrors: [],
    });
  },

  clearStagedFiles: () => {
    set({ stagedFiles: [], uploadErrors: [] });
  },

  uploadAttachmentsToReport: async (reportId) => {
    const { stagedFiles } = get();
    if (stagedFiles.length === 0) return;

    set({ uploadingFiles: true, uploadErrors: [] });
    const errors: string[] = [];
    const csrfToken = getCsrfToken();

    for (const file of stagedFiles) {
      try {
        const formData = new FormData();
        formData.append("file", file);

        const res = await fetch(`${API_BASE}/${reportId}/attachments`, {
          method: "POST",
          headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {},
          credentials: "include",
          body: formData,
        });

        if (!res.ok) {
          const error = await res.json();
          errors.push(`${file.name}: ${error.message || "Upload failed"}`);
        }
      } catch {
        errors.push(`${file.name}: Upload failed`);
      }
    }

    set({
      uploadingFiles: false,
      uploadErrors: errors,
      stagedFiles: [],
    });
  },

  submitBugReport: async (data) => {
    set({ submitting: true, submitError: null, submitSuccess: false });
    try {
      const systemInfo = captureSystemInfo();
      const csrfToken = getCsrfToken();
      const res = await fetch(API_BASE, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({
          type: "bug",
          title: data.title,
          description: data.description,
          severity: data.severity,
          stepsToReproduce: data.stepsToReproduce,
          expectedBehavior: data.expectedBehavior,
          actualBehavior: data.actualBehavior,
          systemInfo,
        }),
      });

      if (!res.ok) {
        await handleIfRateLimited(res);
        const error = await res.json();
        throw new Error(error.message || "Failed to submit bug report");
      }

      const report = await res.json();
      const reportId = report.id;

      // Upload any staged files
      const { stagedFiles, uploadAttachmentsToReport } = get();
      if (stagedFiles.length > 0) {
        await uploadAttachmentsToReport(reportId);
      }

      set({
        submitting: false,
        submitSuccess: true,
        lastSubmittedReportId: reportId,
      });
      return reportId;
    } catch (error) {
      // Rate limit errors show a toast — don't also set inline error
      if (error instanceof RateLimitError) {
        set({ submitting: false });
        return null;
      }
      set({
        submitting: false,
        submitError:
          error instanceof Error ? error.message : "Failed to submit",
      });
      throw error;
    }
  },

  submitFeatureRequest: async (data) => {
    set({ submitting: true, submitError: null, submitSuccess: false });
    try {
      const systemInfo = captureSystemInfo();
      const csrfToken = getCsrfToken();
      const res = await fetch(API_BASE, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({
          type: "feature",
          title: data.title,
          description: data.description,
          useCase: data.useCase,
          prioritySuggestion: data.prioritySuggestion,
          systemInfo,
        }),
      });

      if (!res.ok) {
        await handleIfRateLimited(res);
        const error = await res.json();
        throw new Error(error.message || "Failed to submit feature request");
      }

      const report = await res.json();
      const reportId = report.id;

      // Upload any staged files
      const { stagedFiles, uploadAttachmentsToReport } = get();
      if (stagedFiles.length > 0) {
        await uploadAttachmentsToReport(reportId);
      }

      set({
        submitting: false,
        submitSuccess: true,
        lastSubmittedReportId: reportId,
      });
      return reportId;
    } catch (error) {
      // Rate limit errors show a toast — don't also set inline error
      if (error instanceof RateLimitError) {
        set({ submitting: false });
        return null;
      }
      set({
        submitting: false,
        submitError:
          error instanceof Error ? error.message : "Failed to submit",
      });
      throw error;
    }
  },

  fetchMyReports: async (limit = 20, offset = 0) => {
    set({ myReportsLoading: true, myReportsError: null });
    try {
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      const res = await fetch(`${API_BASE}/mine?${params}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error("Failed to fetch reports");
      }

      const data = await res.json();
      set({
        myReports: data.reports,
        myReportsTotal: data.total,
        myReportsLoading: false,
      });
    } catch (error) {
      set({
        myReportsError:
          error instanceof Error ? error.message : "Failed to fetch",
        myReportsLoading: false,
      });
    }
  },
}));
