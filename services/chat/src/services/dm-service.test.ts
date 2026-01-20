// DM service tests for Chat Service (F013)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as dmService from "./dm-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      dmConversations: {
        findFirst: vi.fn(),
      },
      dmParticipants: {
        findFirst: vi.fn(),
      },
      dmMessages: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
    status: "status",
  },
  dmConversations: {
    id: "id",
    isGroup: "isGroup",
    name: "name",
    iconUrl: "iconUrl",
    creatorId: "creatorId",
    lastMessageAt: "lastMessageAt",
    lastMessagePreview: "lastMessagePreview",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  },
  dmParticipants: {
    conversationId: "conversationId",
    userId: "userId",
    joinedAt: "joinedAt",
    lastReadAt: "lastReadAt",
    mutedUntil: "mutedUntil",
  },
  dmMessages: {
    id: "id",
    conversationId: "conversationId",
    authorId: "authorId",
    content: "content",
    editedAt: "editedAt",
    deletedAt: "deletedAt",
    createdAt: "createdAt",
  },
}));

// Mock dm-pubsub
vi.mock("../lib/dm-pubsub", () => ({
  publishDMMessageNew: vi.fn(),
  publishDMMessageUpdated: vi.fn(),
  publishDMMessageDeleted: vi.fn(),
  publishDMConversationNew: vi.fn(),
}));

// Mock dm-reaction-service
vi.mock("./dm-reaction-service", () => ({
  getDMReactionsForMessages: vi.fn(),
}));

import { getDMReactionsForMessages } from "./dm-reaction-service";

