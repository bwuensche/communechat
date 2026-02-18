// Stream store tests (F014 - Live Streaming)

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useStreamStore } from "./stream";

// Mock the livekitService
vi.mock("../services/livekit", () => ({
  livekitService: {
    setScreenShareEnabled: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock the websocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      send: vi.fn(),
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

// Mock the auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({
      user: { id: "test-user-id", username: "testuser" },
    }),
  },
}));

// Mock API utilities
vi.mock("../lib/api", () => ({
  getCsrfToken: () => "test-token",
  CSRF_HEADER_NAME: "X-CSRF-Token",
  handleIfRateLimited: async () => {},
}));

// Mock fetch
global.fetch = vi.fn() as any;

describe("Stream Store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useStreamStore.setState({
      currentStream: null,
      currentChannelId: null,
      isStreaming: false,
      isViewing: false,
      viewers: [],
      viewerCount: 0,
      chatMessages: [],
      loading: false,
      error: null,
      chatInputVisible: true,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("should have correct initial values", () => {
      const state = useStreamStore.getState();

      expect(state.currentStream).toBeNull();
      expect(state.currentChannelId).toBeNull();
      expect(state.isStreaming).toBe(false);
      expect(state.isViewing).toBe(false);
      expect(state.viewers).toEqual([]);
      expect(state.viewerCount).toBe(0);
      expect(state.chatMessages).toEqual([]);
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
      expect(state.chatInputVisible).toBe(true);
    });
  });

  describe("startStream", () => {
    it("should start stream successfully", async () => {
      const mockStream = {
        channelId: "channel1",
        streamerId: "test-user-id",
        streamerUsername: "testuser",
        title: "Test Stream",
        quality: "1080p30",
        startedAt: new Date().toISOString(),
        viewerCount: 0,
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ stream: mockStream }),
      });

      const { startStream } = useStreamStore.getState();
      await startStream("channel1", "Test Stream", "1080p30");

      const state = useStreamStore.getState();
      expect(state.isStreaming).toBe(true);
      expect(state.isViewing).toBe(false);
      expect(state.currentChannelId).toBe("channel1");
      expect(state.currentStream?.title).toBe("Test Stream");
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
    });

    it("should set error on failure", async () => {
      (global.fetch as any).mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ message: "Failed to start stream" }),
      });

      const { startStream } = useStreamStore.getState();
      await startStream("channel1", "Test Stream");

      const state = useStreamStore.getState();
      expect(state.isStreaming).toBe(false);
      expect(state.error).toBe("Failed to start stream");
      expect(state.loading).toBe(false);
    });

    it("should enable LiveKit screen share", async () => {
      const { livekitService } = await import("../services/livekit");

      const mockStream = {
        channelId: "channel1",
        streamerId: "test-user-id",
        streamerUsername: "testuser",
        title: "Test Stream",
        quality: "1080p60",
        startedAt: new Date().toISOString(),
        viewerCount: 0,
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ stream: mockStream }),
      });

      const { startStream } = useStreamStore.getState();
      await startStream("channel1", "Test Stream", "1080p60");

      expect(livekitService.setScreenShareEnabled).toHaveBeenCalledWith(true, {
        quality: "1080p60",
      });
    });
  });

  describe("endStream", () => {
    it("should end stream and reset state", async () => {
      // Setup initial streaming state
      useStreamStore.setState({
        currentStream: {
          channelId: "channel1",
          streamerId: "test-user-id",
          streamerUsername: "testuser",
          title: "Test Stream",
          quality: "1080p30",
          startedAt: new Date(),
          viewerCount: 2,
        },
        currentChannelId: "channel1",
        isStreaming: true,
        viewers: [
          {
            userId: "viewer1",
            username: "Viewer",
            avatarUrl: null,
            joinedAt: new Date(),
          },
        ],
        viewerCount: 1,
        chatMessages: [
          {
            id: "msg1",
            channelId: "channel1",
            authorId: "viewer1",
            authorUsername: "Viewer",
            authorAvatarUrl: null,
            content: "Hello",
            createdAt: new Date(),
          },
        ],
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const { endStream } = useStreamStore.getState();
      await endStream();

      const state = useStreamStore.getState();
      expect(state.currentStream).toBeNull();
      expect(state.currentChannelId).toBeNull();
      expect(state.isStreaming).toBe(false);
      expect(state.viewers).toEqual([]);
      expect(state.viewerCount).toBe(0);
      expect(state.chatMessages).toEqual([]);
    });

    it("should do nothing when not streaming", async () => {
      const { endStream } = useStreamStore.getState();
      await endStream();

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("should disable LiveKit screen share", async () => {
      const { livekitService } = await import("../services/livekit");

      useStreamStore.setState({
        currentChannelId: "channel1",
        isStreaming: true,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const { endStream } = useStreamStore.getState();
      await endStream();

      expect(livekitService.setScreenShareEnabled).toHaveBeenCalledWith(false);
    });
  });

  describe("joinStream", () => {
    it("should join stream successfully", async () => {
      const mockResponse = {
        stream: {
          channelId: "channel1",
          streamerId: "streamer-id",
          streamerUsername: "Streamer",
          title: "Test Stream",
          quality: "1080p30",
          startedAt: new Date().toISOString(),
          viewerCount: 1,
        },
        viewers: [
          {
            userId: "test-user-id",
            username: "testuser",
            avatarUrl: null,
            joinedAt: new Date().toISOString(),
          },
        ],
        chat: [],
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      });

      const { joinStream } = useStreamStore.getState();
      await joinStream("channel1");

      const state = useStreamStore.getState();
      expect(state.isViewing).toBe(true);
      expect(state.isStreaming).toBe(false);
      expect(state.currentChannelId).toBe("channel1");
      expect(state.viewers).toHaveLength(1);
    });

    it("should set error on failure", async () => {
      (global.fetch as any).mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ message: "Stream is full" }),
      });

      const { joinStream } = useStreamStore.getState();
      await joinStream("channel1");

      const state = useStreamStore.getState();
      expect(state.isViewing).toBe(false);
      expect(state.error).toBe("Stream is full");
    });
  });

  describe("leaveStream", () => {
    it("should leave stream and reset state", async () => {
      useStreamStore.setState({
        currentStream: {
          channelId: "channel1",
          streamerId: "streamer-id",
          streamerUsername: "Streamer",
          title: "Test Stream",
          quality: "1080p30",
          startedAt: new Date(),
          viewerCount: 5,
        },
        currentChannelId: "channel1",
        isViewing: true,
        viewers: [],
        viewerCount: 5,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const { leaveStream } = useStreamStore.getState();
      await leaveStream();

      const state = useStreamStore.getState();
      expect(state.currentStream).toBeNull();
      expect(state.currentChannelId).toBeNull();
      expect(state.isViewing).toBe(false);
    });

    it("should do nothing when not viewing", async () => {
      const { leaveStream } = useStreamStore.getState();
      await leaveStream();

      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe("sendChatMessage", () => {
    it("should send chat message when streaming", async () => {
      useStreamStore.setState({
        currentChannelId: "channel1",
        isStreaming: true,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            message: {
              id: "msg1",
              channelId: "channel1",
              authorId: "test-user-id",
              authorUsername: "testuser",
              content: "Hello!",
              createdAt: new Date().toISOString(),
            },
          }),
      });

      const { sendChatMessage } = useStreamStore.getState();
      await sendChatMessage("Hello!");

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/v1/voice/channel1/stream/chat",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ content: "Hello!" }),
        }),
      );
    });

    it("should send chat message when viewing", async () => {
      useStreamStore.setState({
        currentChannelId: "channel1",
        isViewing: true,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            message: {
              id: "msg1",
              channelId: "channel1",
              authorId: "test-user-id",
              authorUsername: "testuser",
              content: "Hello!",
              createdAt: new Date().toISOString(),
            },
          }),
      });

      const { sendChatMessage } = useStreamStore.getState();
      await sendChatMessage("Hello!");

      expect(global.fetch).toHaveBeenCalled();
    });

    it("should do nothing when not in stream", async () => {
      const { sendChatMessage } = useStreamStore.getState();
      await sendChatMessage("Hello!");

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("should set error on failure", async () => {
      useStreamStore.setState({
        currentChannelId: "channel1",
        isStreaming: true,
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ message: "Rate limited" }),
      });

      const { sendChatMessage } = useStreamStore.getState();
      await sendChatMessage("Hello!");

      const state = useStreamStore.getState();
      expect(state.error).toBe("Rate limited");
    });
  });

  describe("toggleChatInput", () => {
    it("should toggle chat input visibility", () => {
      expect(useStreamStore.getState().chatInputVisible).toBe(true);

      useStreamStore.getState().toggleChatInput();
      expect(useStreamStore.getState().chatInputVisible).toBe(false);

      useStreamStore.getState().toggleChatInput();
      expect(useStreamStore.getState().chatInputVisible).toBe(true);
    });
  });

  describe("clearError", () => {
    it("should clear error", () => {
      useStreamStore.setState({ error: "Some error" });

      useStreamStore.getState().clearError();

      expect(useStreamStore.getState().error).toBeNull();
    });
  });

  describe("reset", () => {
    it("should reset all state", () => {
      useStreamStore.setState({
        currentStream: {
          channelId: "channel1",
          streamerId: "streamer-id",
          streamerUsername: "Streamer",
          title: "Test",
          quality: "1080p30",
          startedAt: new Date(),
          viewerCount: 5,
        },
        currentChannelId: "channel1",
        isStreaming: true,
        isViewing: false,
        viewers: [
          {
            userId: "v1",
            username: "V1",
            avatarUrl: null,
            joinedAt: new Date(),
          },
        ],
        viewerCount: 5,
        chatMessages: [
          {
            id: "m1",
            channelId: "channel1",
            authorId: "a1",
            authorUsername: "A1",
            authorAvatarUrl: null,
            content: "Hi",
            createdAt: new Date(),
          },
        ],
        loading: true,
        error: "Some error",
      });

      useStreamStore.getState().reset();

      const state = useStreamStore.getState();
      expect(state.currentStream).toBeNull();
      expect(state.currentChannelId).toBeNull();
      expect(state.isStreaming).toBe(false);
      expect(state.isViewing).toBe(false);
      expect(state.viewers).toEqual([]);
      expect(state.viewerCount).toBe(0);
      expect(state.chatMessages).toEqual([]);
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
    });
  });

  describe("event handlers", () => {
    describe("handleStreamStarted", () => {
      it("should update stream for viewers in same channel", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          isViewing: true,
        });

        const event = {
          type: "stream:started" as const,
          stream: {
            channelId: "channel1",
            streamerId: "streamer-id",
            streamerUsername: "Streamer",
            title: "New Stream",
            quality: "1080p30" as const,
            startedAt: new Date(),
            viewerCount: 0,
          },
        };

        useStreamStore.getState().handleStreamStarted(event);

        expect(useStreamStore.getState().currentStream?.title).toBe(
          "New Stream",
        );
      });

      it("should not update when user is the streamer", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          isStreaming: true,
          currentStream: {
            channelId: "channel1",
            streamerId: "test-user-id",
            streamerUsername: "testuser",
            title: "My Stream",
            quality: "1080p30",
            startedAt: new Date(),
            viewerCount: 0,
          },
        });

        const event = {
          type: "stream:started" as const,
          stream: {
            channelId: "channel1",
            streamerId: "test-user-id",
            streamerUsername: "testuser",
            title: "Updated Title",
            quality: "1080p30" as const,
            startedAt: new Date(),
            viewerCount: 0,
          },
        };

        useStreamStore.getState().handleStreamStarted(event);

        expect(useStreamStore.getState().currentStream?.title).toBe(
          "My Stream",
        );
      });
    });

    describe("handleStreamEnded", () => {
      it("should reset state when streamer ends", () => {
        // Mock auth store to return our test user
        vi.doMock("./auth", () => ({
          useAuthStore: {
            getState: () => ({
              user: { id: "test-user-id", username: "testuser" },
            }),
          },
        }));

        useStreamStore.setState({
          currentChannelId: "channel1",
          isStreaming: true,
          currentStream: {
            channelId: "channel1",
            streamerId: "test-user-id",
            streamerUsername: "testuser",
            title: "My Stream",
            quality: "1080p30",
            startedAt: new Date(),
            viewerCount: 5,
          },
        });

        const event = {
          type: "stream:ended" as const,
          channelId: "channel1",
          streamerId: "test-user-id",
        };

        useStreamStore.getState().handleStreamEnded(event);

        const state = useStreamStore.getState();
        expect(state.currentStream).toBeNull();
        expect(state.isStreaming).toBe(false);
      });

      it("should reset state when viewer's stream ends", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          isViewing: true,
          currentStream: {
            channelId: "channel1",
            streamerId: "other-user",
            streamerUsername: "Other",
            title: "Their Stream",
            quality: "1080p30",
            startedAt: new Date(),
            viewerCount: 5,
          },
        });

        const event = {
          type: "stream:ended" as const,
          channelId: "channel1",
          streamerId: "other-user",
        };

        useStreamStore.getState().handleStreamEnded(event);

        const state = useStreamStore.getState();
        expect(state.currentStream).toBeNull();
        expect(state.isViewing).toBe(false);
      });
    });

    describe("handleViewerJoined", () => {
      it("should add viewer to list", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          viewers: [],
          viewerCount: 0,
        });

        const event = {
          type: "stream:viewer_joined" as const,
          channelId: "channel1",
          viewer: {
            userId: "viewer1",
            username: "Viewer One",
            avatarUrl: null,
            joinedAt: new Date(),
          },
          viewerCount: 1,
        };

        useStreamStore.getState().handleViewerJoined(event);

        const state = useStreamStore.getState();
        expect(state.viewers).toHaveLength(1);
        expect(state.viewers[0]?.username).toBe("Viewer One");
        expect(state.viewerCount).toBe(1);
      });

      it("should replace duplicate viewer", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          viewers: [
            {
              userId: "viewer1",
              username: "Old Name",
              avatarUrl: null,
              joinedAt: new Date(),
            },
          ],
          viewerCount: 1,
        });

        const event = {
          type: "stream:viewer_joined" as const,
          channelId: "channel1",
          viewer: {
            userId: "viewer1",
            username: "New Name",
            avatarUrl: null,
            joinedAt: new Date(),
          },
          viewerCount: 1,
        };

        useStreamStore.getState().handleViewerJoined(event);

        const state = useStreamStore.getState();
        expect(state.viewers).toHaveLength(1);
        expect(state.viewers[0]?.username).toBe("New Name");
      });

      it("should ignore events for other channels", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          viewers: [],
        });

        const event = {
          type: "stream:viewer_joined" as const,
          channelId: "channel2",
          viewer: {
            userId: "viewer1",
            username: "Viewer",
            avatarUrl: null,
            joinedAt: new Date(),
          },
          viewerCount: 1,
        };

        useStreamStore.getState().handleViewerJoined(event);

        expect(useStreamStore.getState().viewers).toHaveLength(0);
      });
    });

    describe("handleViewerLeft", () => {
      it("should remove viewer from list", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          viewers: [
            {
              userId: "viewer1",
              username: "Viewer One",
              avatarUrl: null,
              joinedAt: new Date(),
            },
            {
              userId: "viewer2",
              username: "Viewer Two",
              avatarUrl: null,
              joinedAt: new Date(),
            },
          ],
          viewerCount: 2,
        });

        const event = {
          type: "stream:viewer_left" as const,
          channelId: "channel1",
          userId: "viewer1",
          viewerCount: 1,
        };

        useStreamStore.getState().handleViewerLeft(event);

        const state = useStreamStore.getState();
        expect(state.viewers).toHaveLength(1);
        expect(state.viewers[0]?.userId).toBe("viewer2");
        expect(state.viewerCount).toBe(1);
      });

      it("should ignore events for other channels", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          viewers: [
            {
              userId: "viewer1",
              username: "Viewer",
              avatarUrl: null,
              joinedAt: new Date(),
            },
          ],
        });

        const event = {
          type: "stream:viewer_left" as const,
          channelId: "channel2",
          userId: "viewer1",
          viewerCount: 0,
        };

        useStreamStore.getState().handleViewerLeft(event);

        expect(useStreamStore.getState().viewers).toHaveLength(1);
      });
    });

    describe("handleStreamChat", () => {
      it("should add message to chat", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          chatMessages: [],
        });

        const event = {
          type: "stream:chat" as const,
          channelId: "channel1",
          message: {
            id: "msg1",
            channelId: "channel1",
            authorId: "author1",
            authorUsername: "Author",
            authorAvatarUrl: null,
            content: "Hello!",
            createdAt: new Date(),
          },
        };

        useStreamStore.getState().handleStreamChat(event);

        const state = useStreamStore.getState();
        expect(state.chatMessages).toHaveLength(1);
        expect(state.chatMessages[0]?.content).toBe("Hello!");
      });

      it("should cap messages at MAX_CHAT_MESSAGES (200)", () => {
        const existingMessages = Array.from({ length: 200 }, (_, i) => ({
          id: `msg${i}`,
          channelId: "channel1",
          authorId: "author",
          authorUsername: "Author",
          authorAvatarUrl: null,
          content: `Message ${i}`,
          createdAt: new Date(),
        }));

        useStreamStore.setState({
          currentChannelId: "channel1",
          chatMessages: existingMessages,
        });

        const event = {
          type: "stream:chat" as const,
          channelId: "channel1",
          message: {
            id: "msg-new",
            channelId: "channel1",
            authorId: "author",
            authorUsername: "Author",
            authorAvatarUrl: null,
            content: "New message",
            createdAt: new Date(),
          },
        };

        useStreamStore.getState().handleStreamChat(event);

        const state = useStreamStore.getState();
        expect(state.chatMessages).toHaveLength(200);
        expect(state.chatMessages[199]?.content).toBe("New message");
        expect(state.chatMessages[0]?.content).toBe("Message 1");
      });

      it("should ignore events for other channels", () => {
        useStreamStore.setState({
          currentChannelId: "channel1",
          chatMessages: [],
        });

        const event = {
          type: "stream:chat" as const,
          channelId: "channel2",
          message: {
            id: "msg1",
            channelId: "channel2",
            authorId: "author1",
            authorUsername: "Author",
            authorAvatarUrl: null,
            content: "Hello!",
            createdAt: new Date(),
          },
        };

        useStreamStore.getState().handleStreamChat(event);

        expect(useStreamStore.getState().chatMessages).toHaveLength(0);
      });
    });
  });
});
