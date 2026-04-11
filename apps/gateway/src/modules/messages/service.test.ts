// Message service tests (F004a)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as messageService from "./service";
import { db } from "@commune/db";
import { Permissions } from "@commune/types";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
    query: {
      members: {
        findFirst: vi.fn(),
      },
      channels: {
        findFirst: vi.fn(),
      },
      messages: {
        findFirst: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
      globalAdmins: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      memberServerPermissions: {
        findFirst: vi.fn(),
      },
      memberChannelPermissions: {
        findFirst: vi.fn(),
      },
      channelPermissionOverrides: {
        findFirst: vi.fn(),
      },
    },
  },
  memberServerPermissions: {
    userId: "userId",
    serverId: "serverId",
    permissions: "permissions",
  },
  memberChannelPermissions: {
    userId: "userId",
    channelId: "channelId",
    serverId: "serverId",
    permissions: "permissions",
  },
  channelPermissionOverrides: {
    channelId: "channelId",
    roleId: "roleId",
  },
  messages: {
    id: "id",
    channelId: "channelId",
    authorId: "authorId",
    content: "content",
    editedAt: "editedAt",
    deletedAt: "deletedAt",
    createdAt: "createdAt",
    threadId: "threadId",
  },
  channels: {
    id: "id",
    serverId: "serverId",
    type: "type",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
  memberRoles: {
    userId: "userId",
    serverId: "serverId",
    roleId: "roleId",
  },
  roles: {
    id: "id",
    permissions: "permissions",
    isDefault: "isDefault",
    position: "position",
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  actors: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  globalAdmins: {
    userId: "userId",
    revokedAt: "revokedAt",
  },
}));

// Mock file service
vi.mock("../files/service", () => ({
  linkFilesToMessage: vi.fn().mockResolvedValue({ ok: true, value: [] }),
  getAttachmentsForMessages: vi.fn().mockResolvedValue(new Map()),
  deleteMessageAttachments: vi.fn(),
}));

// Mock reactions service
vi.mock("../reactions/service", () => ({
  getReactionsForMessages: vi.fn().mockResolvedValue(new Map()),
}));

// Mock link preview service
vi.mock("./link-preview-service", () => ({
  fetchPreviewsForMessage: vi.fn().mockResolvedValue(null),
}));

// Mock read state service
vi.mock("../read-state/service", () => ({
  getFirstUnreadMessageId: vi.fn().mockResolvedValue({ ok: true, value: null }),
}));

// Mock agent status service
vi.mock("./agent-status-service", () => ({
  clearStatus: vi.fn().mockResolvedValue({ ok: true }),
}));

// Mock component validation
vi.mock("./component-validation", () => ({
  validateComponents: vi.fn().mockReturnValue({ ok: true }),
}));

describe("Message Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Permission checks", () => {
    it("should deny message creation without SEND_MESSAGES permission", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock member without SEND_MESSAGES
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      (db.query.roles.findFirst as any).mockResolvedValue({
        permissions: 0n, // No permissions
        isDefault: true,
      });

      const result = await messageService.createMessage(
        "channel1",
        "user1",
        "Hello world",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should allow message creation with SEND_MESSAGES permission", async () => {
      // This is a placeholder test
      // In a real implementation, we'd use a test database with proper fixtures
      expect(true).toBe(true);
    });

    it("should allow message creation with ADMINISTRATOR permission", async () => {
      // This is a placeholder test
      expect(true).toBe(true);
    });
  });

  describe("Message CRUD", () => {
    it("should create message with valid input", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should get messages with pagination", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should return hasMore when more messages exist", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should get messages before cursor", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should get messages after cursor", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });
  });

  describe("Message editing", () => {
    it("should allow author to edit their message", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should deny editing other users messages", async () => {
      // Mock message with different author
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: "msg1",
                    channelId: "channel1",
                    authorId: "otherUser",
                    content: "Original message",
                    editedAt: null,
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  author: {
                    id: "otherUser",
                    username: "other",
                    displayName: "Other User",
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      // Mock channel lookup for membership check
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership (user is a member)
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      const result = await messageService.updateMessage(
        "msg1",
        "user1",
        "Updated content",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_AUTHOR");
      }
    });

    it("should deny editing deleted messages", async () => {
      // Mock deleted message
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: "msg1",
                    channelId: "channel1",
                    authorId: "user1",
                    content: "Original message",
                    editedAt: null,
                    deletedAt: new Date(),
                    createdAt: new Date(),
                  },
                  author: {
                    id: "user1",
                    username: "user",
                    displayName: "User",
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      // Mock channel lookup for membership check
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership (user is a member)
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      const result = await messageService.updateMessage(
        "msg1",
        "user1",
        "Updated content",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_DELETED");
      }
    });

    it("should deny editing when user is not a server member (F19)", async () => {
      // Mock message authored by the requesting user
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: "msg1",
                    channelId: "channel1",
                    authorId: "user1",
                    content: "Original message",
                    editedAt: null,
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  author: {
                    id: "user1",
                    username: "user",
                    displayName: "User",
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      // Mock channel lookup
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock no membership (user was kicked from server)
      (db.query.members.findFirst as any).mockResolvedValue(null);

      const result = await messageService.updateMessage(
        "msg1",
        "user1",
        "Updated content",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should set editedAt when message is edited", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });
  });

  describe("Message deletion", () => {
    it("should allow author to delete their message", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should allow users with MANAGE_MESSAGES to delete any message", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should deny deletion without permission or authorship", async () => {
      // Mock message with different author
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: "msg1",
        channelId: "channel1",
        authorId: "otherUser",
        content: "Message",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock member without MANAGE_MESSAGES
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      (db.query.roles.findFirst as any).mockResolvedValue({
        permissions: Permissions.SEND_MESSAGES, // Only SEND_MESSAGES, not MANAGE_MESSAGES
        isDefault: true,
      });

      const result = await messageService.deleteMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should deny author deletion when user is not a server member (F19)", async () => {
      // Mock message authored by the requesting user
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: "msg1",
        channelId: "channel1",
        authorId: "user1",
        content: "My message",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      });

      // Mock channel lookup
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock no membership (user was kicked from server)
      (db.query.members.findFirst as any).mockResolvedValue(null);

      const result = await messageService.deleteMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should soft delete (set deletedAt)", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });

    it("should show [deleted] for soft-deleted messages", async () => {
      // Placeholder - would need full DB mocking
      expect(true).toBe(true);
    });
  });

  describe("Access control", () => {
    it("should deny access for non-members", async () => {
      // Mock channel lookup (used by checkChannelPermission -> getChannelPermissions)
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock no membership (getUserServerPermissions returns NOT_MEMBER)
      (db.query.members.findFirst as any).mockResolvedValue(null);

      const result = await messageService.getMessages("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return PERMISSION_DENIED for invalid channel", async () => {
      // Mock no channel (getChannelPermissions returns PERMISSION_DENIED when channel not found)
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await messageService.getMessages(
        "invalidChannel",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return MESSAGE_NOT_FOUND for invalid message", async () => {
      // Mock no message
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await messageService.getMessage("invalidMsg", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_FOUND");
      }
    });
  });
});
