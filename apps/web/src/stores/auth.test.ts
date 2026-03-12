/**
 * Auth Store Tests
 * Tests for authentication store with cookie-based auth
 * Tokens are stored in httpOnly cookies (not accessible to JS)
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useAuthStore } from "./auth";

// Mock RPC client
const mockAuthRefreshPost = vi.fn();
const mockUsersAtMeGet = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        auth: {
          login: {
            $post: (args: unknown) => mockAuthRefreshPost(args),
          },
          register: {
            $post: (args: unknown) => mockAuthRefreshPost(args),
          },
          logout: {
            $post: (args: unknown) => mockAuthRefreshPost(args),
          },
          refresh: {
            $post: (args: unknown) => mockAuthRefreshPost(args),
          },
        },
        users: {
          "@me": {
            $get: (args?: unknown) => mockUsersAtMeGet(args),
            $patch: vi.fn(),
            avatar: {
              $delete: vi.fn(),
            },
            presence: {
              $get: vi.fn(),
              $patch: vi.fn(),
            },
          },
          me: {
            password: {
              $post: vi.fn(),
            },
          },
          presence: {
            batch: {
              $post: vi.fn(),
            },
          },
        },
      },
    },
  },
}));

// Mock BroadcastChannel
global.BroadcastChannel = vi.fn().mockImplementation(() => ({
  postMessage: vi.fn(),
  onmessage: null,
  close: vi.fn(),
}));

// global.fetch is still used by uploadAvatar (FormData/multipart) — keep mock available
const mockFetch = vi.fn() as unknown as typeof fetch;
global.fetch = mockFetch;

describe("auth store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      tokenExpiresAt: null,
      loading: false,
      error: null,
      initializing: false,
      intendedRoute: null,
      passwordChangeLoading: false,
      passwordChangeError: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("refresh", () => {
    it("should update user data after successful token refresh", async () => {
      // Setup initial state (authenticated via cookies)
      useAuthStore.setState({
        isAuthenticated: true,
        user: {
          id: "user-123",
          username: "testuser",
          email: "test@example.com",
          isGlobalAdmin: false,
        } as any,
      });

      // Mock token refresh response (server reads refresh token from cookie)
      const refreshResponse = {
        expiresIn: 900,
      };

      // Mock updated user data with admin status
      const updatedUser = {
        id: "user-123",
        username: "testuser",
        email: "test@example.com",
        isGlobalAdmin: true, // User was promoted to admin
      };

      mockAuthRefreshPost.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(refreshResponse),
      });

      mockUsersAtMeGet.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: updatedUser }),
      });

      await useAuthStore.getState().refresh();

      // Verify refresh was called
      expect(mockAuthRefreshPost).toHaveBeenCalledTimes(1);

      // Verify user data was fetched
      expect(mockUsersAtMeGet).toHaveBeenCalledTimes(1);

      // Verify state was updated correctly
      const state = useAuthStore.getState();
      expect(state.user?.isGlobalAdmin).toBe(true);
      expect(state.tokenExpiresAt).toBeGreaterThan(Date.now());
    });

    it("should still update expiry if user fetch fails", async () => {
      useAuthStore.setState({
        isAuthenticated: true,
        user: {
          id: "user-123",
          username: "testuser",
          email: "test@example.com",
          isGlobalAdmin: false,
        } as any,
      });

      const refreshResponse = {
        expiresIn: 900,
      };

      mockAuthRefreshPost.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(refreshResponse),
      });

      mockUsersAtMeGet.mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      await useAuthStore.getState().refresh();

      // Token expiry should still be updated even if user fetch fails
      const state = useAuthStore.getState();
      expect(state.tokenExpiresAt).toBeGreaterThan(Date.now());
      // User should remain unchanged since fetch failed
      expect(state.user?.isGlobalAdmin).toBe(false);
    });

    it("should logout on 401 response", async () => {
      useAuthStore.setState({
        isAuthenticated: true,
        user: { id: "user-123" } as any,
      });

      mockAuthRefreshPost.mockResolvedValueOnce({
        ok: false,
        status: 401,
      });

      await expect(useAuthStore.getState().refresh()).rejects.toThrow(
        "Session expired",
      );

      // Should be logged out
      const state = useAuthStore.getState();
      expect(state.isAuthenticated).toBe(false);
      expect(state.user).toBeNull();
    });

    it("should detect admin promotion during token refresh", async () => {
      // Start as non-admin
      useAuthStore.setState({
        isAuthenticated: true,
        user: {
          id: "user-123",
          username: "testuser",
          email: "test@example.com",
          isGlobalAdmin: false,
        } as any,
      });

      const refreshResponse = { expiresIn: 900 };

      // User was promoted to admin since last refresh
      const promotedUser = {
        id: "user-123",
        username: "testuser",
        email: "test@example.com",
        isGlobalAdmin: true,
      };

      mockAuthRefreshPost.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(refreshResponse),
      });

      mockUsersAtMeGet.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: promotedUser }),
      });

      // Before refresh - not admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(false);

      await useAuthStore.getState().refresh();

      // After refresh - now admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(true);
    });

    it("should detect admin demotion during token refresh", async () => {
      // Start as admin
      useAuthStore.setState({
        isAuthenticated: true,
        user: {
          id: "user-123",
          username: "testuser",
          email: "test@example.com",
          isGlobalAdmin: true,
        } as any,
      });

      const refreshResponse = { expiresIn: 900 };

      // User was demoted from admin since last refresh
      const demotedUser = {
        id: "user-123",
        username: "testuser",
        email: "test@example.com",
        isGlobalAdmin: false,
      };

      mockAuthRefreshPost.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(refreshResponse),
      });

      mockUsersAtMeGet.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: demotedUser }),
      });

      // Before refresh - admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(true);

      await useAuthStore.getState().refresh();

      // After refresh - no longer admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(false);
    });

    it("should call refresh and user endpoints via the RPC client", async () => {
      useAuthStore.setState({
        isAuthenticated: true,
        user: { id: "user-123" } as any,
      });

      const refreshResponse = { expiresIn: 900 };
      const updatedUser = { id: "user-123", username: "test" };

      mockAuthRefreshPost.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(refreshResponse),
      });

      mockUsersAtMeGet.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ data: updatedUser }),
      });

      await useAuthStore.getState().refresh();

      // Both RPC calls should have been made
      expect(mockAuthRefreshPost).toHaveBeenCalledTimes(1);
      expect(mockUsersAtMeGet).toHaveBeenCalledTimes(1);
    });
  });
});
