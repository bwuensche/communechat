/**
 * Channel Store Tests
 * Tests for channel store including setCurrentChannel for server switch
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock BroadcastChannel before importing stores
vi.stubGlobal(
  "BroadcastChannel",
  vi.fn().mockImplementation(() => ({
    postMessage: vi.fn(),
    onmessage: null,
    close: vi.fn(),
  })),
);

// Mock fetch
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

import { useChannelStore } from "./channels";
import type { Channel } from "@commune/types";

describe("channel store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useChannelStore.setState({
      categories: [],
      uncategorized: [],
      currentChannel: null,
      channelOverrides: new Map(),
      loading: false,
      error: null,
    });
  });

  describe("setCurrentChannel", () => {
    it("should directly set the current channel without lookup", () => {
      const channel: Channel = {
        id: "ch-1",
        name: "general",
        type: "text",
        serverId: "server-1",
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      useChannelStore.getState().setCurrentChannel(channel);

      expect(useChannelStore.getState().currentChannel).toEqual(channel);
    });

    it("should set channel even when categories/uncategorized are empty", () => {
      // This is the key regression test - the bug was that selectChannel
      // couldn't find the channel when the store had old server's channels
      const channel: Channel = {
        id: "ch-new",
        name: "new-channel",
        type: "text",
        serverId: "server-2",
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Store is empty (simulating state before channels are fetched for new server)
      expect(useChannelStore.getState().categories).toEqual([]);
      expect(useChannelStore.getState().uncategorized).toEqual([]);

      // setCurrentChannel should still work (unlike selectChannel which would fail)
      useChannelStore.getState().setCurrentChannel(channel);

      expect(useChannelStore.getState().currentChannel).toEqual(channel);
    });

    it("should set channel even when store has different server channels", () => {
      // Simulate the race condition: store has OLD server's channels
      useChannelStore.setState({
        categories: [
          {
            id: "cat-old",
            name: "Old Category",
            serverId: "server-old",
            position: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            channels: [
              {
                id: "ch-old",
                name: "old-channel",
                type: "text",
                serverId: "server-old",
                categoryId: "cat-old",
                position: 0,
                topic: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          },
        ],
        uncategorized: [],
      });

      // New channel from different server
      const newChannel: Channel = {
        id: "ch-new",
        name: "new-channel",
        type: "text",
        serverId: "server-new",
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // setCurrentChannel should work even though ch-new isn't in the store
      useChannelStore.getState().setCurrentChannel(newChannel);

      expect(useChannelStore.getState().currentChannel).toEqual(newChannel);
    });

    it("should allow setting channel to null", () => {
      const channel: Channel = {
        id: "ch-1",
        name: "general",
        type: "text",
        serverId: "server-1",
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Set a channel first
      useChannelStore.getState().setCurrentChannel(channel);
      expect(useChannelStore.getState().currentChannel).toEqual(channel);

      // Then clear it
      useChannelStore.getState().setCurrentChannel(null);
      expect(useChannelStore.getState().currentChannel).toBeNull();
    });
  });

  describe("selectChannel", () => {
    it("should find channel in categories and set it", () => {
      const channel: Channel = {
        id: "ch-1",
        name: "general",
        type: "text",
        serverId: "server-1",
        categoryId: "cat-1",
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      useChannelStore.setState({
        categories: [
          {
            id: "cat-1",
            name: "Category",
            serverId: "server-1",
            position: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            channels: [channel],
          },
        ],
      });

      useChannelStore.getState().selectChannel("ch-1");

      expect(useChannelStore.getState().currentChannel).toEqual(channel);
    });

    it("should find channel in uncategorized and set it", () => {
      const channel: Channel = {
        id: "ch-1",
        name: "general",
        type: "text",
        serverId: "server-1",
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      useChannelStore.setState({
        uncategorized: [channel],
      });

      useChannelStore.getState().selectChannel("ch-1");

      expect(useChannelStore.getState().currentChannel).toEqual(channel);
    });

    it("should not find channel if ID does not exist in store", () => {
      // This demonstrates the bug that setCurrentChannel fixes
      useChannelStore.setState({
        categories: [],
        uncategorized: [],
        currentChannel: null,
      });

      useChannelStore.getState().selectChannel("non-existent");

      // Channel remains null because selectChannel can't find it
      expect(useChannelStore.getState().currentChannel).toBeNull();
    });

    it("should set currentChannel to null when called with null", () => {
      const channel: Channel = {
        id: "ch-1",
        name: "general",
        type: "text",
        serverId: "server-1",
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      useChannelStore.setState({
        uncategorized: [channel],
        currentChannel: channel,
      });

      useChannelStore.getState().selectChannel(null);

      expect(useChannelStore.getState().currentChannel).toBeNull();
    });
  });
});
