import { create } from "zustand";
import type { User, VisibilityOption } from "@commune/types";
import { hashPassword } from "../lib/crypto";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";
import { apiCall, withLoading } from "../lib/api-helpers";
import { api } from "../lib/rpc";

// Used only for FormData (multipart) requests that can't use the RPC client
const API_BASE = "/api/v1";

interface AuthState {
  // User state
  user: User | null;
  isAuthenticated: boolean;

  // Token expiry tracking (for proactive refresh scheduling)
  // Note: Actual tokens are stored in httpOnly cookies, not accessible to JS
  tokenExpiresAt: number | null;

  // UI state
  loading: boolean;
  error: string | null;
  initializing: boolean;

  // Password change state
  passwordChangeLoading: boolean;
  passwordChangeError: string | null;

  // F034: Profile update state
  profileUpdateLoading: boolean;
  profileUpdateError: string | null;

  // F034: Avatar upload state
  avatarUploadLoading: boolean;
  avatarUploadError: string | null;

  // Redirect state
  intendedRoute: string | null;

  // Registration status (F061)
  registrationEnabled: boolean;

  // Actions
  checkRegistrationStatus: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    username: string,
    password: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refresh: (retryCount?: number) => Promise<void>;
  init: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<void>;
  // F034: Profile actions
  updateProfile: (updates: {
    displayName?: string;
    customStatus?: string | null;
    showActivityStatus?: VisibilityOption;
  }) => Promise<void>;
  uploadAvatar: (file: File) => Promise<void>;
  removeAvatar: () => Promise<void>;
  clearProfileUpdateError: () => void;
  clearAvatarUploadError: () => void;
  saveIntendedRoute: (route: string) => void;
  clearIntendedRoute: () => void;
  clearError: () => void;
  clearPasswordChangeError: () => void;
  reset: () => void;
}

// Token refresh interval ID
let refreshIntervalId: NodeJS.Timeout | null = null;

