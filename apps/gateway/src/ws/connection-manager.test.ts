// Connection manager tests (F014 bug fix)
// Verifies that server subscriptions are created once per server, not per user

import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from "vitest";

// Mock the pubsub module BEFORE importing connection-manager
vi.mock("../lib/pubsub", () => ({
  subscribeToServer: vi.fn(),
  subscribeToUserDM: vi.fn(),
  subscribeToGameEvents: vi.fn(),
}));

import {
  addConnection,
  addUserToServer,
  removeConnection,
  removeUserFromServer,
  broadcastToServer,
  sendToUser,
  getConnection,
  isConnected,
  getStats,
  joinChannel,
  leaveChannel,
  getChannelUsers,
} from "./connection-manager";
import type { WSData } from "./connection-manager";
import {
  subscribeToServer,
  subscribeToUserDM,
  subscribeToGameEvents,
} from "../lib/pubsub";
import type { ServerWebSocket } from "bun";

// Create a mock WebSocket
function createMockWs(userId: string): ServerWebSocket<WSData> {
  return {
    send: vi.fn(),
    close: vi.fn(),
    data: { userId, username: `user_${userId}` },
  } as unknown as ServerWebSocket<WSData>;
}

describe("connection-manager", () => {
  const serverId1 = "server-1";
  const serverId2 = "server-2";

  // Track unsubscribe functions for each mock
  let serverUnsubscribeFns: Map<string, Mock>;
  let gameUnsubscribeFns: Map<string, Mock>;
  let dmUnsubscribeFns: Map<string, Mock>;

  // Track connected users dynamically for proper cleanup
  const connectedUsers = new Set<string>();

  beforeEach(() => {
    vi.clearAllMocks();
    connectedUsers.clear();

    // Reset tracking maps
    serverUnsubscribeFns = new Map();
    gameUnsubscribeFns = new Map();
    dmUnsubscribeFns = new Map();

    // Setup mock implementations that return unique unsubscribe functions
    vi.mocked(subscribeToServer).mockImplementation(
      async (serverId: string) => {
        const unsub = vi.fn();
        // Track how many times subscribeToServer was called for this server
        const key = serverId;
        const existing = serverUnsubscribeFns.get(key);
        if (existing) {
          // This shouldn't happen with the fix - indicates a bug
          console.warn(`subscribeToServer called again for ${serverId}`);
        }
        serverUnsubscribeFns.set(key, unsub);
        return unsub;
      },
    );

    vi.mocked(subscribeToGameEvents).mockImplementation(
      async (serverId: string) => {
        const unsub = vi.fn();
        gameUnsubscribeFns.set(serverId, unsub);
        return unsub;
      },
    );

    vi.mocked(subscribeToUserDM).mockImplementation(async (userId: string) => {
      const unsub = vi.fn();
      dmUnsubscribeFns.set(userId, unsub);
      return unsub;
    });
  });

  afterEach(async () => {
    // Clean up all tracked connections between tests
    for (const userId of connectedUsers) {
      if (isConnected(userId)) {
        await removeConnection(userId);
      }
    }
    connectedUsers.clear();
  });

  // Helper to track connections for cleanup
  async function addTrackedConnection(
    userId: string,
    username: string,
    ws: ServerWebSocket<WSData>,
    serverIds: string[],
  ): Promise<void> {
    await addConnection(userId, username, ws, serverIds);
    connectedUsers.add(userId);
  }

  describe("subscription management", () => {
    it("should create only ONE server subscription when multiple users join the same server", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      // User 1 connects to server-1
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Should have created subscriptions for server-1
      expect(subscribeToServer).toHaveBeenCalledTimes(1);
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId1,
        expect.any(Function),
      );
      expect(subscribeToGameEvents).toHaveBeenCalledTimes(1);

      // User 2 connects to the SAME server
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Should NOT have created additional subscriptions - still just 1
      expect(subscribeToServer).toHaveBeenCalledTimes(1);
      expect(subscribeToGameEvents).toHaveBeenCalledTimes(1);

      // User 3 also connects to the same server
      await addTrackedConnection("user-3", "User Three", ws3, [serverId1]);

      // Still only 1 subscription per server
      expect(subscribeToServer).toHaveBeenCalledTimes(1);
      expect(subscribeToGameEvents).toHaveBeenCalledTimes(1);
    });

    it("should create separate subscriptions for different servers", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      // User 1 connects to server-1
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      expect(subscribeToServer).toHaveBeenCalledTimes(1);

      // User 2 connects to server-2 (different server)
      await addTrackedConnection("user-2", "User Two", ws2, [serverId2]);

      // Should have 2 subscriptions total - one per server
      expect(subscribeToServer).toHaveBeenCalledTimes(2);
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId1,
        expect.any(Function),
      );
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId2,
        expect.any(Function),
      );
    });

    it("should create one DM subscription per user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Each user should have their own DM subscription
      expect(subscribeToUserDM).toHaveBeenCalledTimes(2);
      expect(subscribeToUserDM).toHaveBeenCalledWith(
        "user-1",
        expect.any(Function),
      );
      expect(subscribeToUserDM).toHaveBeenCalledWith(
        "user-2",
        expect.any(Function),
      );
    });
  });

  describe("unsubscription on disconnect", () => {
    it("should NOT unsubscribe from server when other users remain connected", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const serverUnsub = serverUnsubscribeFns.get(serverId1);
      const gameUnsub = gameUnsubscribeFns.get(serverId1);

      // Remove user-1, but user-2 is still connected
      await removeConnection("user-1");

      // Server subscriptions should NOT be called
      expect(serverUnsub).not.toHaveBeenCalled();
      expect(gameUnsub).not.toHaveBeenCalled();

      // But user-1's DM subscription should be unsubscribed
      const user1DmUnsub = dmUnsubscribeFns.get("user-1");
      expect(user1DmUnsub).toHaveBeenCalled();
    });

    it("should unsubscribe from server when last user disconnects", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const serverUnsub = serverUnsubscribeFns.get(serverId1);
      const gameUnsub = gameUnsubscribeFns.get(serverId1);

      // Remove user-1
      await removeConnection("user-1");
      expect(serverUnsub).not.toHaveBeenCalled();

      // Remove user-2 (last user)
      await removeConnection("user-2");

      // Now server subscriptions SHOULD be unsubscribed
      expect(serverUnsub).toHaveBeenCalled();
      expect(gameUnsub).toHaveBeenCalled();
    });

    it("should handle user connecting to multiple servers", async () => {
      const ws1 = createMockWs("user-1");

      // User connects to both servers
      await addTrackedConnection("user-1", "User One", ws1, [
        serverId1,
        serverId2,
      ]);

      expect(subscribeToServer).toHaveBeenCalledTimes(2);
      expect(subscribeToGameEvents).toHaveBeenCalledTimes(2);

      const server1Unsub = serverUnsubscribeFns.get(serverId1);
      const server2Unsub = serverUnsubscribeFns.get(serverId2);

      // Remove the user
      await removeConnection("user-1");

      // Both server subscriptions should be cleaned up
      expect(server1Unsub).toHaveBeenCalled();
      expect(server2Unsub).toHaveBeenCalled();
    });
  });

  describe("broadcast behavior", () => {
    it("should broadcast to all users in a server", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);
      await addTrackedConnection("user-3", "User Three", ws3, [serverId2]); // Different server

      const testEvent = { type: "test", data: "hello" };
      broadcastToServer(serverId1, testEvent);

      // Users in server-1 should receive the message
      expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
      expect(ws2.send).toHaveBeenCalledWith(JSON.stringify(testEvent));

      // User in server-2 should NOT receive the message
      expect(ws3.send).not.toHaveBeenCalled();
    });

    it("should exclude specified user from broadcast", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const testEvent = { type: "test", data: "hello" };
      broadcastToServer(serverId1, testEvent, "user-1");

      // user-1 should be excluded
      expect(ws1.send).not.toHaveBeenCalled();
      // user-2 should receive
      expect(ws2.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
    });

    it("should send directly to specific user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const testEvent = { type: "test", data: "private" };
      sendToUser("user-1", testEvent);

      expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
      expect(ws2.send).not.toHaveBeenCalled();
    });
  });

  describe("connection management", () => {
    it("should replace existing connection for same user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-1"); // Same user, new connection

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Connect again with new WebSocket
      await addTrackedConnection("user-1", "User One", ws2, [serverId1]);

      // Should still only have one connection
      expect(getStats().totalConnections).toBe(1);

      // New WebSocket should be used
      const conn = getConnection("user-1");
      expect(conn?.ws).toBe(ws2);
    });

    it("should track connection status correctly", async () => {
      const ws1 = createMockWs("user-1");

      expect(isConnected("user-1")).toBe(false);

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      expect(isConnected("user-1")).toBe(true);

      await removeConnection("user-1");
      expect(isConnected("user-1")).toBe(false);
    });

    it("should handle removeConnection for non-existent user", async () => {
      // Should not throw
      await expect(removeConnection("non-existent")).resolves.not.toThrow();
    });
  });

  describe("dynamic server membership updates", () => {
    it("should subscribe connected user to newly joined server without reconnect", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      expect(subscribeToServer).toHaveBeenCalledTimes(1);

      await addUserToServer("user-1", serverId2);

      expect(subscribeToServer).toHaveBeenCalledTimes(2);
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId2,
        expect.any(Function),
      );

      const conn = getConnection("user-1");
      expect(conn?.serverIds.has(serverId2)).toBe(true);

      broadcastToServer(serverId2, { type: "channel:create" });
      expect(ws1.send).toHaveBeenCalledWith(
        JSON.stringify({ type: "channel:create" }),
      );
    });

    it("should unsubscribe server when user leaves and is the last connected user", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addUserToServer("user-1", serverId2);

      const server2Unsub = serverUnsubscribeFns.get(serverId2);
      const gameServer2Unsub = gameUnsubscribeFns.get(serverId2);
      expect(server2Unsub).toBeDefined();
      expect(gameServer2Unsub).toBeDefined();

      removeUserFromServer("user-1", serverId2);

      expect(server2Unsub).toHaveBeenCalled();
      expect(gameServer2Unsub).toHaveBeenCalled();

      // No longer receives server-2 events
      broadcastToServer(serverId2, { type: "category:create" });
      expect(ws1.send).not.toHaveBeenCalledWith(
        JSON.stringify({ type: "category:create" }),
      );
    });
  });

  describe("channel management", () => {
    it("should track users in channels", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const channelId = "channel-1";
      joinChannel("user-1", channelId);
      joinChannel("user-2", channelId);

      const users = getChannelUsers(channelId);
      expect(users).toContain("user-1");
      expect(users).toContain("user-2");
      expect(users).toHaveLength(2);
    });

    it("should remove user from channels on disconnect", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      const channelId = "channel-1";
      joinChannel("user-1", channelId);

      expect(getChannelUsers(channelId)).toContain("user-1");

      await removeConnection("user-1");

      expect(getChannelUsers(channelId)).not.toContain("user-1");
    });

    it("should handle leaveChannel", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      const channelId = "channel-1";
      joinChannel("user-1", channelId);
      expect(getChannelUsers(channelId)).toContain("user-1");

      leaveChannel("user-1", channelId);
      expect(getChannelUsers(channelId)).not.toContain("user-1");
    });
  });

  describe("stats", () => {
    it("should return accurate connection stats", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      expect(getStats()).toEqual({
        totalConnections: 0,
        serverCount: 0,
        channelCount: 0,
      });

      await addTrackedConnection("user-1", "User One", ws1, [
        serverId1,
        serverId2,
      ]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      expect(getStats()).toEqual({
        totalConnections: 2,
        serverCount: 2, // server-1 and server-2
        channelCount: 0,
      });

      joinChannel("user-1", "channel-1");
      expect(getStats().channelCount).toBe(1);
    });
  });

  describe("error handling", () => {
    it("should rollback connection if subscribeToServer fails", async () => {
      vi.mocked(subscribeToServer).mockRejectedValueOnce(
        new Error("Redis failed"),
      );
      const ws1 = createMockWs("user-1");

      await expect(
        addConnection("user-1", "User One", ws1, [serverId1]),
      ).rejects.toThrow("Redis failed");

      // Verify rollback: user not connected, no orphaned server tracking
      expect(isConnected("user-1")).toBe(false);
      expect(getStats().serverCount).toBe(0);
      expect(getStats().totalConnections).toBe(0);
    });

    it("should rollback connection if subscribeToGameEvents fails", async () => {
      vi.mocked(subscribeToGameEvents).mockRejectedValueOnce(
        new Error("Game events failed"),
      );
      const ws1 = createMockWs("user-1");

      await expect(
        addConnection("user-1", "User One", ws1, [serverId1]),
      ).rejects.toThrow("Game events failed");

      // Verify rollback: user not connected, no orphaned subscriptions
      expect(isConnected("user-1")).toBe(false);
      expect(getStats().serverCount).toBe(0);
    });

    it("should handle ws.send() errors gracefully during broadcast", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      ws1.send = vi.fn().mockImplementation(() => {
        throw new Error("Connection closed");
      });

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Should not throw, just log error and continue to other users
      expect(() =>
        broadcastToServer(serverId1, { type: "test" }),
      ).not.toThrow();

      // user-2 should still receive the message
      expect(ws2.send).toHaveBeenCalled();
    });

    it("should handle unsubscribe errors gracefully during disconnect", async () => {
      const ws1 = createMockWs("user-1");
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Make the unsubscribe function throw
      const serverUnsub = serverUnsubscribeFns.get(serverId1);
      serverUnsub?.mockImplementation(() => {
        throw new Error("Unsubscribe failed");
      });

      // Should not throw, just log error
      await expect(removeConnection("user-1")).resolves.not.toThrow();
      connectedUsers.delete("user-1"); // Already removed

      // Connection should still be cleaned up
      expect(isConnected("user-1")).toBe(false);
    });
  });

  describe("concurrent connections", () => {
    it("should handle concurrent connections to same server without duplicate subscriptions", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      // Connect multiple users simultaneously
      await Promise.all([
        addTrackedConnection("user-1", "User One", ws1, [serverId1]),
        addTrackedConnection("user-2", "User Two", ws2, [serverId1]),
        addTrackedConnection("user-3", "User Three", ws3, [serverId1]),
      ]);

      // Should still only have ONE subscription per server due to atomic check
      // Note: In Node.js single-threaded model, this is guaranteed, but the
      // atomic check protects against async gaps in the subscription setup
      expect(subscribeToServer).toHaveBeenCalledTimes(1);
      expect(subscribeToGameEvents).toHaveBeenCalledTimes(1);

      // All users should be connected
      expect(getStats().totalConnections).toBe(3);
      expect(getStats().serverCount).toBe(1);
    });

    it("should handle rapid reconnection of same user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-1");

      // First connection
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Rapid reconnection with new websocket
      await addTrackedConnection("user-1", "User One", ws2, [serverId1]);

      // Should have one connection with the new websocket
      expect(getStats().totalConnections).toBe(1);
      const conn = getConnection("user-1");
      expect(conn?.ws).toBe(ws2);

      // Server subscription count may vary due to removal/re-add,
      // but should end with exactly one active subscription
      expect(getStats().serverCount).toBe(1);
    });
  });
});
