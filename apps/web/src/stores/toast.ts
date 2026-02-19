/**
 * Toast Notification Store
 * Zustand store for managing toast notifications
 */

import { create } from "zustand";

// ============================================================================
// Types
// ============================================================================

export type ToastType = "success" | "error" | "warning" | "info";

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number; // Auto-dismiss duration in ms (0 = never)
  action?: {
    label: string;
    onClick: () => void;
  };
  createdAt: number;
}

interface ToastState {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, "id" | "createdAt">) => string;
  removeToast: (id: string) => void;
  clearAll: () => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
}

// ============================================================================
// Constants
// ============================================================================

const DEFAULT_DURATIONS: Record<ToastType, number> = {
  success: 5000,
  error: 8000,
  warning: 6000,
  info: 5000,
};

// ============================================================================
// Store
// ============================================================================

let toastCounter = 0;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],

  addToast: (toast) => {
    const id = `toast-${++toastCounter}-${Date.now()}`;
    const duration = toast.duration ?? DEFAULT_DURATIONS[toast.type];

    set((state) => ({
      toasts: [
        ...state.toasts,
        {
          ...toast,
          id,
          duration,
          createdAt: Date.now(),
        },
      ],
    }));

    // Auto-remove after duration (if not 0)
    if (duration > 0) {
      setTimeout(() => {
        get().removeToast(id);
      }, duration);
    }

    return id;
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  clearAll: () => {
    set({ toasts: [] });
  },

  pauseToast: (_id) => {
    // Could implement pause/resume for progress bar
    // Left as placeholder for future enhancement
  },

  resumeToast: (_id) => {
    // Could implement pause/resume for progress bar
  },
}));

// ============================================================================
// Selectors
// ============================================================================

export const selectToasts = (state: ToastState) => state.toasts;
export const selectToastCount = (state: ToastState) => state.toasts.length;
