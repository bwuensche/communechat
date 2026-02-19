// Integration tests for Threads and Replies (F011)
// Tests thread creation, replies, archiving, and summaries

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestMessage,
  createTestMessages,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type {
  UserRecord,
  ServerRecord,
  ChannelRecord,
  MessageRecord,
} from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface ThreadAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

interface Thread {
  id: string;
  channelId: string;
  parentMessageId: string;
  creatorId: string;
  name: string | null;
  replyCount: number;
  archivedAt: string | null;
  lastReplyAt: string | null;
  lastReplyAuthorId: string | null;
  createdAt: string;
}

interface ThreadMessage {
  id: string;
  channelId: string;
  content: string;
  threadId: string;
  createdAt: string;
  author: ThreadAuthor;
}

interface CreateThreadResponse {
  thread: Thread;
  firstReply: ThreadMessage;
}

interface ThreadResponse {
  thread: Thread;
}

interface ThreadRepliesResponse {
  messages: ThreadMessage[];
  hasMore: boolean;
}

interface ReplyResponse {
  message: ThreadMessage;
  replyCount: number;
}

interface ChannelThreadsResponse {
  threads: Thread[];
}

interface ThreadSummaryAuthor {
  id: string;
  username: string;
  avatarUrl: string | null;
}

interface ThreadSummary {
  id: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyAuthor?: ThreadSummaryAuthor;
}

interface ThreadSummariesResponse {
  summaries: Record<string, ThreadSummary>;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Threads and Replies (F011)", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; password: string };
  let testUser2: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let testMessage: MessageRecord;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create test users
    testUser = await createTestUser({
      email: "threadtest@test.commune.local",
      username: "threadtester",
      emailVerified: true,
    });

    testUser2 = await createTestUser({
      email: "threadtest2@test.commune.local",
      username: "threadtester2",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: testUser.user.id,
      name: "Thread Test Server",
    });

    // Add second user as member
    await createTestMember({
      userId: testUser2.user.id,
      serverId: testServer.server.id,
    });

    if (!testServer.defaultChannel) {
      throw new Error("Default channel not created");
    }

