// Regression tests for duplicate WebSocket event delivery fix
// Verifies that events broadcast via Redis pub/sub are NOT also sent directly
// via ws.send(), while errors are still sent directly.

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { ServerWebSocket } from "bun";
import type { WSData } from "./connection-manager";

// ============ Mock all handler modules ============

vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ serverId: "server1" }]),
      }),
    }),
    query: {
      users: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: "user1", username: "testuser" }),
      },
    },
  },
  members: { serverId: "serverId", userId: "userId" },
  eq: vi.fn(),
}));

vi.mock("../lib/jwt", () => ({
  verifyToken: vi.fn(),
}));

vi.mock("./connection-manager", () => ({
  addConnection: vi.fn(),
  removeConnection: vi.fn(),
  broadcastToServer: vi.fn(),
  broadcastToChannel: vi.fn(),
  sendToUser: vi.fn(),
}));

vi.mock("./message-handlers", () => ({
  handleMessageSend: vi.fn(),
  handleMessageEdit: vi.fn(),
  handleMessageDelete: vi.fn(),
  handleTypingStart: vi.fn(),
  handleTypingStop: vi.fn(),
}));

vi.mock("./typing-service", () => ({
  removeUserFromAllTyping: vi.fn(),
}));

vi.mock("./voice-handlers", () => ({
  handleVoiceJoin: vi.fn(),
  handleVoiceLeave: vi.fn(),
  handleVoiceMute: vi.fn(),
  handleVoiceDeafen: vi.fn(),
  handleVoiceStateUpdate: vi.fn(),
  handleVoiceDisconnect: vi.fn(),
  handleScreenShareStart: vi.fn(),
  handleScreenShareStop: vi.fn(),
}));

vi.mock("./presence-handlers", () => ({
  handlePresenceOnline: vi.fn(),
  handlePresenceOffline: vi.fn(),
  handlePresenceUpdate: vi.fn(),
  handleActivityRecord: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./reaction-handlers", () => ({
  handleReactionAdd: vi.fn(),
  handleReactionRemove: vi.fn(),
}));

vi.mock("./pin-handlers", () => ({
  handleMessagePin: vi.fn(),
  handleMessageUnpin: vi.fn(),
}));

vi.mock("./thread-handlers", () => ({
  handleThreadCreate: vi.fn(),
  handleThreadReply: vi.fn(),
}));

vi.mock("./dm-handlers", () => ({
  handleDMSend: vi.fn(),
  handleDMEdit: vi.fn(),
  handleDMDelete: vi.fn(),
  handleDMTyping: vi.fn(),
  handleDMReactionAdd: vi.fn(),
  handleDMReactionRemove: vi.fn(),
}));

vi.mock("./dm-typing-service", () => ({
  removeUserFromAllDMTyping: vi.fn(),
}));

vi.mock("./stream-handlers", () => ({
  handleStreamStart: vi.fn(),
  handleStreamEnd: vi.fn(),
  handleStreamJoin: vi.fn(),
  handleStreamLeave: vi.fn(),
  handleStreamChat: vi.fn(),
}));

vi.mock("./effect-handlers", () => ({
  handleEffectTrigger: vi.fn(),
}));

vi.mock("./soundboard-handlers", () => ({
  handleSoundPlay: vi.fn(),
}));

vi.mock("./game-handlers", () => ({
  handleGameCreate: vi.fn(),
  handleGameJoin: vi.fn(),
  handleGameLeave: vi.fn(),
  handleGameReady: vi.fn(),
  handleGameChangeMap: vi.fn(),
  handleGameStart: vi.fn(),
  handleGameMove: vi.fn(),
  handleGameStopMove: vi.fn(),
  handleGameBomb: vi.fn(),
  handleGameDisconnect: vi.fn(),
  handlePluginListLobbies: vi.fn(),
}));

vi.mock("./settlers-handlers", () => ({
  handleSettlersCreate: vi.fn(),
  handleSettlersJoin: vi.fn(),
  handleSettlersLeave: vi.fn(),
  handleSettlersReady: vi.fn(),
  handleSettlersStart: vi.fn(),
  handleSettlersRollDice: vi.fn(),
  handleSettlersBuild: vi.fn(),
  handleSettlersMoveDustStorm: vi.fn(),
  handleSettlersDiscard: vi.fn(),
  handleSettlersTradePropose: vi.fn(),
  handleSettlersTradeRespond: vi.fn(),
  handleSettlersTradeComplete: vi.fn(),
  handleSettlersTradeCancel: vi.fn(),
  handleSettlersBankTrade: vi.fn(),
  handleSettlersBuyTechCard: vi.fn(),
  handleSettlersPlayTechCard: vi.fn(),
  handleSettlersEndTurn: vi.fn(),
  handleSettlersDisconnect: vi.fn(),
}));

