import { create } from 'zustand';
import type { User, AuthResponse, TokenPair } from '@commune/types';
import { hashPassword } from '../lib/crypto';

const API_BASE = '/api/v1';

interface AuthState {
  // User state
  user: User | null;
  isAuthenticated: boolean;

  // Token state
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: number | null;

  // UI state
  loading: boolean;
  error: string | null;

  // Password change state
  passwordChangeLoading: boolean;
  passwordChangeError: string | null;

  // Redirect state
  intendedRoute: string | null;

  // Actions
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: (retryCount?: number) => Promise<void>;
  init: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  saveIntendedRoute: (route: string) => void;
  clearIntendedRoute: () => void;
  clearError: () => void;
  clearPasswordChangeError: () => void;
  reset: () => void;
}

// Token refresh interval ID
let refreshIntervalId: NodeJS.Timeout | null = null;

// Start proactive token refresh
function startTokenRefresh(refresh: () => Promise<void>) {
  // Clear any existing interval
  if (refreshIntervalId) {
    clearInterval(refreshIntervalId);
  }

  // Refresh every 12 minutes (before 15-minute expiry)
  refreshIntervalId = setInterval(
    () => {
      refresh().catch((err) => {
        console.error('Proactive token refresh failed:', err);
      });
    },
    12 * 60 * 1000
  );
}

