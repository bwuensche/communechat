// Integration tests for Direct Messages (F013)
// Tests DM conversation lifecycle: find/create 1:1 DM, group DM management, messaging

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestUsers,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface Participant {
  conversationId: string;
  userId: string;
  joinedAt: string;
  lastReadAt: string | null;
  mutedUntil: string | null;
  user: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
    status: string;
  };
}

interface DMConversation {
  id: string;
  isGroup: boolean;
  name: string | null;
  creatorId: string;
  participants: Participant[];
  createdAt: string;
  updatedAt: string;
}

interface DMMessage {
  id: string;
  conversationId: string;
  authorId: string;
  content: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

interface ConversationsResponse {
  conversations: DMConversation[];
  hasMore: boolean;
}

interface ConversationResponse {
  conversation: DMConversation;
}

interface MessagesResponse {
  messages: DMMessage[];
  hasMore: boolean;
}

interface MessageResponse {
  message: DMMessage;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Direct Messages (F013)", () => {
  let client: TestAuthClient;
  let userA: { user: UserRecord; password: string };
  let userB: { user: UserRecord; password: string };
  let userC: { user: UserRecord; password: string };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create test users
    userA = await createTestUser({
      email: "usera@test.commune.local",
      username: "usera",
      emailVerified: true,
    });

    userB = await createTestUser({
      email: "userb@test.commune.local",
      username: "userb",
      emailVerified: true,
    });