vi.mock("./ws-validation", () => ({
  validateWSMessage: vi.fn((data: unknown) => ({ ok: true, value: data })),
}));

// ============ Imports (after mocks) ============

import { websocketHandler } from "./websocket-handler";
import {
  handleMessageSend,
  handleMessageEdit,
  handleMessageDelete,
} from "./message-handlers";
import { handleReactionAdd, handleReactionRemove } from "./reaction-handlers";
import { handleMessagePin, handleMessageUnpin } from "./pin-handlers";
import { handleThreadCreate, handleThreadReply } from "./thread-handlers";
import { handleDMSend } from "./dm-handlers";
import { handlePresenceUpdate } from "./presence-handlers";

// ============ Helpers ============

function createMockWs(): ServerWebSocket<WSData> {
  return {
    send: vi.fn(),
    close: vi.fn(),
    data: { userId: "user1", username: "testuser" },
  } as unknown as ServerWebSocket<WSData>;
}

// ============ Tests ============

describe("WebSocket handler - no duplicate event delivery", () => {
  let ws: ServerWebSocket<WSData>;

  beforeEach(() => {
    vi.clearAllMocks();
    ws = createMockWs();
  });

  // ---- Events broadcast via Redis: success should NOT call ws.send() ----

  describe("message:send", () => {
    it("should NOT send success response directly (arrives via Redis broadcast)", async () => {
      vi.mocked(handleMessageSend).mockResolvedValue({
        type: "message:new",
        message: {
          id: "msg1",
          channelId: "ch1",
          authorId: "user1",
          content: "hello",
          createdAt: new Date(),
          editedAt: null,
          author: {
            id: "user1",
            username: "testuser",
            displayName: "Test",
            avatarUrl: null,
          },
        },
        nonce: "nonce1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "message:send",
          channelId: "ch1",
          content: "hello",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleMessageSend).mockResolvedValue({
        type: "error",
        code: "NOT_MEMBER",
        message: "Not a member",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "message:send",
          channelId: "ch1",
          content: "hello",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
      const sent = JSON.parse(
        (ws.send as ReturnType<typeof vi.fn>).mock.calls[0][0],
      );
      expect(sent.type).toBe("error");
      expect(sent.code).toBe("NOT_MEMBER");
    });
  });

  describe("message:edit", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleMessageEdit).mockResolvedValue({
        type: "message:updated",
        message: {
          id: "msg1",
          channelId: "ch1",
          authorId: "user1",
          content: "edited",
          createdAt: new Date(),
          editedAt: new Date(),
          author: {
            id: "user1",
            username: "testuser",
            displayName: "Test",
            avatarUrl: null,
          },
        },
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "message:edit",
          messageId: "msg1",
          content: "edited",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleMessageEdit).mockResolvedValue({
        type: "error",
        code: "NOT_FOUND",
        message: "Message not found",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "message:edit",
          messageId: "msg1",
          content: "edited",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
      expect(
        JSON.parse((ws.send as ReturnType<typeof vi.fn>).mock.calls[0][0]).type,
      ).toBe("error");
    });
  });

  describe("message:delete", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleMessageDelete).mockResolvedValue({
        type: "message:deleted",
        messageId: "msg1",
        channelId: "ch1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "message:delete", messageId: "msg1" }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleMessageDelete).mockResolvedValue({
        type: "error",
        code: "PERMISSION_DENIED",
        message: "Cannot delete",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "message:delete", messageId: "msg1" }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("reaction:add", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleReactionAdd).mockResolvedValue({
        type: "reaction:added",
        messageId: "msg1",
        channelId: "ch1",
        reaction: { emoji: "👍", userId: "user1", username: "testuser" },
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "reaction:add",
          messageId: "msg1",
          emoji: "👍",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleReactionAdd).mockResolvedValue({
        type: "error",
        code: "NOT_FOUND",
        message: "Message not found",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "reaction:add",
          messageId: "msg1",
          emoji: "👍",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("reaction:remove", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleReactionRemove).mockResolvedValue({
        type: "reaction:removed",
        messageId: "msg1",
        channelId: "ch1",
        emoji: "👍",
        userId: "user1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "reaction:remove",
          messageId: "msg1",
          emoji: "👍",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleReactionRemove).mockResolvedValue({
        type: "error",
        code: "NOT_FOUND",
        message: "Reaction not found",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "reaction:remove",
          messageId: "msg1",
          emoji: "👍",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("message:pin", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleMessagePin).mockResolvedValue({
        type: "message:pinned",
        messageId: "msg1",
        channelId: "ch1",
        pinnedBy: { id: "user1", username: "testuser" },
        pinnedAt: new Date().toISOString(),
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "message:pin", messageId: "msg1" }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleMessagePin).mockResolvedValue({
        type: "error",
        code: "PERMISSION_DENIED",
        message: "Cannot pin",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "message:pin", messageId: "msg1" }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("message:unpin", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleMessageUnpin).mockResolvedValue({
        type: "message:unpinned",
        messageId: "msg1",
        channelId: "ch1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "message:unpin", messageId: "msg1" }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleMessageUnpin).mockResolvedValue({
        type: "error",
        code: "NOT_FOUND",
        message: "Not pinned",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "message:unpin", messageId: "msg1" }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("thread:create", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleThreadCreate).mockResolvedValue({
        type: "thread:created",
        thread: { id: "t1" },
        firstReply: { id: "r1" },
        nonce: "nonce1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "thread:create",
          messageId: "msg1",
          content: "reply",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleThreadCreate).mockResolvedValue({
        type: "error",
        code: "THREAD_EXISTS",
        message: "Thread already exists",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "thread:create",
          messageId: "msg1",
          content: "reply",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("thread:reply", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleThreadReply).mockResolvedValue({
        type: "thread:reply",
        message: { id: "r1" },
        replyCount: 2,
        nonce: "nonce1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "thread:reply",
          threadId: "t1",
          content: "reply",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleThreadReply).mockResolvedValue({
        type: "error",
        code: "THREAD_ARCHIVED",
        message: "Thread is archived",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "thread:reply",
          threadId: "t1",
          content: "reply",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  describe("dm:send", () => {
    it("should NOT send success response directly", async () => {
      vi.mocked(handleDMSend).mockResolvedValue({
        type: "dm:message:new",
        message: {
          id: "dm1",
          conversationId: "conv1",
          content: "hello",
          editedAt: null,
          createdAt: new Date(),
          author: {
            id: "user1",
            username: "testuser",
            displayName: "Test",
            avatarUrl: null,
          },
          attachments: [],
          reactions: [],
        },
        nonce: "nonce1",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "dm:send",
          conversationId: "conv1",
          content: "hello",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).not.toHaveBeenCalled();
    });

    it("should send error response directly", async () => {
      vi.mocked(handleDMSend).mockResolvedValue({
        type: "error",
        code: "NOT_PARTICIPANT",
        message: "Not a participant",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({
          type: "dm:send",
          conversationId: "conv1",
          content: "hello",
          nonce: "nonce1",
        }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  // ---- Events NOT broadcast via Redis: should still send directly ----

  describe("presence:update (not broadcast-deduplicated)", () => {
    it("should still send success response directly", async () => {
      vi.mocked(handlePresenceUpdate).mockResolvedValue({
        type: "presence:updated",
        userId: "user1",
        status: "dnd",
      });

      await websocketHandler.message(
        ws,
        JSON.stringify({ type: "presence:update", status: "dnd" }),
      );

      expect(ws.send).toHaveBeenCalledTimes(1);
    });
  });

  // ---- Edge cases ----

  describe("unauthenticated user", () => {
    it("should send error for missing userId", async () => {
      const unauthWs = {
        send: vi.fn(),
        close: vi.fn(),
        data: { userId: undefined, username: undefined },
      } as unknown as ServerWebSocket<WSData>;

      await websocketHandler.message(
        unauthWs,
        JSON.stringify({
          type: "message:send",
          channelId: "ch1",
          content: "hello",
          nonce: "n1",
        }),
      );

      expect(unauthWs.send).toHaveBeenCalledTimes(1);
      const sent = JSON.parse(
        (unauthWs.send as ReturnType<typeof vi.fn>).mock.calls[0][0],
      );
      expect(sent.type).toBe("error");
      expect(sent.code).toBe("NOT_AUTHENTICATED");
    });
  });

  describe("invalid JSON", () => {
    it("should send error for malformed message", async () => {
      await websocketHandler.message(ws, "not-json{{{");

      expect(ws.send).toHaveBeenCalledTimes(1);
      const sent = JSON.parse(
        (ws.send as ReturnType<typeof vi.fn>).mock.calls[0][0],
      );
      expect(sent.type).toBe("error");
      expect(sent.code).toBe("INVALID_MESSAGE");
    });
  });
});
