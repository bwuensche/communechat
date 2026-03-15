// Integration tests for read state / unread separator functionality (F035)
// Tests the read state endpoints and verifies separator behavior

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
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface ChannelReadStateInfo {
  channelId: string;
  userId: string;
  lastReadAt: string;
  lastReadMessageId: string | null;
}

interface ReadStateResponse {
  ok: boolean;
  value: ChannelReadStateInfo | null;
}

interface UnreadCount {
  channelId: string;
  unreadCount: number;
  hasUnread: boolean;
  mentionCount: number;
  hasMention: boolean;
}

interface UnreadCountsResponse {
  ok: boolean;
  value: UnreadCount[];
}

interface MessageWithAuthor {
  id: string;
  channelId: string;
  content: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  createdAt: string;
}

interface MessagesResponse {
  messages: MessageWithAuthor[];
  hasMore: boolean;
  firstUnreadMessageId?: string | null;
}

// Helper to pause execution - needed for timestamp ordering
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Read State - Unread Separator (F035)", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; email: string; password: string };
  let otherUser: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    testUser = await createTestUser({
      email: "readstate@test.commune.local",
      username: "readstateuser",
      emailVerified: true,
    });

    // Second user to author messages (own messages don't count as unread)
    otherUser = await createTestUser({
      email: "otheruser@test.commune.local",
      username: "otheruser",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: testUser.user.id,
      name: "Read State Test Server",
    });

    // Add otherUser as member
    await createTestMember({
      userId: otherUser.user.id,
      serverId: testServer.server.id,
    });

    if (!testServer.defaultChannel) {
      throw new Error("Default channel not created");
    }
  });

  describe("GET /api/v1/channels/:channelId/read-state", () => {
    it("should return null for first-time channel visit", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.get(
        `/api/v1/channels/${testServer.defaultChannel!.id}/read-state`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ReadStateResponse;
      expect(data.ok).toBe(true);
      expect(data.value).toBeNull();
    });

    it("should require authentication", async () => {
      const response = await client.get(
        `/api/v1/channels/${testServer.defaultChannel!.id}/read-state`,
      );

      expect(response.status).toBe(401);
    });
  });

  describe("PUT /api/v1/channels/:channelId/read-state", () => {
    it("should mark channel as read", async () => {
      await client.login(testUser.email, testUser.password);

      // Create some messages first
      await createTestMessages(3, {
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
      });

      // Mark as read
      const response = await client.put(
        `/api/v1/channels/${testServer.defaultChannel!.id}/read-state`,
        {},
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ReadStateResponse;
      expect(data.ok).toBe(true);
      expect(data.value).not.toBeNull();
      expect(data.value!.channelId).toBe(testServer.defaultChannel!.id);
      expect(data.value!.userId).toBe(testUser.user.id);
    });

    it("should require CSRF token", async () => {
      await client.login(testUser.email, testUser.password);
      client.clearCsrfToken();

      const response = await client.put(
        `/api/v1/channels/${testServer.defaultChannel!.id}/read-state`,
        {},
      );

      expect(response.status).toBe(403);
    });
  });

  describe("GET /api/v1/servers/:serverId/unread-counts", () => {
    it("should return unread counts for all channels", async () => {
      await client.login(testUser.email, testUser.password);

      // Create some messages
      await createTestMessages(5, {
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as UnreadCountsResponse;
      expect(data.ok).toBe(true);
      expect(Array.isArray(data.value)).toBe(true);

      // Find the default channel
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );
      expect(channelCount).toBeDefined();
      expect(channelCount!.unreadCount).toBe(5);
      expect(channelCount!.hasUnread).toBe(true);
    });

    it("should return zero after marking as read", async () => {
      await client.login(testUser.email, testUser.password);

      // Create messages
      await createTestMessages(3, {
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
      });

      // Mark as read
      await client.put(
        `/api/v1/channels/${testServer.defaultChannel!.id}/read-state`,
        {},
      );

      // Check unread counts
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      expect(channelCount!.unreadCount).toBe(0);
      expect(channelCount!.hasUnread).toBe(false);
    });
  });

  describe("Unread Separator Movement", () => {
    it("should move separator when new messages are added after reading", async () => {
      await client.login(testUser.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Step 1: Create initial messages
      const initialMessages = await createTestMessages(3, {
        channelId,
        authorId: otherUser.user.id,
      });
      expect(initialMessages.length).toBe(3);

      // Step 2: Fetch messages - should see firstUnreadMessageId as null (first visit)
      const messagesRes1 = await client.get(
        `/api/v1/channels/${channelId}/messages?limit=50`,
      );
      expect(messagesRes1.status).toBe(200);
      const messagesData1 = (await messagesRes1.json()) as MessagesResponse;
      // First visit - no separator (null)
      expect(messagesData1.firstUnreadMessageId).toBeNull();

      // Step 3: Mark channel as read
      const markReadRes = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        {},
      );
      expect(markReadRes.status).toBe(200);

      // Small delay to ensure timestamp ordering
      await sleep(100);

      // Step 4: Add more messages AFTER marking as read
      const newMessages = await createTestMessages(2, {
        channelId,
        authorId: otherUser.user.id,
      });
      expect(newMessages.length).toBe(2);

      // Step 5: Fetch messages again - should see firstUnreadMessageId pointing to new message
      const messagesRes2 = await client.get(
        `/api/v1/channels/${channelId}/messages?limit=50`,
      );
      expect(messagesRes2.status).toBe(200);
      const messagesData2 = (await messagesRes2.json()) as MessagesResponse;

      // Now we should have a firstUnreadMessageId pointing to the first new message
      expect(messagesData2.firstUnreadMessageId).not.toBeNull();
      expect(messagesData2.firstUnreadMessageId).toBe(newMessages[0]!.id);

      // Step 6: Verify unread count shows 2 unread
      const unreadRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const unreadData = (await unreadRes.json()) as UnreadCountsResponse;
      const channelCount = unreadData.value.find(
        (c) => c.channelId === channelId,
      );
      expect(channelCount!.unreadCount).toBe(2);
      expect(channelCount!.hasUnread).toBe(true);

      // Step 7: Mark as read again
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Small delay
      await sleep(100);

      // Step 8: Add one more message
      const finalMessage = await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Final message after second read",
      });

      // Step 9: Fetch messages - separator should have moved to the newest message
      const messagesRes3 = await client.get(
        `/api/v1/channels/${channelId}/messages?limit=50`,
      );
      expect(messagesRes3.status).toBe(200);
      const messagesData3 = (await messagesRes3.json()) as MessagesResponse;

      expect(messagesData3.firstUnreadMessageId).not.toBeNull();
      expect(messagesData3.firstUnreadMessageId).toBe(finalMessage.id);
    });

    it("should not show separator when all messages are read", async () => {
      await client.login(testUser.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create messages
      await createTestMessages(3, {
        channelId,
        authorId: otherUser.user.id,
      });

      // Mark as read
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Fetch messages - no new messages, so no separator
      const messagesRes = await client.get(
        `/api/v1/channels/${channelId}/messages?limit=50`,
      );
      expect(messagesRes.status).toBe(200);
      const messagesData = (await messagesRes.json()) as MessagesResponse;

      // No unread messages means null separator
      expect(messagesData.firstUnreadMessageId).toBeNull();
    });

    it("should persist read state across sessions", async () => {
      const channelId = testServer.defaultChannel!.id;

      // Session 1: Login, create messages, mark as read
      await client.login(testUser.email, testUser.password);

      await createTestMessages(3, {
        channelId,
        authorId: otherUser.user.id,
      });

      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Logout
      await client.logout();
      client.clearAllCookies();

      // Small delay
      await sleep(100);

      // Add new message while logged out (simulating another user)
      const newMessage = await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Message added while away",
      });

      // Session 2: Login again
      await client.login(testUser.email, testUser.password);

      // Fetch messages - should show the new message as unread
      const messagesRes = await client.get(
        `/api/v1/channels/${channelId}/messages?limit=50`,
      );
      expect(messagesRes.status).toBe(200);
      const messagesData = (await messagesRes.json()) as MessagesResponse;

      // The separator should point to the message added while away
      expect(messagesData.firstUnreadMessageId).toBe(newMessage.id);
    });
  });

  describe("Error Handling", () => {
    it("should return 403 for non-member accessing read state", async () => {
      // Create a user who is NOT a member of the server
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmemberuser",
        emailVerified: true,
      });

      await client.login(nonMember.email, nonMember.password);

      const response = await client.get(
        `/api/v1/channels/${testServer.defaultChannel!.id}/read-state`,
      );

      expect(response.status).toBe(403);
    });

    it("should reject non-existent channel", async () => {
      await client.login(testUser.email, testUser.password);

      const fakeChannelId = "00000000-0000-0000-0000-000000000000";
      const response = await client.get(
        `/api/v1/channels/${fakeChannelId}/read-state`,
      );

      // Membership check fails before existence check (security: don't leak channel existence)
      expect([403, 404]).toContain(response.status);
    });
  });

  describe("lastReadMessageId Tracking", () => {
    it("should track lastReadMessageId when marking as read", async () => {
      await client.login(testUser.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create messages
      const messages = await createTestMessages(3, {
        channelId,
        authorId: otherUser.user.id,
      });

      // Mark as read
      const markReadRes = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        {},
      );

      expect(markReadRes.status).toBe(200);

      const markReadData = (await markReadRes.json()) as ReadStateResponse;
      expect(markReadData.ok).toBe(true);
      expect(markReadData.value).not.toBeNull();
      // lastReadMessageId should be set to the latest message
      expect(markReadData.value!.lastReadMessageId).toBe(messages[2]!.id);
    });

    it("should support marking up to specific message", async () => {
      await client.login(testUser.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create messages with delays to ensure ordering
      const msg1 = await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "First message",
      });
      await sleep(50);
      const msg2 = await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Second message",
      });
      await sleep(50);
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Third message",
      });

      // Mark as read up to second message only
      const markReadRes = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        { upToMessageId: msg2.id },
      );

      expect(markReadRes.status).toBe(200);

      // Get unread counts - should still have 1 unread
      const unreadRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const unreadData = (await unreadRes.json()) as UnreadCountsResponse;
      const channelCount = unreadData.value.find(
        (c) => c.channelId === channelId,
      );

      // The third message should still be unread
      expect(channelCount!.unreadCount).toBe(1);
    });

    it("should update lastReadAt timestamp", async () => {
      await client.login(testUser.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create a message
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Test message",
      });

      // Mark as read
      const markReadRes = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        {},
      );

      const markReadData = (await markReadRes.json()) as ReadStateResponse;
      expect(markReadData.value!.lastReadAt).toBeDefined();

      const firstReadTime = new Date(markReadData.value!.lastReadAt);

      // Small delay
      await sleep(100);

      // Add another message and mark as read again
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Another message",
      });

      const markReadRes2 = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        {},
      );

      const markReadData2 = (await markReadRes2.json()) as ReadStateResponse;
      const secondReadTime = new Date(markReadData2.value!.lastReadAt);

      // Second read time should be after first
      expect(secondReadTime.getTime()).toBeGreaterThan(firstReadTime.getTime());
    });
  });

  describe("Multiple Channel Read States", () => {
    it("should track read state independently per channel", async () => {
      await client.login(testUser.email, testUser.password);

      // Create a second channel
      const createChannelRes = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        { name: "second-channel", type: "text" },
      );
      const createChannelData = await createChannelRes.json();
      const secondChannelId = (createChannelData as any).channel.id;

      const firstChannelId = testServer.defaultChannel!.id;

      // Create messages in both channels
      await createTestMessages(3, {
        channelId: firstChannelId,
        authorId: otherUser.user.id,
      });

      await createTestMessages(5, {
        channelId: secondChannelId,
        authorId: otherUser.user.id,
      });

      // Mark only first channel as read
      await client.put(`/api/v1/channels/${firstChannelId}/read-state`, {});

      // Get unread counts
      const unreadRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const unreadData = (await unreadRes.json()) as UnreadCountsResponse;

      const firstChannelCount = unreadData.value.find(
        (c) => c.channelId === firstChannelId,
      );
      const secondChannelCount = unreadData.value.find(
        (c) => c.channelId === secondChannelId,
      );

      // First channel should have 0 unread
      expect(firstChannelCount!.unreadCount).toBe(0);
      expect(firstChannelCount!.hasUnread).toBe(false);

      // Second channel should still have 5 unread
      expect(secondChannelCount!.unreadCount).toBe(5);
      expect(secondChannelCount!.hasUnread).toBe(true);
    });
  });

  describe("Read State with Multiple Users", () => {
    it("should track read state independently per user", async () => {
      const channelId = testServer.defaultChannel!.id;

      // Create a second user who is a member
      const secondUser = await createTestUser({
        email: "second@test.commune.local",
        username: "seconduser",
        emailVerified: true,
      });

      // Add second user as member
      await createTestMember({
        userId: secondUser.user.id,
        serverId: testServer.server.id,
      });

      // Create messages (from first user)
      await createTestMessages(3, {
        channelId,
        authorId: otherUser.user.id,
      });

      // First user marks channel as read
      await client.login(testUser.email, testUser.password);
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Second user checks unread counts - should still have unread
      await client.login(secondUser.email, secondUser.password);
      const unreadRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const unreadData = (await unreadRes.json()) as UnreadCountsResponse;
      const channelCount = unreadData.value.find(
        (c) => c.channelId === channelId,
      );

      // Second user should have 3 unread (they didn't read yet)
      expect(channelCount!.unreadCount).toBe(3);
      expect(channelCount!.hasUnread).toBe(true);
    });
  });

  describe("Empty Channel Handling", () => {
    it("should handle marking empty channel as read", async () => {
      await client.login(testUser.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Mark empty channel as read (no messages)
      const response = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        {},
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ReadStateResponse;
      expect(data.ok).toBe(true);
      // lastReadMessageId should be null when no messages
      expect(data.value!.lastReadMessageId).toBeNull();
    });
  });
});