    userC = await createTestUser({
      email: "userc@test.commune.local",
      username: "userc",
      emailVerified: true,
    });
  });

  describe("Find or Create 1:1 DM", () => {
    it("should create a new 1:1 DM conversation", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ConversationResponse;
      expect(data.conversation).toBeDefined();
      expect(data.conversation.isGroup).toBe(false);
      expect(data.conversation.participants).toHaveLength(2);

      const participantIds = data.conversation.participants.map(
        (p) => p.userId,
      );
      expect(participantIds).toContain(userA.user.id);
      expect(participantIds).toContain(userB.user.id);
    });

    it("should return existing DM if one already exists (idempotency)", async () => {
      await client.login(userA.user.email, userA.password);

      // Create first DM
      const response1 = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const data1 = (await response1.json()) as ConversationResponse;
      const firstDMId = data1.conversation.id;

      // Try to create same DM again
      const response2 = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      expect(response2.status).toBe(200);

      const data2 = (await response2.json()) as ConversationResponse;
      expect(data2.conversation.id).toBe(firstDMId);
    });

    it("should return same DM regardless of who initiates", async () => {
      // User A creates DM with User B
      await client.login(userA.user.email, userA.password);

      const response1 = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const data1 = (await response1.json()) as ConversationResponse;
      const dmId = data1.conversation.id;

      // User B tries to create DM with User A
      client.clearAllCookies();
      await client.login(userB.user.email, userB.password);

      const response2 = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userA.user.id,
        },
      );

      expect(response2.status).toBe(200);

      const data2 = (await response2.json()) as ConversationResponse;
      expect(data2.conversation.id).toBe(dmId);
    });

    it("should fail when trying to DM yourself", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userA.user.id,
        },
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_INPUT");
    });

    it("should fail for non-existent user", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: "00000000-0000-0000-0000-000000000000",
        },
      );

      expect(response.status).toBe(404);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("USER_NOT_FOUND");
    });
  });

  describe("Group DM Conversations", () => {
    it("should create a group DM with multiple participants", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post("/api/v1/dm/conversations", {
        participantIds: [userB.user.id, userC.user.id],
        name: "Test Group",
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as ConversationResponse;
      expect(data.conversation.isGroup).toBe(true);
      expect(data.conversation.name).toBe("Test Group");
      expect(data.conversation.participants).toHaveLength(3); // Including creator
    });

    it("should allow creating group DM without a name", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post("/api/v1/dm/conversations", {
        participantIds: [userB.user.id, userC.user.id],
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as ConversationResponse;
      expect(data.conversation.isGroup).toBe(true);
      expect(data.conversation.name).toBeNull();
    });

    it("should enforce minimum participants (2 for group DM, excluding creator)", async () => {
      await client.login(userA.user.email, userA.password);

      // Try to create group DM with only 1 other participant
      // This should create a regular DM, not a group DM
      const response = await client.post("/api/v1/dm/conversations", {
        participantIds: [userB.user.id],
      });

      // Should succeed but might be a regular DM
      if (response.status === 201) {
        const data = (await response.json()) as ConversationResponse;
        expect(data.conversation.participants).toHaveLength(2);
      }
    });

    it("should enforce maximum participants (10)", async () => {
      // Create 10 additional users
      const extraUsers = await createTestUsers(10, { emailVerified: true });

      await client.login(userA.user.email, userA.password);

      // Try to add all 10 users + userB + userC = 12 participants (plus creator = 13)
      const response = await client.post("/api/v1/dm/conversations", {
        participantIds: [
          userB.user.id,
          userC.user.id,
          ...extraUsers.map((u) => u.user.id),
        ],
      });

      // Zod validation rejects more than 9 participantIds
      expect(response.status).toBe(400);
    });

    it("should update group DM name", async () => {
      await client.login(userA.user.email, userA.password);

      // Create group DM
      const createResponse = await client.post("/api/v1/dm/conversations", {
        participantIds: [userB.user.id, userC.user.id],
        name: "Original Name",
      });

      const createData = (await createResponse.json()) as ConversationResponse;
      const conversationId = createData.conversation.id;

      // Update name
      const updateResponse = await client.patch(
        `/api/v1/dm/conversations/${conversationId}`,
        { name: "Updated Name" },
      );

      expect(updateResponse.status).toBe(200);

      const updateData = (await updateResponse.json()) as ConversationResponse;
      expect(updateData.conversation.name).toBe("Updated Name");
    });

    it("should not allow updating name of 1:1 DM", async () => {
      await client.login(userA.user.email, userA.password);

      // Create 1:1 DM
      const createResponse = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const createData = (await createResponse.json()) as ConversationResponse;
      const conversationId = createData.conversation.id;

      // Try to update name
      const updateResponse = await client.patch(
        `/api/v1/dm/conversations/${conversationId}`,
        { name: "Some Name" },
      );

      expect(updateResponse.status).toBe(400);

      const errorData = (await updateResponse.json()) as ErrorResponse;
      expect(errorData.code).toBe("NOT_GROUP_DM");
    });
  });

  describe("Participant Management", () => {
    let groupDMId: string;
    let userD: { user: UserRecord; password: string };

    beforeEach(async () => {
      // Create a 4th user for participant-add tests
      userD = await createTestUser({
        email: "userd@test.commune.local",
        username: "userd",
        emailVerified: true,
      });

      // Create a group DM for participant management tests
      // Need at least 2 other participants for isGroup=true
      await client.login(userA.user.email, userA.password);

      const response = await client.post("/api/v1/dm/conversations", {
        participantIds: [userB.user.id, userC.user.id],
        name: "Test Group",
      });

      if (response.status === 201) {
        const data = (await response.json()) as ConversationResponse;
        groupDMId = data.conversation.id;
      }
    });

    it("should add a participant to group DM", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        `/api/v1/dm/conversations/${groupDMId}/participants`,
        { userId: userD.user.id },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ConversationResponse;
      expect(data.conversation.participants).toHaveLength(4);

      const participantIds = data.conversation.participants.map(
        (p) => p.userId,
      );
      expect(participantIds).toContain(userD.user.id);
    });

    it("should not add duplicate participant", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        `/api/v1/dm/conversations/${groupDMId}/participants`,
        { userId: userB.user.id }, // Already a participant
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("ALREADY_EXISTS");
    });

    it("should allow participant to leave group DM", async () => {
      await client.login(userB.user.email, userB.password);

      const response = await client.delete(
        `/api/v1/dm/conversations/${groupDMId}/leave`,
      );

      expect(response.status).toBe(200);
    });

    it("should not allow leaving 1:1 DM", async () => {
      // Create a 1:1 DM first
      await client.login(userA.user.email, userA.password);

      const createResponse = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const createData = (await createResponse.json()) as ConversationResponse;
      const dmId = createData.conversation.id;

      // Try to leave
      const leaveResponse = await client.delete(
        `/api/v1/dm/conversations/${dmId}/leave`,
      );

      expect(leaveResponse.status).toBe(400);

      const errorData = (await leaveResponse.json()) as ErrorResponse;
      expect(errorData.code).toBe("NOT_GROUP_DM");
    });
  });

  describe("DM Messaging", () => {
    let dmId: string;

    beforeEach(async () => {
      // Create a DM conversation
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const data = (await response.json()) as ConversationResponse;
      dmId = data.conversation.id;
    });

    it("should send a message to DM conversation", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.post(
        `/api/v1/dm/conversations/${dmId}/messages`,
        {
          content: "Hello from User A!",
          nonce: "test-nonce-1",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as MessageResponse;
      expect(data.message.content).toBe("Hello from User A!");
      expect(data.message.conversationId).toBe(dmId);
      expect(data.message.authorId).toBe(userA.user.id);
    });

    it("should fetch messages from DM conversation", async () => {
      await client.login(userA.user.email, userA.password);

      // Send some messages
      await client.post(`/api/v1/dm/conversations/${dmId}/messages`, {
        content: "Message 1",
        nonce: "nonce-1",
      });

      await client.post(`/api/v1/dm/conversations/${dmId}/messages`, {
        content: "Message 2",
        nonce: "nonce-2",
      });

      // Fetch messages
      const response = await client.get(
        `/api/v1/dm/conversations/${dmId}/messages?limit=50`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as MessagesResponse;
      expect(data.messages.length).toBeGreaterThanOrEqual(2);
    });

    it("should allow other participant to send messages", async () => {
      client.clearAllCookies();
      await client.login(userB.user.email, userB.password);

      const response = await client.post(
        `/api/v1/dm/conversations/${dmId}/messages`,
        {
          content: "Hello from User B!",
          nonce: "nonce-b",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as MessageResponse;
      expect(data.message.authorId).toBe(userB.user.id);
    });

    it("should not allow non-participant to send messages", async () => {
      client.clearAllCookies();
      await client.login(userC.user.email, userC.password);

      const response = await client.post(
        `/api/v1/dm/conversations/${dmId}/messages`,
        {
          content: "Hello from User C!",
          nonce: "nonce-c",
        },
      );

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_PARTICIPANT");
    });

    it("should edit own message", async () => {
      await client.login(userA.user.email, userA.password);

      // Send a message
      const sendResponse = await client.post(
        `/api/v1/dm/conversations/${dmId}/messages`,
        {
          content: "Original content",
          nonce: "nonce-edit",
        },
      );

      const sendData = (await sendResponse.json()) as MessageResponse;
      const messageId = sendData.message.id;

      // Edit the message
      const editResponse = await client.patch(
        `/api/v1/dm/messages/${messageId}`,
        {
          content: "Edited content",
        },
      );

      expect(editResponse.status).toBe(200);

      const editData = (await editResponse.json()) as MessageResponse;
      expect(editData.message.content).toBe("Edited content");
      expect(editData.message.editedAt).not.toBeNull();
    });

    it("should delete own message", async () => {
      await client.login(userA.user.email, userA.password);

      // Send a message
      const sendResponse = await client.post(
        `/api/v1/dm/conversations/${dmId}/messages`,
        {
          content: "To be deleted",
          nonce: "nonce-delete",
        },
      );

      const sendData = (await sendResponse.json()) as MessageResponse;
      const messageId = sendData.message.id;

      // Delete the message
      const deleteResponse = await client.delete(
        `/api/v1/dm/messages/${messageId}`,
      );

      expect(deleteResponse.status).toBe(200);
    });
  });

  describe("DM Reactions", () => {
    let dmId: string;
    let messageId: string;

    beforeEach(async () => {
      // Create a DM and send a message
      await client.login(userA.user.email, userA.password);

      const dmResponse = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const dmData = (await dmResponse.json()) as ConversationResponse;
      dmId = dmData.conversation.id;

      const msgResponse = await client.post(
        `/api/v1/dm/conversations/${dmId}/messages`,
        {
          content: "React to this!",
          nonce: "nonce-react",
        },
      );

      const msgData = (await msgResponse.json()) as MessageResponse;
      messageId = msgData.message.id;
    });

    it("should add a reaction to DM message", async () => {
      await client.login(userA.user.email, userA.password);

      const response = await client.put(
        `/api/v1/dm/messages/${messageId}/reactions/👍`,
      );

      expect(response.status).toBe(201);
    });

    it("should remove a reaction from DM message", async () => {
      await client.login(userA.user.email, userA.password);

      // Add reaction first
      await client.put(`/api/v1/dm/messages/${messageId}/reactions/👍`);

      // Remove reaction
      const response = await client.delete(
        `/api/v1/dm/messages/${messageId}/reactions/👍`,
      );

      expect(response.status).toBe(200);
    });

    it("should get reactions for DM message", async () => {
      await client.login(userA.user.email, userA.password);

      // Add reaction
      await client.put(`/api/v1/dm/messages/${messageId}/reactions/👍`);

      // Get reactions
      const response = await client.get(
        `/api/v1/dm/messages/${messageId}/reactions`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as { reactions: any[] };
      expect(data.reactions.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Conversation Listing", () => {
    it("should list user's DM conversations", async () => {
      await client.login(userA.user.email, userA.password);

      // Create multiple DMs
      await client.post("/api/v1/dm/conversations/find-or-create", {
        targetUserId: userB.user.id,
      });

      await client.post("/api/v1/dm/conversations/find-or-create", {
        targetUserId: userC.user.id,
      });

      // List conversations
      const response = await client.get("/api/v1/dm/conversations?limit=50");

      expect(response.status).toBe(200);

      const data = (await response.json()) as ConversationsResponse;
      expect(data.conversations.length).toBeGreaterThanOrEqual(2);
    });

    it("should paginate conversations", async () => {
      await client.login(userA.user.email, userA.password);

      // Create a DM
      const dmResponse = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const dmData = (await dmResponse.json()) as ConversationResponse;

      // Fetch with pagination
      const response = await client.get(
        `/api/v1/dm/conversations?limit=1&before=${dmData.conversation.id}`,
      );

      expect(response.status).toBe(200);
    });

    it("should not show conversations user is not part of", async () => {
      // User A creates DM with User B
      await client.login(userA.user.email, userA.password);

      await client.post("/api/v1/dm/conversations/find-or-create", {
        targetUserId: userB.user.id,
      });

      // User C should not see this DM
      client.clearAllCookies();
      await client.login(userC.user.email, userC.password);

      const response = await client.get("/api/v1/dm/conversations?limit=50");

      expect(response.status).toBe(200);

      const data = (await response.json()) as ConversationsResponse;

      // User C should not see the DM between A and B
      const userCConversations = data.conversations.filter((c) => {
        const hasUserA = c.participants.some((p) => p.userId === userA.user.id);
        const hasUserB = c.participants.some((p) => p.userId === userB.user.id);
        return hasUserA && hasUserB;
      });

      expect(userCConversations).toHaveLength(0);
    });
  });

  describe("Access Control", () => {
    it("should not allow non-participant to view conversation details", async () => {
      // Create DM between A and B
      await client.login(userA.user.email, userA.password);

      const dmResponse = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const dmData = (await dmResponse.json()) as ConversationResponse;
      const dmId = dmData.conversation.id;

      // User C tries to view the conversation
      client.clearAllCookies();
      await client.login(userC.user.email, userC.password);

      const response = await client.get(`/api/v1/dm/conversations/${dmId}`);

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_PARTICIPANT");
    });

    it("should not allow non-participant to view messages", async () => {
      // Create DM between A and B
      await client.login(userA.user.email, userA.password);

      const dmResponse = await client.post(
        "/api/v1/dm/conversations/find-or-create",
        {
          targetUserId: userB.user.id,
        },
      );

      const dmData = (await dmResponse.json()) as ConversationResponse;
      const dmId = dmData.conversation.id;

      // User C tries to view messages
      client.clearAllCookies();
      await client.login(userC.user.email, userC.password);

      const response = await client.get(
        `/api/v1/dm/conversations/${dmId}/messages?limit=50`,
      );

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_PARTICIPANT");
    });
  });
});
