// Integration tests for Agent Thread API (F043)
// Tests thread discovery, context, activity, and batch message fetch for agents

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestMessage,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type {
  UserRecord,
  ServerRecord,
  ChannelRecord,
  MessageRecord,
} from "@commune/db";

const SERVER_URL = "http://localhost:3333";

// Compact response shapes from F043
interface AgentThread {
  id: string;
  channelId: string;
  channelName: string;
  parentMessageId: string;
  parentContent: string;
  parentAuthor: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyAuthor: string | null;
  status: "active" | "archived";
  createdAt: string;
}

interface AgentThreadListResponse {
  ok: true;
  value: {
    threads: AgentThread[];
    hasMore: boolean;
    cursor: string | null;
  };
}

interface AgentThreadContextResponse {
  ok: true;
  value: {
    thread: {
      id: string;
      channelId: string;
      channelName: string;
      replyCount: number;
      status: string;
      createdAt: string;
    };
    parentMessage: {
      id: string;
      content: string;
      author: string;
      createdAt: string;
    };
    replies: Array<{
      id: string;
      content: string;
      author: string;
      authorId: string;
      createdAt: string;
    }>;
    hasMoreReplies: boolean;
    participants?: Array<{
      id: string;
      name: string;
      replyCount: number;
    }>;
  };
}

interface AgentThreadActivityResponse {
  ok: true;
  value: {
    threads: Array<{
      id: string;
      channelName: string;
      parentMessageId: string;
      parentContent: string;
      newReplyCount: number;
      totalReplyCount: number;
      lastReplyAt: string;
      lastReplyAuthor: string;
      latestReply: {
        id: string;
        content: string;
        authorName: string;
        createdAt: string;
      };
    }>;
    hasMore: boolean;
    syncCursor: string;
  };
}

interface BatchMessagesResponse {
  ok: true;
  value: {
    messages: Record<
      string,
      {
        id: string;
        content: string;
        author: string;
        authorId: string;
        channelId: string;
        createdAt: string;
      }
    >;
    missing: string[];
  };
}

interface ErrorResult {
  ok: false;
  error: { code: string; message: string };
}

