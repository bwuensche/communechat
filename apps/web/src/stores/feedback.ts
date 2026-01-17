// F031: Feedback Store
// State management for bug report and feature request modal

import { create } from 'zustand';
import type {
  FeedbackType,
  BugSeverity,
  FeedbackSystemInfo,
  FeedbackReport,
  FeedbackReportListItem,
} from '@commune/types/feedback';

interface FeedbackState {
  // Modal state
  isModalOpen: boolean;
  modalType: FeedbackType | null;
  submitting: boolean;
  submitError: string | null;
  submitSuccess: boolean;

  // User's own reports
  myReports: FeedbackReportListItem[];
  myReportsLoading: boolean;
  myReportsError: string | null;
  myReportsTotal: number;

  // Actions
  openModal: (type?: FeedbackType) => void;
  closeModal: () => void;
  setModalType: (type: FeedbackType) => void;
  submitBugReport: (data: BugReportData) => Promise<void>;
  submitFeatureRequest: (data: FeatureRequestData) => Promise<void>;
  fetchMyReports: (limit?: number, offset?: number) => Promise<void>;
  clearSubmitState: () => void;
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

const API_BASE = '/api/v1/feedback';

// Helper function to get auth headers
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('accessToken');
  return token
    ? {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      }
    : { 'Content-Type': 'application/json' };
}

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

  myReports: [],
  myReportsLoading: false,
  myReportsError: null,
  myReportsTotal: 0,

  // Actions
  openModal: (type) => {
    set({
      isModalOpen: true,
      modalType: type ?? 'bug',
      submitError: null,
      submitSuccess: false,
    });
  },

  closeModal: () => {
    set({
      isModalOpen: false,
      modalType: null,
      submitError: null,
      submitSuccess: false,
    });
  },

  setModalType: (type) => {
    set({ modalType: type, submitError: null });
  },

  clearSubmitState: () => {
    set({ submitError: null, submitSuccess: false });
  },

  submitBugReport: async (data) => {
    set({ submitting: true, submitError: null, submitSuccess: false });
    try {
      const systemInfo = captureSystemInfo();
      const res = await fetch(API_BASE, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          type: 'bug',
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
        const error = await res.json();
        throw new Error(error.message || 'Failed to submit bug report');
      }

      set({ submitting: false, submitSuccess: true });
    } catch (error) {
      set({
        submitting: false,
        submitError: error instanceof Error ? error.message : 'Failed to submit',
      });
      throw error;
    }
  },

  submitFeatureRequest: async (data) => {
    set({ submitting: true, submitError: null, submitSuccess: false });
    try {
      const systemInfo = captureSystemInfo();
      const res = await fetch(API_BASE, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          type: 'feature',
          title: data.title,
          description: data.description,
          useCase: data.useCase,
          prioritySuggestion: data.prioritySuggestion,
          systemInfo,
        }),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || 'Failed to submit feature request');
      }

      set({ submitting: false, submitSuccess: true });
    } catch (error) {
      set({
        submitting: false,
        submitError: error instanceof Error ? error.message : 'Failed to submit',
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
        headers: getAuthHeaders(),
      });

      if (!res.ok) {
        throw new Error('Failed to fetch reports');
      }

      const data = await res.json();
      set({
        myReports: data.reports,
        myReportsTotal: data.total,
        myReportsLoading: false,
      });
    } catch (error) {
      set({
        myReportsError: error instanceof Error ? error.message : 'Failed to fetch',
        myReportsLoading: false,
      });
    }
  },
}));
