// Admin Auth Store
// Handles login, logout, token refresh, and authentication state.

import { create } from "zustand";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

const API_BASE = "/api/v1";

interface AdminUser {
  id: string;
  username: string;
  email: string;
  isGlobalAdmin: boolean;
}

interface AuthState {
  user: AdminUser | null;
  isAuthenticated: boolean;
  loading: boolean;
  error: string | null;
  initializing: boolean;

  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  init: () => Promise<void>;
}

// 12-minute auto-refresh interval (tokens typically expire in 15 minutes)
const REFRESH_INTERVAL_MS = 12 * 60 * 1000;
let refreshTimer: ReturnType<typeof setInterval> | null = null;

function startRefreshTimer() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    useAuthStore
      .getState()
      .refresh()
      .catch(() => {
        // If refresh fails, user will be redirected to login on next protected route access
      });
  }, REFRESH_INTERVAL_MS);
}

function stopRefreshTimer() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  loading: false,
  error: null,
  initializing: true,

  login: async (email: string, password: string) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const message =
          body?.message ||
          (response.status === 401
            ? "Invalid credentials or insufficient permissions"
            : "Login failed");
        throw new Error(message);
      }

      const data = await response.json();
      set({
        user: data.user,
        isAuthenticated: true,
        loading: false,
        error: null,
      });
      startRefreshTimer();
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : "Login failed",
        isAuthenticated: false,
        user: null,
      });
      throw error;
    }
  },

  logout: async () => {
    stopRefreshTimer();
    try {
      const csrfToken = getCsrfToken();
      await fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        headers: {
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
      });
    } catch {
      // Ignore network errors on logout
    } finally {
      set({ user: null, isAuthenticated: false, error: null });
    }
  },

  refresh: async () => {
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: {
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
      });

      if (!response.ok) {
        stopRefreshTimer();
        set({ user: null, isAuthenticated: false });
        return;
      }

      const data = await response.json();
      set({ user: data.user, isAuthenticated: true });
    } catch {
      // Network error — don't clear auth state, try again next interval
    }
  },

  init: async () => {
    set({ initializing: true });
    try {
      // Attempt to restore session via token refresh
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: {
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
      });

      if (response.ok) {
        const data = await response.json();
        set({ user: data.user, isAuthenticated: true, initializing: false });
        startRefreshTimer();
      } else {
        set({ user: null, isAuthenticated: false, initializing: false });
      }
    } catch {
      set({ user: null, isAuthenticated: false, initializing: false });
    }
  },
}));