    // Create a test message for threading
    testMessage = await createTestMessage({
      channelId: testServer.defaultChannel.id,
      authorId: testUser.user.id,
      content: "Parent message for threading",
    });
  });

  describe("Thread Creation", () => {
    it("should create a thread from a message with initial reply", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "First reply in thread",
          name: "Test Thread",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as CreateThreadResponse;
      expect(data.thread).toBeDefined();
      expect(data.thread.parentMessageId).toBe(testMessage.id);
      expect(data.thread.name).toBe("Test Thread");
      expect(data.thread.replyCount).toBe(1);
      expect(data.thread.archivedAt).toBeNull();

      expect(data.firstReply).toBeDefined();
      expect(data.firstReply.content).toBe("First reply in thread");
      expect(data.firstReply.threadId).toBe(data.thread.id);
    });

    it("should create a thread without a name", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "First reply",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as CreateThreadResponse;
      expect(data.thread.name).toBeNull();
    });

    it("should enforce one thread per message", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create first thread
      const response1 = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "First thread",
        },
      );

      expect(response1.status).toBe(201);

      // Try to create second thread on same message
      const response2 = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Second thread attempt",
        },
      );

      expect(response2.status).toBe(409);

      const errorData = (await response2.json()) as ErrorResponse;
      expect(errorData.code).toBe("THREAD_EXISTS");
    });

    it("should not create thread from deleted message", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Delete the message first
      await client.delete(`/api/v1/messages/${testMessage.id}`);

      // Try to create thread
      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Thread from deleted message",
        },
      );

      expect(response.status).toBe(400);

      const errorData = (await response.json()) as ErrorResponse;
      expect(errorData.code).toBe("MESSAGE_DELETED");
    });

    it("should not create thread for non-existent message", async () => {
      await client.login(testUser.user.email, testUser.password);

      const fakeMessageId = "00000000-0000-0000-0000-000000000000";

      const response = await client.post(
        `/api/v1/messages/${fakeMessageId}/thread`,
        {
          content: "Thread for fake message",
        },
      );

      expect(response.status).toBe(404);

      const errorData = (await response.json()) as ErrorResponse;
      expect(errorData.code).toBe("MESSAGE_NOT_FOUND");
    });

    it("should not allow non-member to create thread", async () => {
      // Create a non-member user
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmember",
        emailVerified: true,
      });

      await client.login(nonMember.user.email, nonMember.password);

      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Thread by non-member",
        },
      );

      expect(response.status).toBe(403);
    });
  });

  describe("Thread Replies", () => {
    let threadId: string;

    beforeEach(async () => {
      // Create a thread for reply tests
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Initial reply",
        },
      );

      const data = (await response.json()) as CreateThreadResponse;
      threadId = data.thread.id;
    });

    it("should add a reply to thread", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/threads/${threadId}/messages`,
        {
          content: "Second reply",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as ReplyResponse;
      expect(data.message.content).toBe("Second reply");
      expect(data.message.threadId).toBe(threadId);
      expect(data.replyCount).toBe(2); // Initial + this one
    });

    it("should allow other members to reply", async () => {
      client.clearAllCookies();
      await client.login(testUser2.user.email, testUser2.password);

      const response = await client.post(
        `/api/v1/threads/${threadId}/messages`,
        {
          content: "Reply from user 2",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as ReplyResponse;
      expect(data.message.author.id).toBe(testUser2.user.id);
    });

    it("should get thread replies with pagination", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Add more replies
      for (let i = 0; i < 5; i++) {
        await client.post(`/api/v1/threads/${threadId}/messages`, {
          content: `Reply ${i + 2}`,
        });
      }

      // Fetch replies
      const response = await client.get(
        `/api/v1/threads/${threadId}/messages?limit=50`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ThreadRepliesResponse;
      expect(data.messages.length).toBe(6); // Initial + 5 more
    });

    it("should support cursor-based pagination (before/after)", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Add more replies
      for (let i = 0; i < 5; i++) {
        await client.post(`/api/v1/threads/${threadId}/messages`, {
          content: `Reply ${i + 2}`,
        });
      }

      // Fetch first batch
      const response1 = await client.get(
        `/api/v1/threads/${threadId}/messages?limit=3`,
      );

      const data1 = (await response1.json()) as ThreadRepliesResponse;
      expect(data1.messages.length).toBe(3);

      // Fetch next batch using after cursor
      const lastMessageId = data1.messages[data1.messages.length - 1]!.id;

      const response2 = await client.get(
        `/api/v1/threads/${threadId}/messages?limit=3&after=${lastMessageId}`,
      );

      const data2 = (await response2.json()) as ThreadRepliesResponse;
      expect(data2.messages.length).toBeGreaterThan(0);
    });

    it("should not allow reply to non-existent thread", async () => {
      await client.login(testUser.user.email, testUser.password);

      const fakeThreadId = "00000000-0000-0000-0000-000000000000";

      const response = await client.post(
        `/api/v1/threads/${fakeThreadId}/messages`,
        {
          content: "Reply to fake thread",
        },
      );

      expect(response.status).toBe(404);

      const errorData = (await response.json()) as ErrorResponse;
      expect(errorData.code).toBe("THREAD_NOT_FOUND");
    });
  });

  describe("Thread Details", () => {
    let threadId: string;

    beforeEach(async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Initial reply",
          name: "Detail Test Thread",
        },
      );

      const data = (await response.json()) as CreateThreadResponse;
      threadId = data.thread.id;
    });

    it("should get thread details", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.get(`/api/v1/threads/${threadId}`);

      expect(response.status).toBe(200);

      const data = (await response.json()) as ThreadResponse;
      expect(data.thread.id).toBe(threadId);
      expect(data.thread.name).toBe("Detail Test Thread");
      expect(data.thread.parentMessageId).toBe(testMessage.id);
      expect(data.thread.replyCount).toBe(1);
    });

    it("should not allow non-member to view thread", async () => {
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmember",
        emailVerified: true,
      });

      await client.login(nonMember.user.email, nonMember.password);

      const response = await client.get(`/api/v1/threads/${threadId}`);

      expect(response.status).toBe(403);

      const errorData = (await response.json()) as ErrorResponse;
      expect(errorData.code).toBe("NOT_MEMBER");
    });
  });

  describe("Thread Archiving", () => {
    let threadId: string;

    beforeEach(async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Initial reply",
        },
      );

      const data = (await response.json()) as CreateThreadResponse;
      threadId = data.thread.id;
    });

    it("should archive a thread", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post(
        `/api/v1/threads/${threadId}/archive`,
        {},
      );

      expect(response.status).toBe(200);

      // Verify thread is archived
      const getResponse = await client.get(`/api/v1/threads/${threadId}`);
      const data = (await getResponse.json()) as ThreadResponse;

      expect(data.thread.archivedAt).not.toBeNull();
    });

    it("should prevent replies to archived thread", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Archive the thread
      await client.post(`/api/v1/threads/${threadId}/archive`, {});

      // Try to reply
      const response = await client.post(
        `/api/v1/threads/${threadId}/messages`,
        {
          content: "Reply to archived thread",
        },
      );

      expect(response.status).toBe(403);

      const errorData = (await response.json()) as ErrorResponse;
      expect(errorData.code).toBe("THREAD_ARCHIVED");
    });

    it("should not archive already archived thread", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Archive the thread
      await client.post(`/api/v1/threads/${threadId}/archive`, {});

      // Try to archive again
      const response = await client.post(
        `/api/v1/threads/${threadId}/archive`,
        {},
      );

      expect(response.status).toBe(409);

      const errorData = (await response.json()) as ErrorResponse;
      expect(errorData.code).toBe("THREAD_ARCHIVED");
    });
  });

  describe("Channel Threads", () => {
    it("should list threads for a channel", async () => {
      await client.login(testUser.user.email, testUser.password);

      const channelId = testServer.defaultChannel!.id;

      // Create multiple messages with threads
      for (let i = 0; i < 3; i++) {
        const msg = await createTestMessage({
          channelId,
          authorId: testUser.user.id,
          content: `Message ${i}`,
        });

        await client.post(`/api/v1/messages/${msg.id}/thread`, {
          content: `Thread ${i} initial reply`,
        });
      }

      // List threads
      const response = await client.get(
        `/api/v1/channels/${channelId}/threads?limit=50`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ChannelThreadsResponse;
      expect(data.threads.length).toBeGreaterThanOrEqual(3);
    });

    it("should exclude archived threads by default", async () => {
      await client.login(testUser.user.email, testUser.password);

      const channelId = testServer.defaultChannel!.id;

      // Create a thread and archive it
      const response1 = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Will be archived",
        },
      );

      const data1 = (await response1.json()) as CreateThreadResponse;
      await client.post(`/api/v1/threads/${data1.thread.id}/archive`, {});

      // List threads without archived
      const response2 = await client.get(
        `/api/v1/channels/${channelId}/threads?limit=50`,
      );

      const data2 = (await response2.json()) as ChannelThreadsResponse;

      const archivedThread = data2.threads.find(
        (t) => t.id === data1.thread.id,
      );
      expect(archivedThread).toBeUndefined();
    });

    it("should include archived threads when requested", async () => {
      await client.login(testUser.user.email, testUser.password);

      const channelId = testServer.defaultChannel!.id;

      // Create a thread and archive it
      const response1 = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Will be archived",
        },
      );

      const data1 = (await response1.json()) as CreateThreadResponse;
      await client.post(`/api/v1/threads/${data1.thread.id}/archive`, {});

      // List threads with archived
      const response2 = await client.get(
        `/api/v1/channels/${channelId}/threads?includeArchived=true`,
      );

      const data2 = (await response2.json()) as ChannelThreadsResponse;

      const archivedThread = data2.threads.find(
        (t) => t.id === data1.thread.id,
      );
      expect(archivedThread).toBeDefined();
      expect(archivedThread?.archivedAt).not.toBeNull();
    });
  });

  describe("Thread Summaries Batch Loading", () => {
    it("should batch load thread summaries for multiple messages", async () => {
      await client.login(testUser.user.email, testUser.password);

      const channelId = testServer.defaultChannel!.id;

      // Create messages with threads
      const messageIds: string[] = [];

      for (let i = 0; i < 3; i++) {
        const msg = await createTestMessage({
          channelId,
          authorId: testUser.user.id,
          content: `Message ${i}`,
        });

        messageIds.push(msg.id);

        await client.post(`/api/v1/messages/${msg.id}/thread`, {
          content: `Thread ${i} initial reply`,
        });
      }

      // Also include a message without a thread
      const msgWithoutThread = await createTestMessage({
        channelId,
        authorId: testUser.user.id,
        content: "No thread here",
      });

      messageIds.push(msgWithoutThread.id);

      // Batch load summaries
      const response = await client.post("/api/v1/threads/summaries", {
        messageIds,
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as ThreadSummariesResponse;
      expect(data.summaries).toBeDefined();

      // Should have summaries for 3 messages with threads
      const summaryCount = Object.keys(data.summaries).length;
      expect(summaryCount).toBe(3);

      // Message without thread should not have a summary
      expect(data.summaries[msgWithoutThread.id]).toBeUndefined();
    });

    it("should return empty summaries for non-existent messages", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post("/api/v1/threads/summaries", {
        messageIds: ["00000000-0000-0000-0000-000000000000"],
      });

      expect(response.status).toBe(200);

      const data = (await response.json()) as ThreadSummariesResponse;
      expect(Object.keys(data.summaries).length).toBe(0);
    });

    it("should include last reply author info in summary", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create thread
      const response1 = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Initial reply",
        },
      );

      const data1 = (await response1.json()) as CreateThreadResponse;
      const threadId = data1.thread.id;

      // Add another reply from different user
      client.clearAllCookies();
      await client.login(testUser2.user.email, testUser2.password);

      await client.post(`/api/v1/threads/${threadId}/messages`, {
        content: "Second user reply",
      });

      // Get summaries
      const response2 = await client.post("/api/v1/threads/summaries", {
        messageIds: [testMessage.id],
      });

      const data2 = (await response2.json()) as ThreadSummariesResponse;
      const summary = data2.summaries[testMessage.id];

      expect(summary).toBeDefined();
      expect(summary!.replyCount).toBe(2);
      expect(summary!.lastReplyAuthor).toBeDefined();
      expect(summary!.lastReplyAuthor?.id).toBe(testUser2.user.id);
      expect(summary!.lastReplyAuthor?.username).toBe("threadtester2");
    });

    it("should validate messageIds array is not empty", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.post("/api/v1/threads/summaries", {
        messageIds: [],
      });

      expect(response.status).toBe(400);
    });

    it("should validate messageIds array max size", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create array with 101 IDs
      const tooManyIds = Array.from(
        { length: 101 },
        (_, i) => `${String(i).padStart(8, "0")}-0000-0000-0000-000000000000`,
      );

      const response = await client.post("/api/v1/threads/summaries", {
        messageIds: tooManyIds,
      });

      expect(response.status).toBe(400);
    });
  });

  describe("Thread Reply Count Tracking", () => {
    it("should track reply count accurately", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create thread (reply count = 1)
      const response1 = await client.post(
        `/api/v1/messages/${testMessage.id}/thread`,
        {
          content: "Initial reply",
        },
      );

      const data1 = (await response1.json()) as CreateThreadResponse;
      const threadId = data1.thread.id;

      expect(data1.thread.replyCount).toBe(1);

      // Add more replies
      for (let i = 0; i < 5; i++) {
        const replyResponse = await client.post(
          `/api/v1/threads/${threadId}/messages`,
          {
            content: `Reply ${i + 2}`,
          },
        );

        const replyData = (await replyResponse.json()) as ReplyResponse;
        expect(replyData.replyCount).toBe(i + 2);
      }

      // Verify final count
      const getResponse = await client.get(`/api/v1/threads/${threadId}`);
      const getData = (await getResponse.json()) as ThreadResponse;

      expect(getData.thread.replyCount).toBe(6);
    });
  });
});
