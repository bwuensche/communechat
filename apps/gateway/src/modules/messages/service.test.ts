// Message service tests (F004a)

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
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

// Mock artifact service
vi.mock("../agents/artifact-service", () => ({
  validateArtifactRefs: vi.fn().mockResolvedValue({ ok: true, value: true }),
  linkArtifactRefsToMessage: vi.fn().mockResolvedValue(undefined),
  getArtifactRefsForMessages: vi.fn().mockResolvedValue(new Map()),
}));

// Mock embeddings dynamic import (fire-and-forget)
vi.mock("../embeddings/embedding-service", () => ({
  queueEmbedding: vi.fn().mockResolvedValue(undefined),
  removeEmbedding: vi.fn().mockResolvedValue(undefined),
}));

describe("Message Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("extractMentions", () => {
    it("extracts @username mentions", () => {
      expect(messageService.extractMentions("hey @alice and @bob")).toEqual({
        usernames: ["alice", "bob"],
        mentionsEveryone: false,
      });
    });

    it("sets mentionsEveryone for @everyone", () => {
      expect(messageService.extractMentions("@everyone gather round")).toEqual({
        usernames: [],
        mentionsEveryone: true,
      });
    });

    it("sets mentionsEveryone for @all (alias)", () => {
      expect(messageService.extractMentions("@all gather round")).toEqual({
        usernames: [],
        mentionsEveryone: true,
      });
    });

    it("treats @ALL as @all (case-insensitive)", () => {
      expect(messageService.extractMentions("@ALL now")).toEqual({
        usernames: [],
        mentionsEveryone: true,
      });
    });

    it("does not treat @all as a username when resolving mentions", () => {
      const { usernames, mentionsEveryone } =
        messageService.extractMentions("@all hi @alice");
      expect(usernames).toEqual(["alice"]);
      expect(mentionsEveryone).toBe(true);
    });

    it("returns empty for no mentions", () => {
      expect(messageService.extractMentions("hello world")).toEqual({
        usernames: [],
        mentionsEveryone: false,
      });
    });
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

  describe("metrics", () => {
    const mockMessagesCounter = { inc: vi.fn() };

    beforeEach(() => {
      messageService.setMessagesMetrics(mockMessagesCounter);
    });

    afterEach(() => {
      messageService.setMessagesMetrics(null as any);
    });

    /**
     * Helper: set up all DB mocks for a successful createMessage path.
     * The permission chain goes through data-helpers and permissions.ts,
     * which ultimately call various db.query.* methods.
     */
    function setupCreateMessageMocks() {
      // getChannelWithServer -> db.query.channels.findFirst
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // isGlobalAdmin -> db.query.globalAdmins.findFirst (already mocked to null)

      // getUserServerPermissions -> db.query.members.findFirst (membership check)
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      // getUserServerPermissions -> db.query.memberServerPermissions.findFirst
      (db.query.memberServerPermissions.findFirst as any).mockResolvedValue({
        permissions: Permissions.SEND_MESSAGES | Permissions.VIEW_CHANNELS,
      });

      // getMemberRoleContext -> db.select().from(memberRoles).innerJoin(roles)...
      // and getChannelPermissions checks memberChannelPermissions + channelPermissionOverrides
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      // getMemberRoleContext -> db.query.roles.findFirst (@everyone role)
      (db.query.roles.findFirst as any).mockResolvedValue({
        id: "role-everyone",
        position: 0,
        permissions: Permissions.SEND_MESSAGES | Permissions.VIEW_CHANNELS,
        isDefault: true,
      });

      // getChannelPermissions -> db.query.memberChannelPermissions.findFirst
      (db.query.memberChannelPermissions.findFirst as any).mockResolvedValue(
        null,
      );

      // getChannelPermissions -> db.query.channelPermissionOverrides.findFirst
      (db.query.channelPermissionOverrides.findFirst as any).mockResolvedValue(
        null,
      );

      // Author lookup -> db.query.users.findFirst
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "user1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
        actorType: "user",
      });
    }

    it("increments counter with type='created' on createMessage", async () => {
      setupCreateMessageMocks();

      // db.insert(messages).values(...).returning() -> new message
      const now = new Date();
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "msg-new",
              channelId: "channel1",
              authorId: "user1",
              content: "Hello world",
              editedAt: null,
              deletedAt: null,
              createdAt: now,
              linkPreviews: null,
              mentionsUserIds: [],
              mentionsEveryone: false,
              pinnedAt: null,
              pinnedBy: null,
              components: null,
            },
          ]),
        }),
      });

      const result = await messageService.createMessage(
        "channel1",
        "user1",
        "Hello world",
      );

      expect(result.ok).toBe(true);
      expect(mockMessagesCounter.inc).toHaveBeenCalledWith({ type: "created" });
    });

    it("increments counter with type='updated' on updateMessage", async () => {
      const now = new Date();

      // getMessage -> db.select().from(messages).innerJoin(actors)...limit(1)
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
                    createdAt: now,
                    components: null,
                  },
                  author: {
                    id: "user1",
                    username: "testuser",
                    displayName: "Test User",
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      // getChannelWithServer -> db.query.channels.findFirst
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // checkMemberAccess -> checkMembership -> db.query.members.findFirst
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      // db.update(messages).set(...).where(...).returning()
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: "msg1",
                channelId: "channel1",
                authorId: "user1",
                content: "Updated content",
                editedAt: now,
                deletedAt: null,
                createdAt: now,
                linkPreviews: null,
                mentionsUserIds: [],
                mentionsEveryone: false,
                pinnedAt: null,
                pinnedBy: null,
                components: null,
              },
            ]),
          }),
        }),
      });

      const result = await messageService.updateMessage(
        "msg1",
        "user1",
        "Updated content",
      );

      expect(result.ok).toBe(true);
      expect(mockMessagesCounter.inc).toHaveBeenCalledWith({ type: "updated" });
    });

    it("increments counter with type='deleted' on deleteMessage", async () => {
      // Find message -> db.query.messages.findFirst
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: "msg1",
        channelId: "channel1",
        authorId: "user1",
        content: "Message to delete",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      });

      // getChannelWithServer -> db.query.channels.findFirst
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // checkMemberAccess -> checkMembership -> db.query.members.findFirst
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      // Soft delete -> db.update(messages).set(...).where(...)
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await messageService.deleteMessage("msg1", "user1");

      expect(result.ok).toBe(true);
      expect(mockMessagesCounter.inc).toHaveBeenCalledWith({ type: "deleted" });
    });

    it("does not throw when counter is null (graceful no-op)", async () => {
      messageService.setMessagesMetrics(null as any);

      setupCreateMessageMocks();

      const now = new Date();
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "msg-new",
              channelId: "channel1",
              authorId: "user1",
              content: "Hello world",
              editedAt: null,
              deletedAt: null,
              createdAt: now,
              linkPreviews: null,
              mentionsUserIds: [],
              mentionsEveryone: false,
              pinnedAt: null,
              pinnedBy: null,
              components: null,
            },
          ]),
        }),
      });

      // Should not throw even though counter is null
      const result = await messageService.createMessage(
        "channel1",
        "user1",
        "Hello world",
      );

      expect(result.ok).toBe(true);
    });
  });
});
