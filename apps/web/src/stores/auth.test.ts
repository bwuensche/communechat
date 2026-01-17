/**
 * Auth Store Tests
 * Tests for authentication store including token refresh with user data sync
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { useAuthStore } from './auth';

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();
Object.defineProperty(global, 'localStorage', { value: localStorageMock });

describe('auth store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorageMock.clear();

    // Reset store state
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      accessToken: null,
      refreshToken: null,
      tokenExpiresAt: null,
      loading: false,
      error: null,
      intendedRoute: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('refresh', () => {
    it('should update user data after successful token refresh', async () => {
      // Setup initial state with a refresh token
      useAuthStore.setState({
        refreshToken: 'old-refresh-token',
        accessToken: 'old-access-token',
        isAuthenticated: true,
        user: {
          id: 'user-123',
          username: 'testuser',
          email: 'test@example.com',
          isGlobalAdmin: false,
        } as any,
      });

      // Mock token refresh response
      const newTokens = {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresIn: 900,
      };

      // Mock updated user data with admin status
      const updatedUser = {
        id: 'user-123',
        username: 'testuser',
        email: 'test@example.com',
        isGlobalAdmin: true, // User was promoted to admin
      };

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ tokens: newTokens }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ data: updatedUser }),
        });

      await useAuthStore.getState().refresh();

      // Verify token refresh was called
      expect(mockFetch).toHaveBeenCalledWith('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: 'old-refresh-token' }),
      });

      // Verify user data was fetched
      expect(mockFetch).toHaveBeenCalledWith('/api/v1/users/@me', {
        headers: { Authorization: 'Bearer new-access-token' },
      });

      // Verify state was updated correctly
      const state = useAuthStore.getState();
      expect(state.accessToken).toBe('new-access-token');
      expect(state.refreshToken).toBe('new-refresh-token');
      expect(state.user?.isGlobalAdmin).toBe(true);
    });

    it('should still update tokens if user fetch fails', async () => {
      useAuthStore.setState({
        refreshToken: 'old-refresh-token',
        accessToken: 'old-access-token',
        isAuthenticated: true,
        user: {
          id: 'user-123',
          username: 'testuser',
          email: 'test@example.com',
          isGlobalAdmin: false,
        } as any,
      });

      const newTokens = {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresIn: 900,
      };

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ tokens: newTokens }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        });

      await useAuthStore.getState().refresh();

      // Tokens should still be updated even if user fetch fails
      const state = useAuthStore.getState();
      expect(state.accessToken).toBe('new-access-token');
      expect(state.refreshToken).toBe('new-refresh-token');
      // User should remain unchanged since fetch failed
      expect(state.user?.isGlobalAdmin).toBe(false);
    });

    it('should throw error when no refresh token available', async () => {
      useAuthStore.setState({
        refreshToken: null,
      });

      await expect(useAuthStore.getState().refresh()).rejects.toThrow(
        'No refresh token available'
      );
    });

    it('should logout on 401 response', async () => {
      useAuthStore.setState({
        refreshToken: 'expired-token',
        accessToken: 'old-access-token',
        isAuthenticated: true,
        user: { id: 'user-123' } as any,
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
      });

      await expect(useAuthStore.getState().refresh()).rejects.toThrow(
        'Session expired'
      );

      // Should be logged out
      const state = useAuthStore.getState();
      expect(state.isAuthenticated).toBe(false);
      expect(state.user).toBeNull();
    });

    it('should detect admin promotion during token refresh', async () => {
      // Start as non-admin
      useAuthStore.setState({
        refreshToken: 'refresh-token',
        accessToken: 'access-token',
        isAuthenticated: true,
        user: {
          id: 'user-123',
          username: 'testuser',
          email: 'test@example.com',
          isGlobalAdmin: false,
        } as any,
      });

      const newTokens = {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresIn: 900,
      };

      // User was promoted to admin since last refresh
      const promotedUser = {
        id: 'user-123',
        username: 'testuser',
        email: 'test@example.com',
        isGlobalAdmin: true,
      };

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ tokens: newTokens }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ data: promotedUser }),
        });

      // Before refresh - not admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(false);

      await useAuthStore.getState().refresh();

      // After refresh - now admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(true);
    });

    it('should detect admin demotion during token refresh', async () => {
      // Start as admin
      useAuthStore.setState({
        refreshToken: 'refresh-token',
        accessToken: 'access-token',
        isAuthenticated: true,
        user: {
          id: 'user-123',
          username: 'testuser',
          email: 'test@example.com',
          isGlobalAdmin: true,
        } as any,
      });

      const newTokens = {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresIn: 900,
      };

      // User was demoted from admin since last refresh
      const demotedUser = {
        id: 'user-123',
        username: 'testuser',
        email: 'test@example.com',
        isGlobalAdmin: false,
      };

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ tokens: newTokens }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ data: demotedUser }),
        });

      // Before refresh - admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(true);

      await useAuthStore.getState().refresh();

      // After refresh - no longer admin
      expect(useAuthStore.getState().user?.isGlobalAdmin).toBe(false);
    });

    it('should update localStorage with new user data', async () => {
      useAuthStore.setState({
        refreshToken: 'refresh-token',
        accessToken: 'access-token',
        isAuthenticated: true,
        user: {
          id: 'user-123',
          username: 'testuser',
          isGlobalAdmin: false,
        } as any,
      });

      const newTokens = {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresIn: 900,
      };

      const updatedUser = {
        id: 'user-123',
        username: 'testuser',
        isGlobalAdmin: true,
      };

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ tokens: newTokens }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ data: updatedUser }),
        });

      await useAuthStore.getState().refresh();

      // Verify localStorage was updated
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'user',
        JSON.stringify(updatedUser)
      );
    });
  });
});
