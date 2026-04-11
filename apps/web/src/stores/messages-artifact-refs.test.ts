// Store tests for Artifact References in Messages (F058)
// Tests that the messages store correctly handles artifactIds in send
// and artifactRefs in message display.

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { ArtifactRef } from "@commune/types";

// Mock the auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({
      user: {
        id: "user-1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      },
    }),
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

// Mock audio notifications
vi.mock("../hooks/useAudioNotifications", () => ({
  playMessageSentSound: vi.fn(),
  playUploadCompleteSound: vi.fn(),
  playErrorSound: vi.fn(),
}));

// Mock RPC client
const mockPostMessage = vi.fn();
const mockGetMessages = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        channels: {
          [":channelId"]: {
            messages: {
              $post: (args: unknown) => mockPostMessage(args),
              $get: (args: unknown) => mockGetMessages(args),
            },
            "read-state": {
              $put: vi.fn(),
            },
          },
        },
        pins: {
          channel: {
            [":channelId"]: {
              $get: vi.fn(),
            },
          },
        },
      },
    },
  },
}));

// Mock the legacy api lib
vi.mock("../lib/api", () => ({
  getCsrfToken: vi.fn(() => null),
  CSRF_HEADER_NAME: "X-CSRF-Token",
  handleIfRateLimited: vi.fn(),
  RateLimitError: class RateLimitError extends Error {},
}));

// Import AFTER mocks are set up
import { useMessagesStore, type Message } from "./messages";

// ---------- Tests ----------

describe("F058: Artifact References in Message Store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useMessagesStore.setState({
      messages: new Map(),
      hasMore: new Map(),
      loading: new Map(),
      typingUsers: new Map(),
      editingMessageId: null,
    });
  });

  describe("sendMessage with artifactIds", () => {
    it("should send message with artifactIds via REST API", () => {
      mockPostMessage.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ id: "msg-1" }),
      });

      const { sendMessage } = useMessagesStore.getState();
      // F058: sendMessage should accept artifactIds as 4th parameter
      sendMessage("channel-1", "Check this artifact", undefined, [
        "artifact-uuid-1",
      ]);

      // Should use REST API (not WebSocket) when artifactIds are present
      expect(mockPostMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { channelId: "channel-1" },
          json: expect.objectContaining({
            content: "Check this artifact",
            artifactIds: ["artifact-uuid-1"],
          }),
        }),
      );
    });

    it("should send message with both fileIds and artifactIds", () => {
      mockPostMessage.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ id: "msg-1" }),
      });

      const { sendMessage } = useMessagesStore.getState();
      sendMessage(
        "channel-1",
        "Files and artifacts",
        ["file-1"],
        ["artifact-1", "artifact-2"],
      );

      expect(mockPostMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          json: expect.objectContaining({
            content: "Files and artifacts",
            fileIds: ["file-1"],
            artifactIds: ["artifact-1", "artifact-2"],
          }),
        }),
      );
    });
  });

  describe("handleMessageNew with artifactRefs", () => {
    it("should include artifactRefs from incoming WebSocket message", () => {
      const artifactRefs: ArtifactRef[] = [
        {
          id: "artifact-1",
          type: "html",
          title: "Contract Draft",
          summary: "Legal review document",
          authorId: "user-2",
          createdAt: "2026-04-11T10:00:00Z",
        },
      ];

      const incomingMessage = {
        id: "msg-ws-1",
        channelId: "channel-1",
        content: "Here is the draft",
        author: {
          id: "user-2",
          username: "other",
          displayName: "Other User",
          avatarUrl: null,
        },
        editedAt: null,
        createdAt: "2026-04-11T10:00:00Z",
        pinnedAt: null,
        pinnedBy: null,
        attachments: [],
        reactions: [],
        artifactRefs,
      };

      const { handleMessageNew } = useMessagesStore.getState();
      handleMessageNew({ message: incomingMessage as Message });

      const messages = useMessagesStore.getState().messages.get("channel-1");
      expect(messages).toBeDefined();
      expect(messages).toHaveLength(1);
      expect(
        (messages![0] as Message & { artifactRefs?: ArtifactRef[] })
          .artifactRefs,
      ).toEqual(artifactRefs);
    });
  });

  describe("fetchMessages with artifactRefs", () => {
    it("should store artifactRefs from fetched messages", async () => {
      const artifactRefs: ArtifactRef[] = [
        {
          id: "artifact-1",
          type: "markdown",
          title: "Report",
          summary: "Q1 report",
          authorId: "user-1",
          createdAt: "2026-04-11T10:00:00Z",
        },
      ];

      mockGetMessages.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            messages: [
              {
                id: "msg-1",
                channelId: "channel-1",
                content: "Here is the report",
                author: {
                  id: "user-1",
                  username: "testuser",
                  displayName: "Test User",
                  avatarUrl: null,
                },
                editedAt: null,
                createdAt: "2026-04-11T10:00:00Z",
                artifactRefs,
              },
            ],
            hasMore: false,
          }),
      });

      const { fetchMessages } = useMessagesStore.getState();
      await fetchMessages("channel-1");

      const messages = useMessagesStore.getState().messages.get("channel-1");
      expect(messages).toBeDefined();
      expect(
        (messages![0] as Message & { artifactRefs?: ArtifactRef[] })
          .artifactRefs,
      ).toEqual(artifactRefs);
    });
  });
});
