/**
 * Presence Store Tests (F008)
 * Tests for presence state management
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { usePresenceStore, setupPresenceHandlers } from "./presence";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

// Mock CSRF token
vi.mock("../lib/api", () => ({
  getCsrfToken: () => "mock-csrf-token",
  CSRF_HEADER_NAME: "x-csrf-token",
}));

// Mock WebSocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: vi.fn(),
  },
}));

// Mock Auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: vi.fn(),
  },
}));

describe("presence store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    usePresenceStore.setState({
      myStatus: "offline",
      myCustomStatus: null,
      userPresence: new Map(),
      loading: false,
      error: null,
    });

    // Default mock for auth store
    (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { id: "user-123", username: "testuser" },
    });

    // Default mock for websocket store
    (useWebSocketStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      send: vi.fn(),
      connected: true,
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("setStatus", () => {
    it("should update status via WebSocket and REST API", async () => {
      const mockSend = vi.fn();
      (useWebSocketStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        send: mockSend,
        connected: true,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            status: "dnd",
            customStatus: null,
            lastSeen: Date.now(),
          }),
      });

      await usePresenceStore.getState().setStatus("dnd");

      // Should send via WebSocket
      expect(mockSend).toHaveBeenCalledWith({
        type: "presence:update",
        status: "dnd",
        customStatus: null,
      });

      // Should call REST API
      expect(mockFetch).toHaveBeenCalledWith("/api/v1/users/@me/presence", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": "mock-csrf-token",
        },
        credentials: "include",
        body: JSON.stringify({ status: "dnd" }),
      });

      // Should update state
      expect(usePresenceStore.getState().myStatus).toBe("dnd");
      expect(usePresenceStore.getState().loading).toBe(false);
    });

    it("should handle API error", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({ message: "Server error" }),
      });

      await usePresenceStore.getState().setStatus("online");

      expect(usePresenceStore.getState().error).toBe("Server error");
      expect(usePresenceStore.getState().loading).toBe(false);
    });

    it("should not send WebSocket if disconnected", async () => {
      const mockSend = vi.fn();
      (useWebSocketStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        send: mockSend,
        connected: false,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ status: "online" }),
      });

      await usePresenceStore.getState().setStatus("online");

      expect(mockSend).not.toHaveBeenCalled();
    });

    it("should require authentication", async () => {
      (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
      });

      await usePresenceStore.getState().setStatus("online");

      expect(usePresenceStore.getState().error).toBe("Not authenticated");
    });
  });

  describe("setCustomStatus", () => {
    it("should update custom status via REST API", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            status: "online",
            customStatus: "In a meeting",
            lastSeen: Date.now(),
          }),
      });

      await usePresenceStore.getState().setCustomStatus("In a meeting");

      expect(mockFetch).toHaveBeenCalledWith("/api/v1/users/@me/presence", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": "mock-csrf-token",
        },
        credentials: "include",
        body: JSON.stringify({ customStatus: "In a meeting" }),
      });

      expect(usePresenceStore.getState().myCustomStatus).toBe("In a meeting");
    });

    it("should allow clearing custom status", async () => {
      usePresenceStore.setState({ myCustomStatus: "Old status" });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            status: "online",
            customStatus: null,
            lastSeen: Date.now(),
          }),
      });

      await usePresenceStore.getState().setCustomStatus(null);

      expect(mockFetch).toHaveBeenCalledWith("/api/v1/users/@me/presence", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": "mock-csrf-token",
        },
        credentials: "include",
        body: JSON.stringify({ customStatus: null }),
      });

      expect(usePresenceStore.getState().myCustomStatus).toBeNull();
    });
  });

  describe("fetchMyPresence", () => {
    it("should fetch and update my presence", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            status: "idle",
            customStatus: "AFK",
          }),
      });

      await usePresenceStore.getState().fetchMyPresence();

      expect(mockFetch).toHaveBeenCalledWith("/api/v1/users/@me/presence", {
        credentials: "include",
      });

      expect(usePresenceStore.getState().myStatus).toBe("idle");
      expect(usePresenceStore.getState().myCustomStatus).toBe("AFK");
    });

    it("should not fetch if not authenticated", async () => {
      (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        user: null,
      });

      await usePresenceStore.getState().fetchMyPresence();

      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe("fetchUsersPresence", () => {
    it("should fetch presence for multiple users", async () => {
      const mockPresenceData = {
        "user-1": {
          status: "online",
          customStatus: null,
          lastSeen: Date.now(),
        },
        "user-2": { status: "idle", customStatus: "BRB", lastSeen: Date.now() },
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockPresenceData),
      });

      await usePresenceStore
        .getState()
        .fetchUsersPresence(["user-1", "user-2"]);

      expect(mockFetch).toHaveBeenCalledWith("/api/v1/users/presence/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": "mock-csrf-token",
        },
        credentials: "include",
        body: JSON.stringify({ userIds: ["user-1", "user-2"] }),
      });

      const { userPresence } = usePresenceStore.getState();
      expect(userPresence.get("user-1")).toEqual(mockPresenceData["user-1"]);
      expect(userPresence.get("user-2")).toEqual(mockPresenceData["user-2"]);
    });

    it("should not fetch for empty array", async () => {
      await usePresenceStore.getState().fetchUsersPresence([]);

      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe("handlePresenceUpdate", () => {
    it("should update own presence when receiving own event", () => {
      (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        user: { id: "user-123" },
      });

      usePresenceStore.getState().handlePresenceUpdate({
        type: "presence:update",
        userId: "user-123",
        status: "dnd",
        customStatus: "Do not disturb",
      });

      expect(usePresenceStore.getState().myStatus).toBe("dnd");
      expect(usePresenceStore.getState().myCustomStatus).toBe("Do not disturb");
    });

    it("should also add self to userPresence map for member count accuracy", () => {
      (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        user: { id: "user-123" },
      });

      usePresenceStore.getState().handlePresenceUpdate({
        type: "presence:update",
        userId: "user-123",
        status: "online",
        customStatus: "Available",
      });

      // Self should be in the userPresence map so member counts include self
      const selfPresence = usePresenceStore
        .getState()
        .getUserPresence("user-123");
      expect(selfPresence).not.toBeNull();
      expect(selfPresence?.status).toBe("online");
      expect(selfPresence?.customStatus).toBe("Available");

      // Also verify myStatus was updated
      expect(usePresenceStore.getState().myStatus).toBe("online");
    });

    it("should count self as online via isUserOnline after self-update", () => {
      (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        user: { id: "user-123" },
      });

      usePresenceStore.getState().handlePresenceUpdate({
        type: "presence:update",
        userId: "user-123",
        status: "online",
      });

      expect(usePresenceStore.getState().isUserOnline("user-123")).toBe(true);
    });

    it("should update other user presence", () => {
      (useAuthStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        user: { id: "user-123" },
      });

      usePresenceStore.getState().handlePresenceUpdate({
        type: "presence:update",
        userId: "other-user",
        status: "online",
        customStatus: "Working",
      });

      const presence = usePresenceStore
        .getState()
        .getUserPresence("other-user");
      expect(presence?.status).toBe("online");
      expect(presence?.customStatus).toBe("Working");
    });
  });

  describe("getUserPresence", () => {
    it("should return presence for existing user", () => {
      const presence = {
        status: "online" as const,
        lastSeen: Date.now(),
        customStatus: undefined,
      };
      usePresenceStore.setState({
        userPresence: new Map([["user-1", presence]]),
      });

      expect(usePresenceStore.getState().getUserPresence("user-1")).toEqual(
        presence,
      );
    });

    it("should return null for non-existent user", () => {
      expect(usePresenceStore.getState().getUserPresence("unknown")).toBeNull();
    });
  });

  describe("isUserOnline", () => {
    it("should return true for online status", () => {
      usePresenceStore.setState({
        userPresence: new Map([
          ["user-1", { status: "online", lastSeen: Date.now() }],
        ]),
      });

      expect(usePresenceStore.getState().isUserOnline("user-1")).toBe(true);
    });

    it("should return true for idle status", () => {
      usePresenceStore.setState({
        userPresence: new Map([
          ["user-1", { status: "idle", lastSeen: Date.now() }],
        ]),
      });

      expect(usePresenceStore.getState().isUserOnline("user-1")).toBe(true);
    });

    it("should return true for dnd status", () => {
      usePresenceStore.setState({
        userPresence: new Map([
          ["user-1", { status: "dnd", lastSeen: Date.now() }],
        ]),
      });

      expect(usePresenceStore.getState().isUserOnline("user-1")).toBe(true);
    });

    it("should return false for offline status", () => {
      usePresenceStore.setState({
        userPresence: new Map([
          ["user-1", { status: "offline", lastSeen: Date.now() }],
        ]),
      });

      expect(usePresenceStore.getState().isUserOnline("user-1")).toBe(false);
    });

    it("should return false for unknown user", () => {
      expect(usePresenceStore.getState().isUserOnline("unknown")).toBe(false);
    });
  });

  describe("clearError", () => {
    it("should clear error state", () => {
      usePresenceStore.setState({ error: "Some error" });

      usePresenceStore.getState().clearError();

      expect(usePresenceStore.getState().error).toBeNull();
    });
  });

  describe("setupPresenceHandlers", () => {
    it("should register WebSocket handler and return cleanup function", () => {
      const mockAddHandler = vi.fn();
      const mockRemoveHandler = vi.fn();

      (useWebSocketStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        addHandler: mockAddHandler,
        removeHandler: mockRemoveHandler,
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ status: "online" }),
      });

      const cleanup = setupPresenceHandlers();

      expect(mockAddHandler).toHaveBeenCalledWith(
        "presence:update",
        expect.any(Function),
      );

      // Call cleanup
      cleanup();

      expect(mockRemoveHandler).toHaveBeenCalledWith(
        "presence:update",
        expect.any(Function),
      );
    });
  });
});