describe("Agent Thread API (F043)", () => {
  let client: TestAuthClient;
  let agentUser: { user: UserRecord; password: string };
  let otherUser: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create "agent" user (thread creator)
    agentUser = await createTestUser({
      email: "agent@test.commune.local",
      username: "agent-author",
      emailVerified: true,
    });

    // Create other user who will reply in threads
    otherUser = await createTestUser({
      email: "human@test.commune.local",
      username: "human-user",
      emailVerified: true,
    });

    // Create server with default channel
    testServer = await createTestServer({
      ownerId: agentUser.user.id,
      name: "Agent Thread Test Server",
    });

    // Add other user as member
    await createTestMember({
      userId: otherUser.user.id,
      serverId: testServer.server.id,
    });
  });

  // Helper: agent creates a message (parent for thread)
  async function createParentMessage(content: string): Promise<MessageRecord> {
    return createTestMessage({
      channelId: testServer.defaultChannel!.id,
      authorId: agentUser.user.id,
      content,
    });
  }

  // Helper: create thread via API (triggers proper service logic including updatedAt)
  async function createThreadViaApi(
    parentMessageId: string,
    replyContent: string,
    loginAs: { user: UserRecord; password: string } = otherUser,
  ): Promise<{ threadId: string; replyId: string }> {
    await client.login(loginAs.user.email, loginAs.password);
    const res = await client.post(
      `/api/v1/messages/${parentMessageId}/thread`,
      { content: replyContent },
    );
    expect(res.status).toBe(201);
    const data = (await res.json()) as {
      thread: { id: string };
      firstReply: { id: string };
    };
    return { threadId: data.thread.id, replyId: data.firstReply.id };
  }

  // Helper: reply to thread via API
  async function replyToThreadViaApi(
    threadId: string,
    content: string,
    loginAs: { user: UserRecord; password: string } = otherUser,
  ): Promise<string> {
    await client.login(loginAs.user.email, loginAs.password);
    const res = await client.post(`/api/v1/threads/${threadId}/messages`, {
      content,
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { message: { id: string } };
    return data.message.id;
  }

  // =========================================================================
  // GET /api/v1/agents/threads — Thread Discovery
  // =========================================================================
  describe("GET /agents/threads — Thread Discovery", () => {
    it("should return empty list when user has no threads", async () => {
      await client.login(agentUser.user.email, agentUser.password);

      const res = await client.get("/api/v1/agents/threads");
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadListResponse;
      expect(data.ok).toBe(true);
      expect(data.value.threads).toHaveLength(0);
      expect(data.value.hasMore).toBe(false);
      expect(data.value.cursor).toBeNull();
    });

    it("should return threads created by the authenticated user", async () => {
      // Agent creates a parent message, other user starts a thread on it
      const parentMsg = await createParentMessage(
        "What should our API strategy be?",
      );
      await createThreadViaApi(parentMsg.id, "I think REST is the way to go");

      // Now query as agent
      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get("/api/v1/agents/threads");
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadListResponse;
      expect(data.ok).toBe(true);
      expect(data.value.threads).toHaveLength(1);

      const thread = data.value.threads[0]!;
      expect(thread.parentMessageId).toBe(parentMsg.id);
      expect(thread.parentContent).toBe("What should our API strategy be?");
      expect(thread.channelName).toBe("general");
      expect(thread.replyCount).toBe(1);
      expect(thread.status).toBe("active");
    });

    it("should not return threads from other users", async () => {
      // Other user creates a message, agent starts a thread on it
      const otherMsg = await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
        content: "Other user's message",
      });
      await createThreadViaApi(otherMsg.id, "Agent reply", agentUser);

      // Query as OTHER user — they should see threads where they are the creator
      // (thread creator = parent message author = otherUser)
      await client.login(otherUser.user.email, otherUser.password);
      const res = await client.get("/api/v1/agents/threads");
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadListResponse;
      expect(data.ok).toBe(true);
      expect(data.value.threads).toHaveLength(1);
      expect(data.value.threads[0]!.parentContent).toBe("Other user's message");
    });

    it("should filter by channelId", async () => {
      const parentMsg = await createParentMessage("Thread in default channel");
      await createThreadViaApi(parentMsg.id, "Reply here");

      await client.login(agentUser.user.email, agentUser.password);
      const channelId = testServer.defaultChannel!.id;

      // With matching channelId
      const res = await client.get(
        `/api/v1/agents/threads?channelId=${channelId}`,
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as AgentThreadListResponse;
      expect(data.ok).toBe(true);
      expect(data.value.threads).toHaveLength(1);

      // With non-matching channelId
      const res2 = await client.get(
        `/api/v1/agents/threads?channelId=00000000-0000-0000-0000-000000000000`,
      );
      expect(res2.status).toBe(200);
      const data2 = (await res2.json()) as AgentThreadListResponse;
      expect(data2.ok).toBe(true);
      expect(data2.value.threads).toHaveLength(0);
    });

    it("should require authentication", async () => {
      client.clearAllCookies();
      const res = await client.get("/api/v1/agents/threads");
      expect(res.status).toBe(401);
    });
  });

  // =========================================================================
  // GET /api/v1/agents/threads/:threadId/context — Thread Context
  // =========================================================================
  describe("GET /agents/threads/:threadId/context — Thread Context", () => {
    it("should return thread metadata, parent message, and replies", async () => {
      const parentMsg = await createParentMessage("How should we handle auth?");
      const { threadId } = await createThreadViaApi(
        parentMsg.id,
        "JWT looks good",
      );

      // Add another reply
      await replyToThreadViaApi(threadId, "I agree with JWT");

      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get(
        `/api/v1/agents/threads/${threadId}/context`,
      );
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadContextResponse;
      expect(data.ok).toBe(true);
      expect(data.value.thread.id).toBe(threadId);
      expect(data.value.thread.replyCount).toBe(2);
      expect(data.value.thread.status).toBe("active");

      expect(data.value.parentMessage.id).toBe(parentMsg.id);
      expect(data.value.parentMessage.content).toBe(
        "How should we handle auth?",
      );
      expect(data.value.parentMessage.author).toBe("agent-author");

      expect(data.value.replies).toHaveLength(2);
      // Oldest first
      expect(data.value.replies[0]!.content).toBe("JWT looks good");
      expect(data.value.replies[1]!.content).toBe("I agree with JWT");
    });

    it("should include participants when requested", async () => {
      const parentMsg = await createParentMessage("Discuss deployment");
      const { threadId } = await createThreadViaApi(
        parentMsg.id,
        "Let's use K8s",
      );
      await replyToThreadViaApi(threadId, "Docker Compose is simpler");

      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get(
        `/api/v1/agents/threads/${threadId}/context?include=participants`,
      );
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadContextResponse;
      expect(data.ok).toBe(true);
      expect(data.value.participants).toBeDefined();
      expect(data.value.participants!.length).toBeGreaterThanOrEqual(1);
    });

    it("should return 404 for nonexistent thread", async () => {
      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get(
        "/api/v1/agents/threads/00000000-0000-0000-0000-000000000000/context",
      );
      expect(res.status).toBe(404);

      const data = (await res.json()) as ErrorResult;
      expect(data.ok).toBe(false);
    });

    it("should return 403 for non-member", async () => {
      const parentMsg = await createParentMessage("Private discussion");
      const { threadId } = await createThreadViaApi(
        parentMsg.id,
        "Secret reply",
      );

      // Create a non-member user
      const outsider = await createTestUser({
        email: "outsider@test.commune.local",
        username: "outsider",
        emailVerified: true,
      });

      await client.login(outsider.user.email, outsider.password);
      const res = await client.get(
        `/api/v1/agents/threads/${threadId}/context`,
      );
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // GET /api/v1/agents/threads/activity — Delta Sync
  // =========================================================================
  describe("GET /agents/threads/activity — Delta Sync", () => {
    it("should return threads with new activity since a timestamp", async () => {
      const since = new Date(Date.now() - 60_000).toISOString(); // 1 minute ago

      const parentMsg = await createParentMessage("What about caching?");
      const { threadId } = await createThreadViaApi(
        parentMsg.id,
        "Redis is great",
      );
      await replyToThreadViaApi(threadId, "Memcached is an option too");

      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get(
        `/api/v1/agents/threads/activity?since=${encodeURIComponent(since)}`,
      );
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadActivityResponse;
      expect(data.ok).toBe(true);
      expect(data.value.threads.length).toBeGreaterThanOrEqual(1);
      expect(data.value.syncCursor).toBeDefined();

      const thread = data.value.threads[0]!;
      expect(thread.parentContent).toBe("What about caching?");
      expect(thread.totalReplyCount).toBe(2);
      expect(thread.latestReply).toBeDefined();
    });

    it("should return empty when no activity since timestamp", async () => {
      // Use a future timestamp so nothing qualifies
      const since = new Date(Date.now() + 60_000).toISOString();

      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get(
        `/api/v1/agents/threads/activity?since=${encodeURIComponent(since)}`,
      );
      expect(res.status).toBe(200);

      const data = (await res.json()) as AgentThreadActivityResponse;
      expect(data.ok).toBe(true);
      expect(data.value.threads).toHaveLength(0);
    });

    it("should require the since parameter", async () => {
      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.get("/api/v1/agents/threads/activity");
      // Zod validation should reject missing required param
      expect(res.status).toBe(400);
    });
  });

  // =========================================================================
  // POST /api/v1/agents/messages/batch — Batch Message Fetch
  // =========================================================================
  describe("POST /agents/messages/batch — Batch Message Fetch", () => {
    it("should return messages by their IDs", async () => {
      const msg1 = await createParentMessage("First message");
      const msg2 = await createParentMessage("Second message");

      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.post("/api/v1/agents/messages/batch", {
        messageIds: [msg1.id, msg2.id],
      });
      expect(res.status).toBe(200);

      const data = (await res.json()) as BatchMessagesResponse;
      expect(data.ok).toBe(true);
      expect(Object.keys(data.value.messages)).toHaveLength(2);
      expect(data.value.messages[msg1.id]!.content).toBe("First message");
      expect(data.value.messages[msg2.id]!.content).toBe("Second message");
      expect(data.value.missing).toHaveLength(0);
    });

    it("should report missing message IDs", async () => {
      const msg = await createParentMessage("Real message");
      const fakeId = "00000000-0000-0000-0000-000000000099";

      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.post("/api/v1/agents/messages/batch", {
        messageIds: [msg.id, fakeId],
      });
      expect(res.status).toBe(200);

      const data = (await res.json()) as BatchMessagesResponse;
      expect(data.ok).toBe(true);
      expect(Object.keys(data.value.messages)).toHaveLength(1);
      expect(data.value.missing).toContain(fakeId);
    });

    it("should return empty for empty input", async () => {
      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.post("/api/v1/agents/messages/batch", {
        messageIds: [],
      });
      expect(res.status).toBe(200);

      const data = (await res.json()) as BatchMessagesResponse;
      expect(data.ok).toBe(true);
      expect(Object.keys(data.value.messages)).toHaveLength(0);
      expect(data.value.missing).toHaveLength(0);
    });

    it("should not return messages from servers user is not a member of", async () => {
      // Create a separate server with a message
      const privateOwner = await createTestUser({
        email: "private@test.commune.local",
        username: "private-owner",
        emailVerified: true,
      });
      const privateServer = await createTestServer({
        ownerId: privateOwner.user.id,
        name: "Private Server",
      });
      const privateMsg = await createTestMessage({
        channelId: privateServer.defaultChannel!.id,
        authorId: privateOwner.user.id,
        content: "Private message",
      });

      // Agent is NOT a member of privateServer
      await client.login(agentUser.user.email, agentUser.password);
      const res = await client.post("/api/v1/agents/messages/batch", {
        messageIds: [privateMsg.id],
      });
      expect(res.status).toBe(200);

      const data = (await res.json()) as BatchMessagesResponse;
      expect(data.ok).toBe(true);
      // Message should be in missing since agent isn't a member
      expect(data.value.missing).toContain(privateMsg.id);
      expect(Object.keys(data.value.messages)).toHaveLength(0);
    });

    it("should require authentication", async () => {
      client.clearAllCookies();
      const res = await client.post("/api/v1/agents/messages/batch", {
        messageIds: [],
      });
      expect(res.status).toBe(401);
    });
  });
});
