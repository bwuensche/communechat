// Thread service tests for Chat Service (F011)
// Tests the thread handling logic

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as threadService from "./thread-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      messages: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
      threads: {
        findFirst: vi.fn(),
      },
    },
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
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  threads: {
    id: "id",
    channelId: "channelId",
    parentMessageId: "parentMessageId",
    name: "name",
    creatorId: "creatorId",
    replyCount: "replyCount",
    lastReplyAt: "lastReplyAt",
    lastReplyAuthorId: "lastReplyAuthorId",
    archivedAt: "archivedAt",
    createdAt: "createdAt",
  },
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  checkChannelPermission: vi.fn(),
}));

// Mock the file client
vi.mock("../lib/file-client", () => ({
  linkFilesToMessage: vi.fn(),
  getAttachmentsForMessages: vi.fn(),
}));

// Mock the pubsub module
vi.mock("../lib/pubsub", () => ({
  publishThreadCreated: vi.fn(),
  publishThreadReply: vi.fn(),
  publishThreadArchived: vi.fn(),
}));

// Mock the reaction service
vi.mock("./reaction-service", () => ({
  getReactionsForMessages: vi.fn(),
}));

import { checkChannelPermission } from "../lib/permissions";
import {
  linkFilesToMessage,
  getAttachmentsForMessages,
} from "../lib/file-client";
import {
  publishThreadCreated,
  publishThreadReply,
  publishThreadArchived,
} from "../lib/pubsub";
import { getReactionsForMessages } from "./reaction-service";