// Stop token refresh interval
function stopTokenRefresh() {
  if (refreshIntervalId) {
    clearInterval(refreshIntervalId);
    refreshIntervalId = null;
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  // Initial state
  user: null,
  isAuthenticated: false,
  accessToken: null,
  refreshToken: null,
  tokenExpiresAt: null,
  loading: false,
  error: null,
  passwordChangeLoading: false,
  passwordChangeError: null,
  intendedRoute: null,

  // Login action
  login: async (email: string, password: string) => {
    set({ loading: true, error: null });

    try {
      // Hash password client-side before sending (SHA-256)
      const passwordHash = await hashPassword(password);

      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: passwordHash }),
      });

      if (!response.ok) {
        const error = await response.json();

        // Handle specific error codes
        if (error.code === 'EMAIL_NOT_VERIFIED') {
          throw new Error('Please verify your email before logging in.');
        }
        if (error.code === 'RATE_LIMITED') {
          throw new Error('Too many login attempts. Please try again later.');
        }
        if (error.code === 'INVALID_CREDENTIALS') {
          throw new Error('Invalid email or password.');
        }

        throw new Error(error.message || 'Login failed');
      }

      const data: AuthResponse = await response.json();

      // Calculate token expiry
      const expiresAt = Date.now() + data.tokens.expiresIn * 1000;

      // Store in localStorage
      localStorage.setItem('accessToken', data.tokens.accessToken);
      localStorage.setItem('refreshToken', data.tokens.refreshToken);
      localStorage.setItem('tokenExpiresAt', expiresAt.toString());
      localStorage.setItem('user', JSON.stringify(data.user));

      // Update state
      set({
        user: data.user,
        accessToken: data.tokens.accessToken,
        refreshToken: data.tokens.refreshToken,
        tokenExpiresAt: expiresAt,
        isAuthenticated: true,
        loading: false,
      });

      // Start proactive refresh
      startTokenRefresh(get().refresh);
    } catch (error) {
      const errorMessage = (error as Error).message;
      set({ error: errorMessage, loading: false });
      throw error;
    }
  },

  // Register action
  register: async (email: string, username: string, password: string) => {
    set({ loading: true, error: null });

    try {
      // Hash password client-side before sending (SHA-256)
      const passwordHash = await hashPassword(password);

      const response = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, username, password: passwordHash }),
      });

      if (!response.ok) {
        const error = await response.json();

        // Handle specific error codes
        if (error.code === 'EMAIL_EXISTS') {
          throw new Error('An account with this email already exists.');
        }
        if (error.code === 'USERNAME_EXISTS') {
          throw new Error('This username is already taken.');
        }

        throw new Error(error.message || 'Registration failed');
      }

      // Backend returns { message: "Verification email sent..." }
      // NO auto-login per user preference
      set({ loading: false });
    } catch (error) {
      const errorMessage = (error as Error).message;
      set({ error: errorMessage, loading: false });
      throw error;
    }
  },

  // Logout action
  logout: async () => {
    const { accessToken, refreshToken } = get();

    // Stop token refresh interval
    stopTokenRefresh();

    // Call backend logout (best effort - don't block on failure)
    if (accessToken) {
      try {
        await fetch(`${API_BASE}/auth/logout`, {
          method: 'POST',
          headers: {
            'X-Auth-Token': accessToken,
            'X-Refresh-Token': refreshToken || '',
          },
        });
      } catch (error) {
        console.error('Logout request failed:', error);
      }
    }

    // Clear localStorage
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('tokenExpiresAt');
    localStorage.removeItem('user');

    // Reset state
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      tokenExpiresAt: null,
      isAuthenticated: false,
      loading: false,
      error: null,
    });
  },

  // Refresh token action
  refresh: async (retryCount = 0) => {
    const { refreshToken } = get();

    if (!refreshToken) {
      throw new Error('No refresh token available');
    }

    const MAX_RETRIES = 3;

    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!response.ok) {
        // Token expired or invalid - force logout
        if (response.status === 401) {
          get().logout();
          throw new Error('Session expired. Please log in again.');
        }

        throw new Error('Failed to refresh token');
      }

      const data: { tokens: TokenPair } = await response.json();

      // Calculate new expiry
      const expiresAt = Date.now() + data.tokens.expiresIn * 1000;

      // Update tokens in localStorage (backend rotates refresh token)
      localStorage.setItem('accessToken', data.tokens.accessToken);
      localStorage.setItem('refreshToken', data.tokens.refreshToken);
      localStorage.setItem('tokenExpiresAt', expiresAt.toString());

      // F020: Fetch updated user data to get latest admin status
      try {
        const userResponse = await fetch(`${API_BASE}/users/@me`, {
          headers: { 'X-Auth-Token': data.tokens.accessToken },
        });

        if (userResponse.ok) {
          const userData = await userResponse.json();
          const updatedUser = userData.data || userData;

          // Update localStorage with new user data
          localStorage.setItem('user', JSON.stringify(updatedUser));

          // Update state with new tokens AND user data
          set({
            accessToken: data.tokens.accessToken,
            refreshToken: data.tokens.refreshToken,
            tokenExpiresAt: expiresAt,
            user: updatedUser,
          });
        } else {
          // Fallback: just update tokens if user fetch fails
          set({
            accessToken: data.tokens.accessToken,
            refreshToken: data.tokens.refreshToken,
            tokenExpiresAt: expiresAt,
          });
        }
      } catch (_userError) {
        // Fallback: just update tokens if user fetch fails
        console.warn('Failed to fetch updated user data');
        set({
          accessToken: data.tokens.accessToken,
          refreshToken: data.tokens.refreshToken,
          tokenExpiresAt: expiresAt,
        });
      }
    } catch (error) {
      const isNetworkError =
        error instanceof TypeError ||
        (error as Error).message.includes('fetch') ||
        (error as Error).message.includes('network');

      // Retry on network errors with exponential backoff
      if (retryCount < MAX_RETRIES && isNetworkError) {
        const delay = Math.pow(2, retryCount) * 1000; // 1s, 2s, 4s
        console.warn(
          `Token refresh failed, retrying in ${delay}ms (attempt ${retryCount + 1}/${MAX_RETRIES})`
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        return get().refresh(retryCount + 1);
      }

      console.error('Token refresh failed:', error);
      throw error;
    }
  },

  // Initialize auth state on app startup
  init: async () => {
    const accessToken = localStorage.getItem('accessToken');
    const refreshToken = localStorage.getItem('refreshToken');
    const tokenExpiresAt = localStorage.getItem('tokenExpiresAt');
    const userJson = localStorage.getItem('user');

    if (!accessToken || !refreshToken || !userJson) {
      return; // Not logged in
    }

    try {
      const expiresAt = parseInt(tokenExpiresAt || '0', 10);
      const user: User = JSON.parse(userJson);

      // Check if token is expired or close to expiring (< 3 min remaining)
      if (Date.now() >= expiresAt - 3 * 60 * 1000) {
        // Token expired or will expire soon - try refresh
        try {
          await get().refresh();
        } catch (error) {
          // Refresh failed - logout
          get().logout();
          return;
        }
      }

      // Set authenticated state
      set({
        user,
        accessToken,
        refreshToken,
        tokenExpiresAt: expiresAt,
        isAuthenticated: true,
      });

      // Start token refresh interval
      startTokenRefresh(get().refresh);
    } catch (error) {
      console.error('Auth init failed:', error);
      get().logout();
    }
  },

  // Save intended route
  saveIntendedRoute: (route: string) => {
    set({ intendedRoute: route });
  },

  // Clear intended route
  clearIntendedRoute: () => {
    set({ intendedRoute: null });
  },

  // Clear error
  clearError: () => {
    set({ error: null });
  },

  // Change password
  changePassword: async (currentPassword: string, newPassword: string) => {
    set({ passwordChangeLoading: true, passwordChangeError: null });

    try {
      // Hash both passwords client-side (SHA-256)
      const currentPasswordHash = await hashPassword(currentPassword);
      const newPasswordHash = await hashPassword(newPassword);

      const { accessToken } = get();
      const response = await fetch(`${API_BASE}/users/me/password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken && { 'X-Auth-Token': accessToken }),
        },
        body: JSON.stringify({
          currentPassword: currentPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        if (error.code === 'INVALID_CREDENTIALS') {
          throw new Error('Current password is incorrect');
        }
        if (error.code === 'RATE_LIMITED') {
          throw new Error(error.message || 'Too many attempts. Please try again later.');
        }
        throw new Error(error.message || 'Failed to change password');
      }

      set({ passwordChangeLoading: false });
    } catch (error) {
      const errorMessage = (error as Error).message;
      set({ passwordChangeError: errorMessage, passwordChangeLoading: false });
      throw error;
    }
  },

  // Clear password change error
  clearPasswordChangeError: () => {
    set({ passwordChangeError: null });
  },

  // Reset state
  reset: () => {
    stopTokenRefresh();
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      tokenExpiresAt: null,
      isAuthenticated: false,
      loading: false,
      error: null,
      passwordChangeLoading: false,
      passwordChangeError: null,
      intendedRoute: null,
    });
  },
}));

// Listen for storage events (multi-tab logout)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'accessToken' && !e.newValue) {
      // Token removed - user logged out in another tab
      useAuthStore.getState().reset();
    }
  });
}
