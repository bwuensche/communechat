// Pin service tests for Chat Service (F016)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as pinService from "./pin-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    update: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
    },
    execute: vi.fn(),
  },
  messages: {
    id: "id",
    channelId: "channelId",
    authorId: "authorId",
    deletedAt: "deletedAt",
    pinnedAt: "pinnedAt",
    pinnedBy: "pinnedBy",
  },
  channels: {
    id: "id",
    serverId: "serverId",
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  eq: vi.fn(),
  and: vi.fn(),
  isNotNull: vi.fn(),
  isNull: vi.fn(),
  desc: vi.fn(),
  sql: vi.fn(),
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
  checkManageMessagesPermission: vi.fn(),
}));

import {
  checkMembership,
  checkManageMessagesPermission,
} from "../lib/permissions";

describe("Chat Service - Pin Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("pinMessage", () => {
    it("should successfully pin a message", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: null,
        pinnedBy: null,
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      // Mock getMessageWithChannel (first db.select call)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      // Mock membership check
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      // Mock permission check
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock count query (second db.select call - current pinned messages count)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 10 }]),
        }),
      });

      // Mock update query
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await pinService.pinMessage("msg1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messageId).toBe("msg1");
        expect(result.value.channelId).toBe("ch1");
        expect(result.value.serverId).toBe("srv1");
        expect(result.value.pinnedAt).toBeInstanceOf(Date);
      }
    });

    it("should return MESSAGE_NOT_FOUND for invalid message", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await pinService.pinMessage("invalid-msg", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_FOUND");
      }
    });

    it("should return MESSAGE_DELETED for deleted messages", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: new Date(),
        pinnedAt: null,
        pinnedBy: null,
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      const result = await pinService.pinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_DELETED");
      }
    });

    it("should return MESSAGE_ALREADY_PINNED for already pinned messages", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: new Date(),
        pinnedBy: "user1",
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      const result = await pinService.pinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_ALREADY_PINNED");
      }
    });

    it("should return NOT_MEMBER when user is not a server member", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: null,
        pinnedBy: null,
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await pinService.pinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return PERMISSION_DENIED when user lacks MANAGE_MESSAGES permission", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: null,
        pinnedBy: null,
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Permission denied" },
      });

      const result = await pinService.pinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return PIN_LIMIT_REACHED when channel has 50 pinned messages", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: null,
        pinnedBy: null,
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      // Mock getMessageWithChannel (first db.select call)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock count query returning 50 (second db.select call)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 50 }]),
        }),
      });

      const result = await pinService.pinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PIN_LIMIT_REACHED");
      }
    });
  });

  describe("unpinMessage", () => {
    it("should successfully unpin a pinned message", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: new Date(),
        pinnedBy: "user1",
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await pinService.unpinMessage("msg1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messageId).toBe("msg1");
        expect(result.value.channelId).toBe("ch1");
        expect(result.value.serverId).toBe("srv1");
      }
    });

    it("should return MESSAGE_NOT_FOUND for invalid message", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await pinService.unpinMessage("invalid-msg", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_FOUND");
      }
    });

    it("should return MESSAGE_NOT_PINNED when message is not pinned", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: null,
        pinnedBy: null,
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      const result = await pinService.unpinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_PINNED");
      }
    });

    it("should return NOT_MEMBER when user is not a server member", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: new Date(),
        pinnedBy: "user1",
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await pinService.unpinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return PERMISSION_DENIED when user lacks MANAGE_MESSAGES permission", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "ch1",
        authorId: "user2",
        content: "Test message",
        deletedAt: null,
        pinnedAt: new Date(),
        pinnedBy: "user1",
      };
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { message: mockMessage, channel: mockChannel },
                ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Permission denied" },
      });

      const result = await pinService.unpinMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("getPinnedMessages", () => {
    it("should return all pinned messages for a channel", async () => {
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      const mockResults = [
        {
          id: "msg1",
          channel_id: "ch1",
          content: "Message 1",
          pinned_at: new Date("2024-01-02"),
          message_created_at: new Date("2024-01-01"),
          author_id: "author1",
          author_username: "author1",
          author_display_name: "Author One",
          author_avatar_url: null,
          pinner_id: "user1",
          pinner_username: "pinner1",
        },
        {
          id: "msg2",
          channel_id: "ch1",
          content: "Message 2",
          pinned_at: new Date("2024-01-01"),
          message_created_at: new Date("2024-01-01"),
          author_id: "author2",
          author_username: "author2",
          author_display_name: "Author Two",
          author_avatar_url: null,
          pinner_id: "user2",
          pinner_username: "pinner2",
        },
      ];

      (db.execute as any).mockResolvedValue(mockResults);

      const result = await pinService.getPinnedMessages("ch1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value[0]?.id).toBe("msg1");
        expect(result.value[1]?.id).toBe("msg2");
      }
    });

    it("should return empty array when no messages are pinned", async () => {
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.execute as any).mockResolvedValue([]);

      const result = await pinService.getPinnedMessages("ch1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(0);
      }
    });

    it("should return INVALID_INPUT for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(undefined);

      const result = await pinService.getPinnedMessages("invalid-ch", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("should return NOT_MEMBER when user is not a server member", async () => {
      const mockChannel = {
        id: "ch1",
        serverId: "srv1",
      };

      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await pinService.getPinnedMessages("ch1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });
  });
});