describe("Chat Service - Thread Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default mock for file service - returns empty
    (getAttachmentsForMessages as any).mockResolvedValue(new Map());
    (getReactionsForMessages as any).mockResolvedValue(new Map());
  });

  describe("createThread", () => {
    it("should return MESSAGE_NOT_FOUND for invalid parent message", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await threadService.createThread(
        "invalid-msg",
        "user1",
        "First reply",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_NOT_FOUND");
      }
    });

    it("should return MESSAGE_DELETED for deleted parent message", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: "msg1",
                    channelId: "channel1",
                    authorId: "user2",
                    content: "Original",
                    deletedAt: new Date(),
                    createdAt: new Date(),
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const result = await threadService.createThread(
        "msg1",
        "user1",
        "First reply",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_DELETED");
      }
    });

    it("should return THREAD_EXISTS if thread already exists", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: "msg1",
                    channelId: "channel1",
                    authorId: "user2",
                    content: "Original",
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      (db.query.threads.findFirst as any).mockResolvedValue({
        id: "thread1",
        parentMessageId: "msg1",
      });

      const result = await threadService.createThread(
        "msg1",
        "user1",
        "First reply",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_EXISTS");
      }
    });

    it("should return PERMISSION_DENIED without SEND_MESSAGES permission", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: "msg1",
                    channelId: "channel1",
                    authorId: "user2",
                    content: "Original",
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      (db.query.threads.findFirst as any).mockResolvedValue(null);
      (checkChannelPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message:
            "You do not have permission to send messages in this channel",
        },
      });

      const result = await threadService.createThread(
        "msg1",
        "user1",
        "First reply",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should create thread successfully with permission", async () => {
      const mockMessage = {
        id: "msg1",
        channelId: "channel1",
        authorId: "user2",
        content: "Original message",
        deletedAt: null,
        createdAt: new Date(),
      };

      const mockChannel = {
        id: "channel1",
        serverId: "server1",
      };

      const mockUser = {
        id: "user1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      };

      const mockParentAuthor = {
        id: "user2",
        username: "author",
        displayName: "Author",
        avatarUrl: null,
      };

      const mockThread = {
        id: "thread1",
        channelId: "channel1",
        parentMessageId: "msg1",
        name: null,
        creatorId: "user1",
        replyCount: 1,
        lastReplyAt: new Date(),
        lastReplyAuthorId: "user1",
        archivedAt: null,
        createdAt: new Date(),
      };

      const mockFirstReply = {
        id: "reply1",
        channelId: "channel1",
        authorId: "user1",
        content: "First reply",
        threadId: "thread1",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: mockMessage,
                  channel: mockChannel,
                },
              ]),
            }),
          }),
        }),
      });

      (db.query.threads.findFirst as any).mockResolvedValue(null);
      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.users.findFirst as any)
        .mockResolvedValueOnce(mockUser)
        .mockResolvedValueOnce(mockParentAuthor);

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi
            .fn()
            .mockResolvedValueOnce([mockThread])
            .mockResolvedValueOnce([mockFirstReply]),
        }),
      });

      (publishThreadCreated as any).mockResolvedValue(undefined);

      const result = await threadService.createThread(
        "msg1",
        "user1",
        "First reply",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.thread.id).toBe("thread1");
        expect(result.value.thread.parentMessageId).toBe("msg1");
        expect(result.value.firstReply.content).toBe("First reply");
      }
      expect(publishThreadCreated).toHaveBeenCalled();
    });
  });

  describe("replyToThread", () => {
    it("should return THREAD_NOT_FOUND for invalid thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await threadService.replyToThread(
        "invalid-thread",
        "user1",
        "Reply content",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_NOT_FOUND");
      }
    });

    it("should return THREAD_ARCHIVED for archived thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: {
                    id: "thread1",
                    channelId: "channel1",
                    parentMessageId: "msg1",
                    archivedAt: new Date(),
                    replyCount: 5,
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const result = await threadService.replyToThread(
        "thread1",
        "user1",
        "Reply content",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_ARCHIVED");
      }
    });

    it("should create reply successfully", async () => {
      const mockThread = {
        id: "thread1",
        channelId: "channel1",
        parentMessageId: "msg1",
        archivedAt: null,
        replyCount: 5,
      };

      const mockChannel = {
        id: "channel1",
        serverId: "server1",
      };

      const mockUser = {
        id: "user1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      };

      const mockReply = {
        id: "reply1",
        channelId: "channel1",
        authorId: "user1",
        content: "Reply content",
        threadId: "thread1",
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      };

      const mockUpdatedThread = {
        ...mockThread,
        replyCount: 6,
        lastReplyAt: new Date(),
        lastReplyAuthorId: "user1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: mockThread,
                  channel: mockChannel,
                },
              ]),
            }),
          }),
        }),
      });

      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.users.findFirst as any).mockResolvedValue(mockUser);

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockReply]),
        }),
      });

      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([mockUpdatedThread]),
          }),
        }),
      });

      (publishThreadReply as any).mockResolvedValue(undefined);

      const result = await threadService.replyToThread(
        "thread1",
        "user1",
        "Reply content",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.message.content).toBe("Reply content");
        expect(result.value.replyCount).toBe(6);
      }
      expect(publishThreadReply).toHaveBeenCalled();
    });
  });

  describe("getThreadReplies", () => {
    it("should return THREAD_NOT_FOUND for invalid thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await threadService.getThreadReplies(
        "invalid-thread",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED for non-members", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: {
                    id: "thread1",
                    channelId: "channel1",
                    parentMessageId: "msg1",
                    archivedAt: null,
                    replyCount: 5,
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      (checkChannelPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to view this channel",
        },
      });

      const result = await threadService.getThreadReplies("thread1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return messages with pagination info", async () => {
      const mockThread = {
        id: "thread1",
        channelId: "channel1",
        parentMessageId: "msg1",
        archivedAt: null,
        replyCount: 5,
      };

      const mockChannel = {
        id: "channel1",
        serverId: "server1",
      };

      const mockMessages = [
        {
          message: {
            id: "reply1",
            threadId: "thread1",
            channelId: "channel1",
            authorId: "user1",
            content: "Reply 1",
            editedAt: null,
            deletedAt: null,
            createdAt: new Date(),
          },
          author: {
            id: "user1",
            username: "user1",
            displayName: "User 1",
            avatarUrl: null,
          },
        },
      ];

      // First call for getThreadWithChannel
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: mockThread,
                  channel: mockChannel,
                },
              ]),
            }),
          }),
        }),
      });

      // Second call for messages
      (db.select as any).mockReturnValue({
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

      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      const result = await threadService.getThreadReplies("thread1", "user1", {
        limit: 50,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages).toHaveLength(1);
        expect(result.value.hasMore).toBe(false);
      }
    });
  });

  describe("archiveThread", () => {
    it("should return THREAD_NOT_FOUND for invalid thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await threadService.archiveThread(
        "invalid-thread",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_NOT_FOUND");
      }
    });

    it("should return THREAD_ARCHIVED for already archived thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: {
                    id: "thread1",
                    channelId: "channel1",
                    parentMessageId: "msg1",
                    archivedAt: new Date(),
                    replyCount: 5,
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const result = await threadService.archiveThread("thread1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_ARCHIVED");
      }
    });

    it("should return PERMISSION_DENIED without MANAGE_MESSAGES permission", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: {
                    id: "thread1",
                    channelId: "channel1",
                    parentMessageId: "msg1",
                    archivedAt: null,
                    replyCount: 5,
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      (checkChannelPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to manage messages",
        },
      });

      const result = await threadService.archiveThread("thread1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should archive thread successfully with permission", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: {
                    id: "thread1",
                    channelId: "channel1",
                    parentMessageId: "msg1",
                    archivedAt: null,
                    replyCount: 5,
                  },
                  channel: {
                    id: "channel1",
                    serverId: "server1",
                  },
                },
              ]),
            }),
          }),
        }),
      });

      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      (publishThreadArchived as any).mockResolvedValue(undefined);

      const result = await threadService.archiveThread("thread1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threadId).toBe("thread1");
        expect(result.value.channelId).toBe("channel1");
      }
      expect(publishThreadArchived).toHaveBeenCalled();
    });
  });

  describe("getThread", () => {
    it("should return THREAD_NOT_FOUND for invalid thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await threadService.getThread("invalid-thread", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED for non-members", async () => {
      const mockThread = {
        id: "thread1",
        channelId: "channel1",
        parentMessageId: "msg1",
        name: "Test Thread",
        creatorId: "user2",
        replyCount: 5,
        lastReplyAt: new Date(),
        lastReplyAuthorId: "user1",
        archivedAt: null,
        createdAt: new Date(),
      };

      const mockChannel = {
        id: "channel1",
        serverId: "server1",
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: mockThread,
                  channel: mockChannel,
                },
              ]),
            }),
          }),
        }),
      });

      (checkChannelPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to view this channel",
        },
      });

      const result = await threadService.getThread("thread1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return thread with preview for members", async () => {
      const mockThread = {
        id: "thread1",
        channelId: "channel1",
        parentMessageId: "msg1",
        name: "Test Thread",
        creatorId: "user2",
        replyCount: 5,
        lastReplyAt: new Date(),
        lastReplyAuthorId: "user1",
        archivedAt: null,
        createdAt: new Date(),
      };

      const mockChannel = {
        id: "channel1",
        serverId: "server1",
      };

      const mockParentMessage = {
        message: {
          id: "msg1",
          channelId: "channel1",
          authorId: "user2",
          content: "Parent content",
          editedAt: null,
          deletedAt: null,
          createdAt: new Date(),
        },
        author: {
          id: "user2",
          username: "author",
          displayName: "Author",
          avatarUrl: null,
        },
      };

      const mockLastAuthor = {
        id: "user1",
        username: "replier",
        displayName: "Replier",
        avatarUrl: null,
      };

      // First call for getThreadWithChannel
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  thread: mockThread,
                  channel: mockChannel,
                },
              ]),
            }),
          }),
        }),
      });

      // Second call for parent message
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([mockParentMessage]),
            }),
          }),
        }),
      });

      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.users.findFirst as any).mockResolvedValue(mockLastAuthor);

      const result = await threadService.getThread("thread1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("thread1");
        expect(result.value.name).toBe("Test Thread");
        expect(result.value.parentMessage.content).toBe("Parent content");
        expect(result.value.lastReplyAuthor?.username).toBe("replier");
      }
    });
  });

  describe("getThreadSummary", () => {
    it("should return null for message without thread", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await threadService.getThreadSummary("msg1");

      expect(result).toBeNull();
    });

    it("should return thread summary with author", async () => {
      const mockThreadRecord = {
        id: "thread1",
        replyCount: 5,
        lastReplyAt: new Date(),
        lastReplyAuthorId: "user1",
      };

      const mockAuthor = {
        id: "user1",
        username: "testuser",
        avatarUrl: null,
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockThreadRecord]),
          }),
        }),
      });

      (db.query.users.findFirst as any).mockResolvedValue(mockAuthor);

      const result = await threadService.getThreadSummary("msg1");

      expect(result).not.toBeNull();
      expect(result?.id).toBe("thread1");
      expect(result?.replyCount).toBe(5);
      expect(result?.lastReplyAuthor?.username).toBe("testuser");
    });
  });

  describe("getThreadSummariesForMessages", () => {
    it("should return empty map for empty input", async () => {
      const result = await threadService.getThreadSummariesForMessages([]);

      expect(result.size).toBe(0);
    });

    it("should batch load summaries for multiple messages", async () => {
      const mockThreadRecords = [
        {
          parentMessageId: "msg1",
          id: "thread1",
          replyCount: 3,
          lastReplyAt: new Date(),
          lastReplyAuthorId: "user1",
        },
        {
          parentMessageId: "msg3",
          id: "thread2",
          replyCount: 7,
          lastReplyAt: new Date(),
          lastReplyAuthorId: "user2",
        },
      ];

      const mockAuthors = [
        { id: "user1", username: "author1", avatarUrl: null },
        {
          id: "user2",
          username: "author2",
          avatarUrl: "http://example.com/avatar.jpg",
        },
      ];

      // First call for threads
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(mockThreadRecords),
        }),
      });

      // Second call for authors
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(mockAuthors),
        }),
      });

      const result = await threadService.getThreadSummariesForMessages([
        "msg1",
        "msg2",
        "msg3",
      ]);

      expect(result.size).toBe(2);
      expect(result.get("msg1")?.replyCount).toBe(3);
      expect(result.get("msg3")?.replyCount).toBe(7);
      expect(result.get("msg2")).toBeUndefined();
    });
  });
});
