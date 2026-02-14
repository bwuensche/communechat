/**
 * Channel Store Tests
 * Tests for channel store including setCurrentChannel for server switch
 * and real-time channel/category CRUD event handlers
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

// Mock WebSocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: vi.fn(),
  },
}));

import { useChannelStore, setupChannelHandlers } from "./channels";
import { useWebSocketStore } from "./websocket";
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
        createdAt: new Date(),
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
        createdAt: new Date(),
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
            createdAt: new Date(),
            channels: [
              {
                id: "ch-old",
                name: "old-channel",
                type: "text",
                serverId: "server-old",
                categoryId: "cat-old",
                position: 0,
                topic: null,
                createdAt: new Date(),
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
        createdAt: new Date(),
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
        createdAt: new Date(),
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
        createdAt: new Date(),
      };

      useChannelStore.setState({
        categories: [
          {
            id: "cat-1",
            name: "Category",
            serverId: "server-1",
            position: 0,
            createdAt: new Date(),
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
        createdAt: new Date(),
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
        createdAt: new Date(),
      };

      useChannelStore.setState({
        uncategorized: [channel],
        currentChannel: channel,
      });

      useChannelStore.getState().selectChannel(null);

      expect(useChannelStore.getState().currentChannel).toBeNull();
    });
  });

  describe("setupChannelHandlers", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let mockAddHandler: any;
    let mockRemoveHandler: ReturnType<typeof vi.fn>;
    let handlers: Map<string, (data: unknown) => void>;

    beforeEach(() => {
      handlers = new Map();
      mockAddHandler = vi.fn(
        (type: string, handler: (data: unknown) => void) => {
          handlers.set(type, handler);
        },
      );
      mockRemoveHandler = vi.fn();

      (useWebSocketStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
        addHandler: mockAddHandler,
        removeHandler: mockRemoveHandler,
      });
    });

    it("should register all 7 channel/category handlers", () => {
      const cleanup = setupChannelHandlers();

      expect(mockAddHandler).toHaveBeenCalledTimes(7);
      expect(mockAddHandler).toHaveBeenCalledWith(
        "channel:create",
        expect.any(Function),
      );
      expect(mockAddHandler).toHaveBeenCalledWith(
        "channel:update",
        expect.any(Function),
      );
      expect(mockAddHandler).toHaveBeenCalledWith(
        "channel:delete",
        expect.any(Function),
      );
      expect(mockAddHandler).toHaveBeenCalledWith(
        "category:create",
        expect.any(Function),
      );
      expect(mockAddHandler).toHaveBeenCalledWith(
        "category:update",
        expect.any(Function),
      );
      expect(mockAddHandler).toHaveBeenCalledWith(
        "category:delete",
        expect.any(Function),
      );
      expect(mockAddHandler).toHaveBeenCalledWith(
        "channels:reorder",
        expect.any(Function),
      );

      cleanup();

      expect(mockRemoveHandler).toHaveBeenCalledTimes(7);
    });

    describe("channel:create handler", () => {
      it("should add a new channel to uncategorized when no categoryId", () => {
        setupChannelHandlers();
        const handler = handlers.get("channel:create")!;

        handler({
          type: "channel:create",
          serverId: "server-1",
          channelId: "ch-new",
          name: "new-channel",
          channelType: "text",
          categoryId: null,
          topic: "A topic",
          position: 0,
        });

        const state = useChannelStore.getState();
        expect(state.uncategorized).toHaveLength(1);
        const ch = state.uncategorized[0]!;
        expect(ch.id).toBe("ch-new");
        expect(ch.name).toBe("new-channel");
        expect(ch.topic).toBe("A topic");
      });

      it("should add a new channel to category when categoryId is set", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "General",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [],
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:create")!;

        handler({
          type: "channel:create",
          serverId: "server-1",
          channelId: "ch-new",
          name: "new-channel",
          channelType: "voice",
          categoryId: "cat-1",
          topic: null,
          position: 1,
        });

        const state = useChannelStore.getState();
        const cat = state.categories[0]!;
        expect(cat.channels).toHaveLength(1);
        const ch = cat.channels[0]!;
        expect(ch.id).toBe("ch-new");
        expect(ch.type).toBe("voice");
      });

      it("should be idempotent - skip if channel already exists in uncategorized", () => {
        const existingChannel: Channel = {
          id: "ch-existing",
          name: "existing",
          type: "text",
          serverId: "server-1",
          categoryId: null,
          position: 0,
          topic: null,
          createdAt: new Date(),
        };
        useChannelStore.setState({ uncategorized: [existingChannel] });

        setupChannelHandlers();
        const handler = handlers.get("channel:create")!;

        handler({
          type: "channel:create",
          serverId: "server-1",
          channelId: "ch-existing",
          name: "existing",
          channelType: "text",
          categoryId: null,
          topic: null,
          position: 0,
        });

        expect(useChannelStore.getState().uncategorized).toHaveLength(1);
      });

      it("should be idempotent - skip if channel already exists in category", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Cat",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [
                {
                  id: "ch-existing",
                  name: "existing",
                  type: "text",
                  serverId: "server-1",
                  categoryId: "cat-1",
                  position: 0,
                  topic: null,
                  createdAt: new Date(),
                },
              ],
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:create")!;

        handler({
          type: "channel:create",
          serverId: "server-1",
          channelId: "ch-existing",
          name: "existing",
          channelType: "text",
          categoryId: "cat-1",
          topic: null,
          position: 0,
        });

        expect(useChannelStore.getState().categories[0]!.channels).toHaveLength(
          1,
        );
      });
    });

    describe("channel:update handler", () => {
      it("should update a channel in place (same category)", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Cat",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [
                {
                  id: "ch-1",
                  name: "old-name",
                  type: "text",
                  serverId: "server-1",
                  categoryId: "cat-1",
                  position: 0,
                  topic: null,
                  createdAt: new Date("2024-01-01"),
                },
              ],
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:update")!;

        handler({
          type: "channel:update",
          serverId: "server-1",
          channelId: "ch-1",
          name: "new-name",
          channelType: "text",
          categoryId: "cat-1",
          topic: "New topic",
          position: 0,
        });

        const state = useChannelStore.getState();
        const cat = state.categories[0]!;
        expect(cat.channels).toHaveLength(1);
        const ch = cat.channels[0]!;
        expect(ch.name).toBe("new-name");
        expect(ch.topic).toBe("New topic");
        // Preserved original createdAt
        expect(ch.createdAt).toEqual(new Date("2024-01-01"));
      });

      it("should move a channel from uncategorized to category", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Cat",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [],
            },
          ],
          uncategorized: [
            {
              id: "ch-1",
              name: "general",
              type: "text",
              serverId: "server-1",
              categoryId: null,
              position: 0,
              topic: null,
              createdAt: new Date(),
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:update")!;

        handler({
          type: "channel:update",
          serverId: "server-1",
          channelId: "ch-1",
          name: "general",
          channelType: "text",
          categoryId: "cat-1",
          topic: null,
          position: 0,
        });

        const state = useChannelStore.getState();
        expect(state.uncategorized).toHaveLength(0);
        const cat = state.categories[0]!;
        expect(cat.channels).toHaveLength(1);
        expect(cat.channels[0]!.id).toBe("ch-1");
      });

      it("should update currentChannel if it was the updated channel", () => {
        const channel: Channel = {
          id: "ch-1",
          name: "general",
          type: "text",
          serverId: "server-1",
          categoryId: null,
          position: 0,
          topic: null,
          createdAt: new Date(),
        };
        useChannelStore.setState({
          uncategorized: [channel],
          currentChannel: channel,
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:update")!;

        handler({
          type: "channel:update",
          serverId: "server-1",
          channelId: "ch-1",
          name: "renamed",
          channelType: "text",
          categoryId: null,
          topic: "New topic",
          position: 0,
        });

        expect(useChannelStore.getState().currentChannel?.name).toBe("renamed");
        expect(useChannelStore.getState().currentChannel?.topic).toBe(
          "New topic",
        );
      });
    });

    describe("channel:delete handler", () => {
      it("should remove channel from uncategorized", () => {
        useChannelStore.setState({
          uncategorized: [
            {
              id: "ch-1",
              name: "general",
              type: "text",
              serverId: "server-1",
              categoryId: null,
              position: 0,
              topic: null,
              createdAt: new Date(),
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:delete")!;

        handler({
          type: "channel:delete",
          serverId: "server-1",
          channelId: "ch-1",
        });

        expect(useChannelStore.getState().uncategorized).toHaveLength(0);
      });

      it("should remove channel from category", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Cat",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [
                {
                  id: "ch-1",
                  name: "general",
                  type: "text",
                  serverId: "server-1",
                  categoryId: "cat-1",
                  position: 0,
                  topic: null,
                  createdAt: new Date(),
                },
              ],
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:delete")!;

        handler({
          type: "channel:delete",
          serverId: "server-1",
          channelId: "ch-1",
        });

        expect(useChannelStore.getState().categories[0]!.channels).toHaveLength(
          0,
        );
      });

      it("should clear currentChannel if deleted channel was selected", () => {
        const channel: Channel = {
          id: "ch-1",
          name: "general",
          type: "text",
          serverId: "server-1",
          categoryId: null,
          position: 0,
          topic: null,
          createdAt: new Date(),
        };
        useChannelStore.setState({
          uncategorized: [channel],
          currentChannel: channel,
        });

        setupChannelHandlers();
        const handler = handlers.get("channel:delete")!;

        handler({
          type: "channel:delete",
          serverId: "server-1",
          channelId: "ch-1",
        });

        expect(useChannelStore.getState().currentChannel).toBeNull();
      });
    });

    describe("category:create handler", () => {
      it("should add a new empty category", () => {
        setupChannelHandlers();
        const handler = handlers.get("category:create")!;

        handler({
          type: "category:create",
          serverId: "server-1",
          categoryId: "cat-new",
          name: "New Category",
          position: 0,
        });

        const state = useChannelStore.getState();
        expect(state.categories).toHaveLength(1);
        const cat = state.categories[0]!;
        expect(cat.id).toBe("cat-new");
        expect(cat.name).toBe("New Category");
        expect(cat.channels).toEqual([]);
      });

      it("should be idempotent - skip if category already exists", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-existing",
              name: "Existing",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [],
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("category:create")!;

        handler({
          type: "category:create",
          serverId: "server-1",
          categoryId: "cat-existing",
          name: "Existing",
          position: 0,
        });

        expect(useChannelStore.getState().categories).toHaveLength(1);
      });
    });

    describe("category:update handler", () => {
      it("should update category name and position", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Old Name",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [],
            },
          ],
        });

        setupChannelHandlers();
        const handler = handlers.get("category:update")!;

        handler({
          type: "category:update",
          serverId: "server-1",
          categoryId: "cat-1",
          name: "New Name",
          position: 5,
        });

        const state = useChannelStore.getState();
        expect(state.categories[0]!.name).toBe("New Name");
        expect(state.categories[0]!.position).toBe(5);
      });
    });

    describe("category:delete handler", () => {
      it("should remove category and move its channels to uncategorized", () => {
        const channel: Channel = {
          id: "ch-1",
          name: "general",
          type: "text",
          serverId: "server-1",
          categoryId: "cat-1",
          position: 0,
          topic: null,
          createdAt: new Date(),
        };
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Cat",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [channel],
            },
          ],
          uncategorized: [],
        });

        setupChannelHandlers();
        const handler = handlers.get("category:delete")!;

        handler({
          type: "category:delete",
          serverId: "server-1",
          categoryId: "cat-1",
        });

        const state = useChannelStore.getState();
        expect(state.categories).toHaveLength(0);
        expect(state.uncategorized).toHaveLength(1);
        const ch = state.uncategorized[0]!;
        expect(ch.id).toBe("ch-1");
        expect(ch.categoryId).toBeNull();
      });

      it("should remove empty category without issues", () => {
        useChannelStore.setState({
          categories: [
            {
              id: "cat-1",
              name: "Empty Cat",
              serverId: "server-1",
              position: 0,
              createdAt: new Date(),
              channels: [],
            },
          ],
          uncategorized: [],
        });

        setupChannelHandlers();
        const handler = handlers.get("category:delete")!;

        handler({
          type: "category:delete",
          serverId: "server-1",
          categoryId: "cat-1",
        });

        const state = useChannelStore.getState();
        expect(state.categories).toHaveLength(0);
        expect(state.uncategorized).toHaveLength(0);
      });
    });
  });
});
