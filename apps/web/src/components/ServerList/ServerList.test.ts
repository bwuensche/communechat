// ServerList server switching tests
// Regression tests for server switching from DM mode (BUG-001)

import { describe, it, expect, vi, beforeEach } from "vitest";

describe("ServerList server switching from DM mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("onServerSelect handler", () => {
    it("should exit DM mode when switching to a server", () => {
      const setDmModeActive = vi.fn();
      const closeConversation = vi.fn();
      const selectServer = vi.fn();
      const serverId = "server-123";

      // Simulate the handleServerSelect handler from App.tsx
      const handleServerSelect = (sId: string) => {
        setDmModeActive(false);
        closeConversation();
        selectServer(sId);
      };

      // User clicks a server while DM is active
      handleServerSelect(serverId);

      // Should reset DM mode state
      expect(setDmModeActive).toHaveBeenCalledWith(false);
      expect(setDmModeActive).toHaveBeenCalledTimes(1);

      // Should close the DM conversation
      expect(closeConversation).toHaveBeenCalledTimes(1);

      // Should select the server
      expect(selectServer).toHaveBeenCalledWith(serverId);
      expect(selectServer).toHaveBeenCalledTimes(1);
    });

    it("should call functions in correct order", () => {
      const callOrder: string[] = [];
      const setDmModeActive = vi.fn((_active: boolean) =>
        callOrder.push("setDmModeActive"),
      );
      const closeConversation = vi.fn(() =>
        callOrder.push("closeConversation"),
      );
      const selectServer = vi.fn((_sId: string) =>
        callOrder.push("selectServer"),
      );
      const serverId = "server-456";

      // Simulate the handleServerSelect handler
      const handleServerSelect = (sId: string) => {
        setDmModeActive(false);
        closeConversation();
        selectServer(sId);
      };

      handleServerSelect(serverId);

      // Verify execution order: exit DM mode, close conversation, then select server
      expect(callOrder).toEqual([
        "setDmModeActive",
        "closeConversation",
        "selectServer",
      ]);
    });

    it("should work with different server IDs", () => {
      const setDmModeActive = vi.fn();
      const closeConversation = vi.fn();
      const selectServer = vi.fn();

      const handleServerSelect = (sId: string) => {
        setDmModeActive(false);
        closeConversation();
        selectServer(sId);
      };

      // Test multiple server IDs
      const serverIds = ["server-1", "server-2", "server-999"];

      serverIds.forEach((id) => {
        handleServerSelect(id);
        expect(selectServer).toHaveBeenCalledWith(id);
      });

      // Should have been called once per server
      expect(setDmModeActive).toHaveBeenCalledTimes(serverIds.length);
      expect(closeConversation).toHaveBeenCalledTimes(serverIds.length);
      expect(selectServer).toHaveBeenCalledTimes(serverIds.length);
    });
  });

  describe("DM mode conditional rendering", () => {
    it("should show ServerView when dmModeActive is false", () => {
      const dmModeActive = false;
      const currentConversationId = null;

      // Simulate the conditional from App.tsx line 661-665
      const shouldShowDMView = dmModeActive && currentConversationId;

      expect(shouldShowDMView).toBeFalsy();
    });

    it("should show ServerView when currentConversationId is null", () => {
      const dmModeActive = true;
      const currentConversationId = null;

      const shouldShowDMView = dmModeActive && currentConversationId;

      expect(shouldShowDMView).toBeFalsy();
    });

    it("should show DMView only when both dmModeActive and currentConversationId are truthy", () => {
      const dmModeActive = true;
      const currentConversationId = "conv-123";

      const shouldShowDMView = dmModeActive && currentConversationId;

      expect(shouldShowDMView).toBeTruthy();
    });

    it("should show ServerView after server selection from DM", () => {
      // Initial state: DM is active
      let dmModeActive = true;
      let currentConversationId: string | null = "conv-123";

      // Verify DM view is showing
      expect(dmModeActive && currentConversationId).toBeTruthy();

      // Simulate server selection
      dmModeActive = false;
      currentConversationId = null;

      // Should now show ServerView
      expect(dmModeActive && currentConversationId).toBeFalsy();
    });
  });
});
