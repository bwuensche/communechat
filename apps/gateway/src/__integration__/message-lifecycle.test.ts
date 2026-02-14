// Integration tests for Message Lifecycle (F004, F009, F012, F015)
// Tests message CRUD, reactions, and enrichments (link previews)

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
interface MessageAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
  hasReacted: boolean;
}

interface Message {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  author?: MessageAuthor;
  reactions?: ReactionSummary[];
}

interface MessagesResponse {
  messages: Message[];
  hasMore: boolean;
  firstUnreadMessageId?: string | null;
}

interface MessageResponse {
  message: Message;
}

interface ReactionResponse {
  reaction: {
    id: string;
    messageId: string;
    userId: string;
    emoji: string;
  };
}

interface ReactionsResponse {
  reactions: ReactionSummary[];
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Message Lifecycle (F004, F012)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; password: string };
  let member: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create server owner
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    // Create regular member
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Message Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("Message Creation (F004)", () => {
    describe("POST /api/v1/channels/:channelId/messages", () => {
      it("should create a message", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "Hello, world!",
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as MessageResponse;
        expect(data.message.content).toBe("Hello, world!");
        expect(data.message.author?.id).toBe(owner.user.id);
        expect(data.message.channelId).toBe(testServer.defaultChannel!.id);
      });

      it("should allow member to create message", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "Message from member",
          },
        );

        expect(response.status).toBe(201);
      });

      it("should reject empty message", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "",
          },
        );

        expect(response.status).toBe(400);
      });

      it("should reject message over 2000 characters", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "a".repeat(2001),
          },
        );

        expect(response.status).toBe(400);
      });

      it("should not allow non-member to create message", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.user.email, nonMember.password);

        const response = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "Unauthorized message",
          },
        );

        expect(response.status).toBe(403);
      });
    });
  });

  describe("Message Retrieval (F004)", () => {
    describe("GET /api/v1/channels/:channelId/messages", () => {
      it("should get messages for channel", async () => {
        // Create some messages
        await createTestMessages(5, {
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
        });

        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=50`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as MessagesResponse;
        expect(data.messages.length).toBe(5);
        expect(data.hasMore).toBe(false);
      });

      it("should paginate messages", async () => {
        // Create 20 messages
        await createTestMessages(20, {
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
        });

        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=10`,
        );

        const data = (await response.json()) as MessagesResponse;
        expect(data.messages.length).toBe(10);
        expect(data.hasMore).toBe(true);
      });

      it("should support before cursor pagination", async () => {
        await client.login(owner.user.email, owner.password);

        // Create messages
        const messages = await createTestMessages(10, {
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
        });

        // Get first batch
        const response1 = await client.get(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=5`,
        );

        const data1 = (await response1.json()) as MessagesResponse;
        const lastMessage = data1.messages[data1.messages.length - 1]!;

        // Get messages before that
        const response2 = await client.get(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=5&before=${lastMessage.id}`,
        );

        expect(response2.status).toBe(200);

        const data2 = (await response2.json()) as MessagesResponse;
        expect(data2.messages.length).toBeGreaterThan(0);
      });

      it("should include author info in messages", async () => {
        await createTestMessage({
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
          content: "Test message",
        });

        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=1`,
        );

        const data = (await response.json()) as MessagesResponse;
        expect(data.messages[0]!.author).toBeDefined();
        expect(data.messages[0]!.author!.username).toBe("owner");
      });
    });

    describe("GET /api/v1/messages/:messageId", () => {
      it("should get a single message", async () => {
        const message = await createTestMessage({
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
          content: "Single message",
        });

        await client.login(owner.user.email, owner.password);

        const response = await client.get(`/api/v1/messages/${message.id}`);

        expect(response.status).toBe(200);

        const data = (await response.json()) as MessageResponse;
        expect(data.message.id).toBe(message.id);
        expect(data.message.content).toBe("Single message");
      });

      it("should return 404 for non-existent message", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          "/api/v1/messages/00000000-0000-0000-0000-000000000000",
        );

        expect(response.status).toBe(404);
      });
    });
  });

  describe("Message Editing (F004)", () => {
    describe("PATCH /api/v1/messages/:messageId", () => {
      it("should allow author to edit message", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a message
        const createResponse = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "Original content",
          },
        );

        const createData = (await createResponse.json()) as MessageResponse;
        const messageId = createData.message.id;

        // Edit the message
        const editResponse = await client.patch(
          `/api/v1/messages/${messageId}`,
          {
            content: "Edited content",
          },
        );

        expect(editResponse.status).toBe(200);

        const editData = (await editResponse.json()) as MessageResponse;
        expect(editData.message.content).toBe("Edited content");
        expect(editData.message.editedAt).not.toBeNull();
      });

      it("should not allow non-author to edit message", async () => {
        // Create message as owner
        const message = await createTestMessage({
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
          content: "Owner message",
        });

        // Login as member and try to edit
        await client.login(member.user.email, member.password);

        const response = await client.patch(`/api/v1/messages/${message.id}`, {
          content: "Hacked content",
        });

        expect(response.status).toBe(403);

        const errorData = (await response.json()) as ErrorResponse;
        expect(errorData.code).toBe("NOT_AUTHOR");
      });

      it("should not edit deleted message", async () => {
        await client.login(owner.user.email, owner.password);

        // Create and delete a message
        const createResponse = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "To be deleted",
          },
        );

        const createData = (await createResponse.json()) as MessageResponse;
        await client.delete(`/api/v1/messages/${createData.message.id}`);

        // Try to edit
        const editResponse = await client.patch(
          `/api/v1/messages/${createData.message.id}`,
          {
            content: "Should fail",
          },
        );

        expect(editResponse.status).toBe(400);

        const errorData = (await editResponse.json()) as ErrorResponse;
        expect(errorData.code).toBe("MESSAGE_DELETED");
      });
    });
  });

  describe("Message Deletion (F004)", () => {
    describe("DELETE /api/v1/messages/:messageId", () => {
      it("should allow author to delete message (soft delete)", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a message
        const createResponse = await client.post(
          `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
          {
            content: "To be deleted",
          },
        );

        const createData = (await createResponse.json()) as MessageResponse;

        // Delete the message
        const deleteResponse = await client.delete(
          `/api/v1/messages/${createData.message.id}`,
        );

        expect(deleteResponse.status).toBe(200);
      });

      it("should not allow non-author to delete message", async () => {
        // Create message as owner
        const message = await createTestMessage({
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
          content: "Owner message",
        });

        // Login as member and try to delete
        await client.login(member.user.email, member.password);

        const response = await client.delete(`/api/v1/messages/${message.id}`);

        expect(response.status).toBe(403);
      });
    });
  });

  describe("Message Reactions (F012)", () => {
    let testMessage: MessageRecord;

    beforeEach(async () => {
      testMessage = await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "React to this!",
      });
    });

    describe("PUT /api/v1/messages/:messageId/reactions/:emoji", () => {
      it("should add a reaction", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.put(
          `/api/v1/messages/${testMessage.id}/reactions/👍`,
        );

        expect(response.status).toBe(201);
      });

      it("should be idempotent (adding same reaction twice)", async () => {
        await client.login(owner.user.email, owner.password);

        // Add reaction twice
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);
        const response = await client.put(
          `/api/v1/messages/${testMessage.id}/reactions/👍`,
        );

        expect(response.status).toBe(201);

        // Verify only one reaction
        const getResponse = await client.get(
          `/api/v1/messages/${testMessage.id}/reactions`,
        );

        const getData = (await getResponse.json()) as ReactionsResponse;
        const thumbsUp = getData.reactions.find((r) => r.emoji === "👍");
        expect(thumbsUp?.count).toBe(1);
      });

      it("should replace existing reaction with different emoji (one per user)", async () => {
        await client.login(owner.user.email, owner.password);

        // Add thumbs up
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

        // Add heart (should replace thumbs up)
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/❤️`);

        // Verify
        const response = await client.get(
          `/api/v1/messages/${testMessage.id}/reactions`,
        );

        const data = (await response.json()) as ReactionsResponse;

        // Should only have heart
        expect(data.reactions).toHaveLength(1);
        expect(data.reactions[0]!.emoji).toBe("❤️");
      });
    });

    describe("DELETE /api/v1/messages/:messageId/reactions/:emoji", () => {
      it("should remove own reaction", async () => {
        await client.login(owner.user.email, owner.password);

        // Add reaction
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

        // Remove reaction
        const response = await client.delete(
          `/api/v1/messages/${testMessage.id}/reactions/👍`,
        );

        expect(response.status).toBe(200);

        // Verify it's gone
        const getResponse = await client.get(
          `/api/v1/messages/${testMessage.id}/reactions`,
        );

        const getData = (await getResponse.json()) as ReactionsResponse;
        expect(getData.reactions).toHaveLength(0);
      });
    });

    describe("GET /api/v1/messages/:messageId/reactions", () => {
      it("should get reactions for message", async () => {
        await client.login(owner.user.email, owner.password);

        // Add reactions
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

        // Add reaction from different user
        client.clearAllCookies();
        await client.login(member.user.email, member.password);
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/❤️`);

        // Get reactions
        const response = await client.get(
          `/api/v1/messages/${testMessage.id}/reactions`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ReactionsResponse;
        expect(data.reactions).toHaveLength(2);
      });

      it("should include hasReacted flag for current user", async () => {
        await client.login(owner.user.email, owner.password);

        // Add reaction
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

        // Get reactions as owner (who reacted)
        const response = await client.get(
          `/api/v1/messages/${testMessage.id}/reactions`,
        );

        const data = (await response.json()) as ReactionsResponse;
        const thumbsUp = data.reactions.find((r) => r.emoji === "👍");
        expect(thumbsUp?.hasReacted).toBe(true);
      });

      it("should show aggregated count for same emoji from multiple users", async () => {
        // Owner adds thumbs up
        await client.login(owner.user.email, owner.password);
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

        // Member also adds thumbs up
        client.clearAllCookies();
        await client.login(member.user.email, member.password);
        await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

        // Get reactions
        const response = await client.get(
          `/api/v1/messages/${testMessage.id}/reactions`,
        );

        const data = (await response.json()) as ReactionsResponse;
        expect(data.reactions).toHaveLength(1);
        expect(data.reactions[0]!.emoji).toBe("👍");
        expect(data.reactions[0]!.count).toBe(2);
        expect(data.reactions[0]!.userIds).toHaveLength(2);
      });
    });
  });

  describe("Message with Mentions (F036 integration)", () => {
    it("should create message with user mention", async () => {
      await client.login(owner.user.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
        {
          content: `Hey @${member.user.username}, check this out!`,
        },
      );

      expect(response.status).toBe(201);
    });

    it("should create message with @everyone mention", async () => {
      await client.login(owner.user.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${testServer.defaultChannel!.id}/messages`,
        {
          content: "Attention @everyone!",
        },
      );

      expect(response.status).toBe(201);
    });
  });

  describe("Access Control", () => {
    it("should require authentication for message operations", async () => {
      const response = await client.get(
        `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=50`,
      );

      expect([401, 403]).toContain(response.status);
    });

    it("should require membership for message access", async () => {
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmember",
        emailVerified: true,
      });

      await client.login(nonMember.user.email, nonMember.password);

      const response = await client.get(
        `/api/v1/channels/${testServer.defaultChannel!.id}/messages?limit=50`,
      );

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_MEMBER");
    });
  });
});