// BroadcastChannel for multi-tab logout sync
let logoutChannel: BroadcastChannel | null = null;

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
        console.error("Proactive token refresh failed:", err);
      });
    },
    12 * 60 * 1000,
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
  tokenExpiresAt: null,
  loading: false,
  error: null,
  initializing: true,
  passwordChangeLoading: false,
  passwordChangeError: null,
  // F034: Profile state
  profileUpdateLoading: false,
  profileUpdateError: null,
  avatarUploadLoading: false,
  avatarUploadError: null,
  intendedRoute: null,
  registrationEnabled: true,

  // F061: Check if registration is enabled
  checkRegistrationStatus: async () => {
    try {
      const response = await api.api.v1.auth["registration-status"].$get();
      if (response.ok) {
        const data = (await response.json()) as {
          registrationEnabled: boolean;
        };
        set({ registrationEnabled: data.registrationEnabled });
      }
    } catch {
      // Default to true if check fails (don't block login page)
    }
  },

  // Login action
  login: async (email: string, password: string) => {
    set({ loading: true, error: null });

    try {
      // Hash password client-side before sending (SHA-256)
      const passwordHash = await hashPassword(password);

      const response = await api.api.v1.auth.login.$post({
        json: { email, password: passwordHash },
      });

      if (!response.ok) {
        const error = (await response.json()) as {
          code?: string;
          message?: string;
        };

        // Handle specific error codes
        if (error.code === "EMAIL_NOT_VERIFIED") {
          throw new Error("Please verify your email before logging in.");
        }
        if (error.code === "RATE_LIMITED") {
          throw new Error("Too many login attempts. Please try again later.");
        }
        if (error.code === "INVALID_CREDENTIALS") {
          throw new Error("Invalid email or password.");
        }

        throw new Error(error.message ?? "Login failed");
      }

      const data = (await response.json()) as { expiresIn: number; user: User };

      // Calculate token expiry from server response
      const expiresAt = Date.now() + data.expiresIn * 1000;

      // Update state (tokens are in httpOnly cookies, not stored in JS)
      set({
        user: data.user,
        tokenExpiresAt: expiresAt,
        isAuthenticated: true,
        loading: false,
      });

      // Start proactive refresh
      startTokenRefresh(get().refresh);
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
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

      const response = await api.api.v1.auth.register.$post({
        json: { email, username, password: passwordHash },
      });

      if (!response.ok) {
        const error = (await response.json()) as {
          code?: string;
          message?: string;
        };

        // Handle specific error codes
        if (error.code === "REGISTRATION_DISABLED") {
          throw new Error("Registration is currently disabled.");
        }
        if (error.code === "EMAIL_EXISTS") {
          throw new Error("An account with this email already exists.");
        }
        if (error.code === "USERNAME_EXISTS") {
          throw new Error("This username is already taken.");
        }

        throw new Error(error.message ?? "Registration failed");
      }

      // Backend returns { message: "Verification email sent..." }
      // NO auto-login per user preference
      set({ loading: false });
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      set({ error: errorMessage, loading: false });
      throw error;
    }
  },

  // Logout action
  logout: async () => {
    // Stop token refresh interval
    stopTokenRefresh();

    // Call backend logout (best effort - don't block on failure)
    // Server will clear httpOnly cookies
    try {
      await api.api.v1.auth.logout.$post();
    } catch (error) {
      console.error("Logout request failed:", error);
    }

    // Broadcast logout to other tabs
    if (logoutChannel) {
      logoutChannel.postMessage({ type: "logout" });
    }

    // Reset state
    set({
      user: null,
      tokenExpiresAt: null,
      isAuthenticated: false,
      loading: false,
      error: null,
    });
  },

  // Refresh token action
  refresh: async (retryCount = 0) => {
    const MAX_RETRIES = 3;

    try {
      // Server reads refresh token from httpOnly cookie
      const response = await api.api.v1.auth.refresh.$post();

      if (!response.ok) {
        // Token expired or invalid - force logout
        if (response.status === 401) {
          get().logout();
          throw new Error("Session expired. Please log in again.");
        }

        throw new Error("Failed to refresh token");
      }

      const data = (await response.json()) as { expiresIn: number };

      // Calculate new expiry
      const expiresAt = Date.now() + data.expiresIn * 1000;

      // Fetch updated user data to get latest admin status (F020)
      try {
        const userResponse = await api.api.v1.users["@me"].$get();

        if (userResponse.ok) {
          const userData = await userResponse.json();
          const updatedUser = "data" in userData ? userData.data : userData;

          // Update state with new expiry and user data
          set({
            tokenExpiresAt: expiresAt,
            user: updatedUser as unknown as User,
          });
        } else {
          // Fallback: just update expiry if user fetch fails
          set({ tokenExpiresAt: expiresAt });
        }
      } catch (_userError) {
        console.warn("Failed to fetch updated user data");
        set({ tokenExpiresAt: expiresAt });
      }
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const isNetworkError =
        error instanceof TypeError ||
        errorMessage.includes("fetch") ||
        errorMessage.includes("network");

      // Retry on network errors with exponential backoff
      if (retryCount < MAX_RETRIES && isNetworkError) {
        const delay = Math.pow(2, retryCount) * 1000; // 1s, 2s, 4s
        console.warn(
          `Token refresh failed, retrying in ${delay}ms (attempt ${retryCount + 1}/${MAX_RETRIES})`,
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        return get().refresh(retryCount + 1);
      }

      console.error("Token refresh failed:", error);
      throw error;
    }
  },

  // Initialize auth state on app startup
  init: async () => {
    set({ initializing: true });

    try {
      // Check if we're authenticated by calling the /me endpoint
      // The server will read the httpOnly cookie and verify the token
      const response = await api.api.v1.users["@me"].$get();

      if (!response.ok) {
        // Not authenticated or token expired
        if (response.status === 401) {
          // Try to refresh the token
          try {
            await get().refresh();
            // Refresh succeeded, try getting user again
            const retryResponse = await api.api.v1.users["@me"].$get();
            if (retryResponse.ok) {
              const userData = await retryResponse.json();
              const user = "data" in userData ? userData.data : userData;
              set({
                user: user as unknown as User,
                isAuthenticated: true,
                initializing: false,
              });
              startTokenRefresh(get().refresh);
              return;
            }
          } catch {
            // Refresh failed, user is not authenticated
          }
        }

        // Not authenticated
        set({ initializing: false });
        return;
      }

      const userData = await response.json();
      const user = "data" in userData ? userData.data : userData;

      // Set authenticated state
      set({
        user: user as unknown as User,
        isAuthenticated: true,
        initializing: false,
      });

      // Verify CSRF token is available after session restore
      // The /users/@me endpoint should have issued one if missing
      const csrfAvailable = getCsrfToken();
      if (!csrfAvailable) {
        console.warn(
          "CSRF token missing after session restore - state-changing requests may fail",
        );
      }

      // Start token refresh interval
      startTokenRefresh(get().refresh);
    } catch (error) {
      console.error("Auth init failed:", error);
      set({ initializing: false });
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
    return withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        // Hash both passwords client-side (SHA-256)
        const currentPasswordHash = await hashPassword(currentPassword);
        const newPasswordHash = await hashPassword(newPassword);

        const response = await api.api.v1.users.me.password.$post({
          json: {
            currentPassword: currentPasswordHash,
            newPassword: newPasswordHash,
          },
        });

        if (!response.ok) {
          const error = (await response.json()) as {
            code?: string;
            message?: string;
          };
          if (error.code === "INVALID_CREDENTIALS") {
            throw new Error("Current password is incorrect");
          }
          if (error.code === "RATE_LIMITED") {
            throw new Error(
              error.message ?? "Too many attempts. Please try again later.",
            );
          }
          throw new Error(error.message ?? "Failed to change password");
        }
      },
      {
        loadingKey: "passwordChangeLoading",
        errorKey: "passwordChangeError",
        rethrow: true,
      },
    );
  },

  // Clear password change error
  clearPasswordChangeError: () => {
    set({ passwordChangeError: null });
  },

  // F034: Update profile (displayName, customStatus)
  updateProfile: async (updates: {
    displayName?: string;
    customStatus?: string | null;
    showActivityStatus?: VisibilityOption;
  }) => {
    return withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        const data = await apiCall<{ data: User }>(
          api.api.v1.users["@me"].$patch({ json: updates }),
          "Failed to update profile",
        );
        const updatedUser = ("data" in data
          ? data.data
          : data) as unknown as User;

        // Update user in state
        set((state) => ({
          user: state.user ? { ...state.user, ...updatedUser } : updatedUser,
        }));
      },
      {
        loadingKey: "profileUpdateLoading",
        errorKey: "profileUpdateError",
        rethrow: true,
      },
    );
  },

  // F034: Upload avatar
  uploadAvatar: async (file: File) => {
    return withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        const formData = new FormData();
        formData.append("avatar", file);

        const csrfToken = getCsrfToken();
        const response = await fetch(`${API_BASE}/users/@me/avatar`, {
          method: "POST",
          headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
          credentials: "include",
          body: formData,
        });

        if (!response.ok) {
          const error = (await response.json()) as {
            code?: string;
            message?: string;
          };
          if (error.code === "FILE_TOO_LARGE") {
            throw new Error("Avatar must be under 8MB");
          }
          if (error.code === "INVALID_TYPE") {
            throw new Error("Avatar must be PNG, JPG, or GIF");
          }
          throw new Error(error.message ?? "Failed to upload avatar");
        }

        const data = (await response.json()) as {
          data: { avatarUrl: string | null };
        };
        const { avatarUrl } = data.data;

        // Update user in state
        set((state) => ({
          user: state.user ? { ...state.user, avatarUrl } : null,
        }));
      },
      {
        loadingKey: "avatarUploadLoading",
        errorKey: "avatarUploadError",
        rethrow: true,
      },
    );
  },

  // F034: Remove avatar
  removeAvatar: async () => {
    return withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        await apiCall(
          api.api.v1.users["@me"].avatar.$delete(),
          "Failed to remove avatar",
        );

        // Update user in state
        set((state) => ({
          user: state.user ? { ...state.user, avatarUrl: null } : null,
        }));
      },
      {
        loadingKey: "avatarUploadLoading",
        errorKey: "avatarUploadError",
        rethrow: true,
      },
    );
  },

  // F034: Clear profile update error
  clearProfileUpdateError: () => {
    set({ profileUpdateError: null });
  },

  // F034: Clear avatar upload error
  clearAvatarUploadError: () => {
    set({ avatarUploadError: null });
  },

  // Reset state
  reset: () => {
    stopTokenRefresh();
    set({
      user: null,
      tokenExpiresAt: null,
      isAuthenticated: false,
      loading: false,
      error: null,
      initializing: false,
      passwordChangeLoading: false,
      passwordChangeError: null,
      profileUpdateLoading: false,
      profileUpdateError: null,
      avatarUploadLoading: false,
      avatarUploadError: null,
      intendedRoute: null,
      registrationEnabled: true,
    });
  },
}));

// Set up multi-tab logout synchronization using BroadcastChannel
if (typeof window !== "undefined" && "BroadcastChannel" in window) {
  logoutChannel = new BroadcastChannel("auth_logout");
  logoutChannel.onmessage = (event) => {
    if (event.data?.type === "logout") {
      // Another tab logged out, reset our state
      useAuthStore.getState().reset();
    }
  };
}