describe("Chat Service - DM Service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Restore default mock implementations
    (getDMReactionsForMessages as any).mockResolvedValue(new Map());
  });

  describe("checkParticipant", () => {
    it("should return NOT_PARTICIPANT when user is not in conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue(null);

      const result = await dmService.checkParticipant("user1", "conv1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
      }
    });

    it("should return success when user is a participant", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
        joinedAt: new Date(),
      });

      const result = await dmService.checkParticipant("user1", "conv1");

      expect(result.ok).toBe(true);
    });
  });

  describe("getParticipantIds", () => {
    it("should return all participant IDs for a conversation", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([
              { userId: "user1" },
              { userId: "user2" },
              { userId: "user3" },
            ]),
        }),
      });

      const result = await dmService.getParticipantIds("conv1");

      expect(result).toEqual(["user1", "user2", "user3"]);
    });
  });

  describe("createConversation", () => {
    it("should return INVALID_INPUT for less than 2 participants", async () => {
      // Only creator, no other participants
      const result = await dmService.createConversation("user1", []);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("at least 2");
      }
    });

    it("should return MAX_PARTICIPANTS when exceeding limit", async () => {
      const tooManyParticipants = Array.from(
        { length: 15 },
        (_, i) => `user${i + 2}`,
      );

      const result = await dmService.createConversation(
        "user1",
        tooManyParticipants,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MAX_PARTICIPANTS");
      }
    });

    it("should return USER_NOT_FOUND when participant does not exist", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: "user1" }]), // Only creator found
        }),
      });

      const result = await dmService.createConversation("user1", ["user2"]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USER_NOT_FOUND");
      }
    });

    it("should create 1:1 DM successfully", async () => {
      const mockConversation = {
        id: "conv1",
        isGroup: false,
        name: null,
        iconUrl: null,
        creatorId: "user1",
        lastMessageAt: null,
        lastMessagePreview: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Mock user existence check
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: "user1" }, { id: "user2" }]),
        }),
      });

      // Mock conversation insert
      (db.insert as any).mockReturnValueOnce({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockConversation]),
        }),
      });

      // Mock participants insert
      (db.insert as any).mockReturnValueOnce({
        values: vi.fn().mockResolvedValue(undefined),
      });

      // Mock building conversation with participants
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user2",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user2",
                  username: "bob",
                  displayName: "Bob",
                  avatarUrl: null,
                  status: "offline",
                },
              },
            ]),
          }),
        }),
      });

      // Mock for buildConversationPreview (for publish)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date(),
                  lastReadAt: null,
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user2",
                  joinedAt: new Date(),
                  lastReadAt: null,
                },
                user: {
                  id: "user2",
                  username: "bob",
                  displayName: "Bob",
                  avatarUrl: null,
                  status: "offline",
                },
              },
            ]),
          }),
        }),
      });

      const result = await dmService.createConversation("user1", ["user2"]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.isGroup).toBe(false);
        expect(result.value.participants).toHaveLength(2);
      }
    });

    it("should create group DM with 3+ participants", async () => {
      const mockConversation = {
        id: "conv1",
        isGroup: true,
        name: "Test Group",
        iconUrl: null,
        creatorId: "user1",
        lastMessageAt: null,
        lastMessagePreview: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Mock user existence check
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([
              { id: "user1" },
              { id: "user2" },
              { id: "user3" },
            ]),
        }),
      });

      // Mock conversation insert
      (db.insert as any).mockReturnValueOnce({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockConversation]),
        }),
      });

      // Mock participants insert
      (db.insert as any).mockReturnValueOnce({
        values: vi.fn().mockResolvedValue(undefined),
      });

      // Mock building conversation with participants
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user2",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user2",
                  username: "bob",
                  displayName: "Bob",
                  avatarUrl: null,
                  status: "offline",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user3",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user3",
                  username: "charlie",
                  displayName: "Charlie",
                  avatarUrl: null,
                  status: "offline",
                },
              },
            ]),
          }),
        }),
      });

      // Mock for buildConversationPreview (for publish)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date(),
                  lastReadAt: null,
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user2",
                  joinedAt: new Date(),
                  lastReadAt: null,
                },
                user: {
                  id: "user2",
                  username: "bob",
                  displayName: "Bob",
                  avatarUrl: null,
                  status: "offline",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user3",
                  joinedAt: new Date(),
                  lastReadAt: null,
                },
                user: {
                  id: "user3",
                  username: "charlie",
                  displayName: "Charlie",
                  avatarUrl: null,
                  status: "offline",
                },
              },
            ]),
          }),
        }),
      });

      const result = await dmService.createConversation(
        "user1",
        ["user2", "user3"],
        "Test Group",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.isGroup).toBe(true);
        expect(result.value.name).toBe("Test Group");
        expect(result.value.participants).toHaveLength(3);
      }
    });
  });

  describe("findOrCreateDM", () => {
    it("should return INVALID_INPUT for self DM", async () => {
      const result = await dmService.findOrCreateDM("user1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("yourself");
      }
    });

    it("should return USER_NOT_FOUND for non-existent target user", async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      const result = await dmService.findOrCreateDM("user1", "nonexistent");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USER_NOT_FOUND");
      }
    });

    it("should return existing 1:1 DM if found", async () => {
      const mockConversation = {
        id: "existing-conv",
        isGroup: false,
        name: null,
        iconUrl: null,
        creatorId: "user1",
        lastMessageAt: null,
        lastMessagePreview: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Target user exists
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "user2",
        username: "bob",
      });

      // User's conversations
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([{ conversationId: "existing-conv" }]),
        }),
      });

      // Find existing 1:1 conversation
      (db.query.dmConversations.findFirst as any).mockResolvedValue(
        mockConversation,
      );

      // Check target user is participant
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "existing-conv",
        userId: "user2",
      });

      // Build conversation with participants
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "existing-conv",
                  userId: "user1",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
              {
                participant: {
                  conversationId: "existing-conv",
                  userId: "user2",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user2",
                  username: "bob",
                  displayName: "Bob",
                  avatarUrl: null,
                  status: "offline",
                },
              },
            ]),
          }),
        }),
      });

      const result = await dmService.findOrCreateDM("user1", "user2");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("existing-conv");
        expect(result.value.isGroup).toBe(false);
      }
    });
  });

  describe("sendDMMessage", () => {
    it("should return INVALID_INPUT for empty content", async () => {
      const result = await dmService.sendDMMessage("conv1", "user1", "");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("empty");
      }
    });

    it("should return INVALID_INPUT for content exceeding max length", async () => {
      const longContent = "x".repeat(2001);
      const result = await dmService.sendDMMessage(
        "conv1",
        "user1",
        longContent,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("2000");
      }
    });

    it("should return NOT_PARTICIPANT when user is not in conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue(null);

      const result = await dmService.sendDMMessage("conv1", "user1", "Hello");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
      }
    });

    it("should send message successfully", async () => {
      const mockMessage = {
        id: "msg1",
        conversationId: "conv1",
        authorId: "user1",
        content: "Hello",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      };

      // Check participant
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });

      // Get author
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "user1",
        username: "alice",
        displayName: "Alice",
        avatarUrl: null,
      });

      // Insert message
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockMessage]),
        }),
      });

      // Update conversation
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      // Get participant IDs
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([{ userId: "user1" }, { userId: "user2" }]),
        }),
      });

      const result = await dmService.sendDMMessage("conv1", "user1", "Hello");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.message.content).toBe("Hello");
        expect(result.value.participantIds).toContain("user1");
        expect(result.value.participantIds).toContain("user2");
      }
    });
  });

  describe("getDMMessages", () => {
    it("should return NOT_PARTICIPANT when user is not in conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue(null);

      const result = await dmService.getDMMessages("conv1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
      }
    });

    it("should return paginated messages", async () => {
      // Check participant
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });

      const mockMessages = [
        {
          message: {
            id: "msg2",
            conversationId: "conv1",
            authorId: "user2",
            content: "Hi",
            editedAt: null,
            deletedAt: null,
            createdAt: new Date(),
          },
          author: {
            id: "user2",
            username: "bob",
            displayName: "Bob",
            avatarUrl: null,
          },
        },
        {
          message: {
            id: "msg1",
            conversationId: "conv1",
            authorId: "user1",
            content: "Hello",
            editedAt: null,
            deletedAt: null,
            createdAt: new Date(),
          },
          author: {
            id: "user1",
            username: "alice",
            displayName: "Alice",
            avatarUrl: null,
          },
        },
      ];

      // Get messages with author info
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(mockMessages),
              }),
            }),
          }),
        }),
      });

      // Update last read
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await dmService.getDMMessages("conv1", "user1", {
        limit: 10,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages).toHaveLength(2);
        expect(result.value.hasMore).toBe(false);
      }
    });
  });

  describe("editDMMessage", () => {
    it("should return INVALID_INPUT for empty content", async () => {
      const result = await dmService.editDMMessage("msg1", "user1", "");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("should return MESSAGE_NOT_FOUND for non-existent message", async () => {
      (db.query.dmMessages.findFirst as any).mockResolvedValue(null);

      const result = await dmService.editDMMessage(
        "nonexistent",
        "user1",
        "Updated",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_FOUND");
      }
    });

    it("should return NOT_PARTICIPANT when trying to edit others message", async () => {
      (db.query.dmMessages.findFirst as any).mockResolvedValue({
        id: "msg1",
        conversationId: "conv1",
        authorId: "user2", // Different author
        content: "Original",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      });

      const result = await dmService.editDMMessage("msg1", "user1", "Updated");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
        expect(result.error.message).toContain("own messages");
      }
    });

    it("should return INVALID_INPUT when trying to edit deleted message", async () => {
      (db.query.dmMessages.findFirst as any).mockResolvedValue({
        id: "msg1",
        conversationId: "conv1",
        authorId: "user1",
        content: "Original",
        editedAt: null,
        deletedAt: new Date(), // Deleted
        createdAt: new Date(),
      });

      const result = await dmService.editDMMessage("msg1", "user1", "Updated");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("deleted");
      }
    });

    it("should edit message successfully", async () => {
      const mockMessage = {
        id: "msg1",
        conversationId: "conv1",
        authorId: "user1",
        content: "Original",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      };

      const updatedMessage = {
        ...mockMessage,
        content: "Updated",
        editedAt: new Date(),
      };

      (db.query.dmMessages.findFirst as any).mockResolvedValue(mockMessage);
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "user1",
        username: "alice",
        displayName: "Alice",
        avatarUrl: null,
      });

      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedMessage]),
          }),
        }),
      });

      // Get participant IDs
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([{ userId: "user1" }, { userId: "user2" }]),
        }),
      });

      const result = await dmService.editDMMessage("msg1", "user1", "Updated");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.message.content).toBe("Updated");
        expect(result.value.message.editedAt).toBeDefined();
      }
    });
  });

  describe("deleteDMMessage", () => {
    it("should return MESSAGE_NOT_FOUND for non-existent message", async () => {
      (db.query.dmMessages.findFirst as any).mockResolvedValue(null);

      const result = await dmService.deleteDMMessage("nonexistent", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_FOUND");
      }
    });

    it("should return NOT_PARTICIPANT when trying to delete others message", async () => {
      (db.query.dmMessages.findFirst as any).mockResolvedValue({
        id: "msg1",
        conversationId: "conv1",
        authorId: "user2", // Different author
        content: "Original",
        deletedAt: null,
        createdAt: new Date(),
      });

      const result = await dmService.deleteDMMessage("msg1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
        expect(result.error.message).toContain("own messages");
      }
    });

    it("should soft delete message successfully", async () => {
      (db.query.dmMessages.findFirst as any).mockResolvedValue({
        id: "msg1",
        conversationId: "conv1",
        authorId: "user1",
        content: "Original",
        deletedAt: null,
        createdAt: new Date(),
      });

      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      // Get participant IDs
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([{ userId: "user1" }, { userId: "user2" }]),
        }),
      });

      const result = await dmService.deleteDMMessage("msg1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.conversationId).toBe("conv1");
      }
    });
  });

  describe("addParticipant", () => {
    it("should return NOT_PARTICIPANT when adder is not in conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue(null);

      const result = await dmService.addParticipant("conv1", "user1", "user3");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
      }
    });

    it("should return NOT_GROUP_DM for 1:1 conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: false, // 1:1 DM
      });

      const result = await dmService.addParticipant("conv1", "user1", "user3");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_GROUP_DM");
      }
    });

    it("should return USER_NOT_FOUND for non-existent user", async () => {
      (db.query.dmParticipants.findFirst as any)
        .mockResolvedValueOnce({ conversationId: "conv1", userId: "user1" }) // adder check
        .mockResolvedValueOnce(null); // user to add check

      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: true,
      });
      (db.query.users.findFirst as any).mockResolvedValue(null);

      const result = await dmService.addParticipant(
        "conv1",
        "user1",
        "nonexistent",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USER_NOT_FOUND");
      }
    });

    it("should return ALREADY_EXISTS for existing participant", async () => {
      // Mock the adder participant check (checkParticipant)
      (db.query.dmParticipants.findFirst as any)
        .mockResolvedValueOnce({ conversationId: "conv1", userId: "user1" }) // adder check passes
        .mockResolvedValueOnce({ conversationId: "conv1", userId: "user3" }); // user3 already exists

      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: true,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "user3",
        username: "charlie",
      });

      const result = await dmService.addParticipant("conv1", "user1", "user3");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ALREADY_EXISTS");
      }
    });

    it("should return MAX_PARTICIPANTS when group is full", async () => {
      (db.query.dmParticipants.findFirst as any)
        .mockResolvedValueOnce({ conversationId: "conv1", userId: "user1" }) // adder check
        .mockResolvedValueOnce(null); // not already participant

      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: true,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "user3",
        username: "charlie",
      });

      // Count returns max participants
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 10 }]),
        }),
      });

      const result = await dmService.addParticipant("conv1", "user1", "user3");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MAX_PARTICIPANTS");
      }
    });
  });

  describe("removeParticipant", () => {
    it("should return NOT_PARTICIPANT when remover is not in conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue(null);

      const result = await dmService.removeParticipant(
        "conv1",
        "user1",
        "user3",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
      }
    });

    it("should return NOT_GROUP_DM for 1:1 conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: false, // 1:1 DM
        creatorId: "user1",
      });

      const result = await dmService.removeParticipant(
        "conv1",
        "user1",
        "user2",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_GROUP_DM");
      }
    });

    it("should return NOT_PARTICIPANT when non-creator tries to remove others", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user2", // Not creator
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: true,
        creatorId: "user1", // user1 is creator
      });

      const result = await dmService.removeParticipant(
        "conv1",
        "user2",
        "user3",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
        expect(result.error.message).toContain("creator");
      }
    });

    it("should allow user to leave (remove self)", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user2",
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: true,
        creatorId: "user1",
      });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await dmService.removeParticipant(
        "conv1",
        "user2",
        "user2",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.left).toBe(true);
      }
    });

    it("should allow creator to remove others", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: true,
        creatorId: "user1",
      });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await dmService.removeParticipant(
        "conv1",
        "user1",
        "user3",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.left).toBe(false);
      }
    });
  });

  describe("getUserConversations", () => {
    it("should return empty array when user has no conversations", async () => {
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await dmService.getUserConversations("user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.conversations).toEqual([]);
        expect(result.value.hasMore).toBe(false);
      }
    });

    it("should handle lastReadAt as Date object when counting unread messages (regression)", async () => {
      // This is a regression test for the bug where passing a Date object
      // directly to a raw SQL template literal caused:
      // "TypeError: The 'string' argument must be of type string or an instance of Buffer"
      // The fix uses Drizzle's gt() operator which properly handles Date objects.

      const mockConversation = {
        id: "conv1",
        isGroup: false,
        name: null,
        iconUrl: null,
        creatorId: "user1",
        lastMessageAt: new Date("2024-01-15T12:00:00Z"),
        lastMessagePreview: "Hello",
        createdAt: new Date("2024-01-01T00:00:00Z"),
        updatedAt: new Date("2024-01-15T12:00:00Z"),
      };

      // Mock getting user's participations
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ conversationId: "conv1" }]),
        }),
      });

      // Mock fetching conversations
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([mockConversation]),
            }),
          }),
        }),
      });

      // Mock building conversation preview - participants query
      // The current user has a lastReadAt Date object (key part of the regression)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date("2024-01-01T00:00:00Z"),
                  lastReadAt: new Date("2024-01-10T00:00:00Z"), // Date object - the regression case
                  mutedUntil: null,
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user2",
                  joinedAt: new Date("2024-01-01T00:00:00Z"),
                  lastReadAt: null,
                  mutedUntil: null,
                },
                user: {
                  id: "user2",
                  username: "bob",
                  displayName: "Bob",
                  avatarUrl: null,
                  status: "offline",
                },
              },
            ]),
          }),
        }),
      });

      // Mock counting unread messages - this query uses gt() with the Date object
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 5 }]),
        }),
      });

      const result = await dmService.getUserConversations("user1");

      // The key assertion: the function should succeed without throwing
      // "TypeError: The 'string' argument must be of type string..."
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.conversations).toHaveLength(1);
        const conversation = result.value.conversations[0];
        expect(conversation).toBeDefined();
        expect(conversation?.unreadCount).toBe(5);
        expect(result.value.hasMore).toBe(false);
      }
    });

    it("should return zero unread count when lastReadAt is null", async () => {
      const mockConversation = {
        id: "conv1",
        isGroup: false,
        name: null,
        iconUrl: null,
        creatorId: "user1",
        lastMessageAt: new Date(),
        lastMessagePreview: "Hello",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Mock getting user's participations
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ conversationId: "conv1" }]),
        }),
      });

      // Mock fetching conversations
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([mockConversation]),
            }),
          }),
        }),
      });

      // Mock building conversation preview - participant has null lastReadAt
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date(),
                  lastReadAt: null, // null lastReadAt - no unread count query needed
                  mutedUntil: null,
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
            ]),
          }),
        }),
      });

      const result = await dmService.getUserConversations("user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.conversations).toHaveLength(1);
        const conversation = result.value.conversations[0];
        expect(conversation).toBeDefined();
        // When lastReadAt is null, unread count should be 0 (no query made)
        expect(conversation?.unreadCount).toBe(0);
      }
    });
  });

  describe("updateGroupName", () => {
    it("should return NOT_PARTICIPANT when user is not in conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue(null);

      const result = await dmService.updateGroupName(
        "conv1",
        "user1",
        "New Name",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_PARTICIPANT");
      }
    });

    it("should return NOT_GROUP_DM for 1:1 conversation", async () => {
      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue({
        id: "conv1",
        isGroup: false,
      });

      const result = await dmService.updateGroupName(
        "conv1",
        "user1",
        "New Name",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_GROUP_DM");
      }
    });

    it("should update group name successfully", async () => {
      const mockConversation = {
        id: "conv1",
        isGroup: true,
        name: "Old Name",
        creatorId: "user1",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const updatedConversation = {
        ...mockConversation,
        name: "New Name",
        updatedAt: new Date(),
      };

      (db.query.dmParticipants.findFirst as any).mockResolvedValue({
        conversationId: "conv1",
        userId: "user1",
      });
      (db.query.dmConversations.findFirst as any).mockResolvedValue(
        mockConversation,
      );

      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedConversation]),
          }),
        }),
      });

      // Mock building conversation with participants
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                participant: {
                  conversationId: "conv1",
                  userId: "user1",
                  joinedAt: new Date(),
                },
                user: {
                  id: "user1",
                  username: "alice",
                  displayName: "Alice",
                  avatarUrl: null,
                  status: "online",
                },
              },
            ]),
          }),
        }),
      });

      const result = await dmService.updateGroupName(
        "conv1",
        "user1",
        "New Name",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.name).toBe("New Name");
      }
    });
  });
});
