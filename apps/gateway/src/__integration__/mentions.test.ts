// Integration tests for mention counting functionality (F036)
// Tests the mention-specific aspects of unread indicators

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

// Helper to pause execution - needed for timestamp ordering
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Mention Counting (F036)", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; password: string };
  let otherUser: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    testUser = await createTestUser({
      email: "mention-test@test.commune.local",
      username: "mentionuser",
      emailVerified: true,
    });

    otherUser = await createTestUser({
      email: "other@test.commune.local",
      username: "otheruser",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: testUser.user.id,
      name: "Mention Test Server",
    });

    // Add other user as member
    await createTestMember({
      userId: otherUser.user.id,
      serverId: testServer.server.id,
    });

    if (!testServer.defaultChannel) {
      throw new Error("Default channel not created");
    }
  });

  describe("Mention count in unread-counts endpoint", () => {
    it("should return mentionCount=0 when no mentions", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create messages without mentions (from other user)
      await createTestMessages(3, {
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      expect(channelCount).toBeDefined();
      expect(channelCount!.unreadCount).toBe(3);
      expect(channelCount!.hasUnread).toBe(true);
      expect(channelCount!.mentionCount).toBe(0);
      expect(channelCount!.hasMention).toBe(false);
    });

    it("should count direct @username mentions", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create a message that mentions the test user
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
        content: `Hey @${testUser.user.username}, check this out!`,
        mentionsUserIds: [testUser.user.id],
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      expect(channelCount!.unreadCount).toBe(1);
      expect(channelCount!.mentionCount).toBe(1);
      expect(channelCount!.hasMention).toBe(true);
    });

    it("should count @everyone mentions", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create a message with @everyone
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
        content: "Attention @everyone!",
        mentionsEveryone: true,
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      expect(channelCount!.mentionCount).toBe(1);
      expect(channelCount!.hasMention).toBe(true);
    });

    it("should count multiple mentions in different messages", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Create multiple messages with mentions
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
        content: `Hey @${testUser.user.username}`,
        mentionsUserIds: [testUser.user.id],
      });

      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
        content: "Regular message",
      });

      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: otherUser.user.id,
        content: `@${testUser.user.username} again`,
        mentionsUserIds: [testUser.user.id],
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      expect(channelCount!.unreadCount).toBe(3);
      expect(channelCount!.mentionCount).toBe(2);
      expect(channelCount!.hasMention).toBe(true);
    });

    it("should not count self-mentions", async () => {
      await client.login(testUser.user.email, testUser.password);

      // User mentions themselves (shouldn't happen in practice, but test anyway)
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: testUser.user.id, // Own message
        content: `Testing @${testUser.user.username}`,
        mentionsUserIds: [testUser.user.id],
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      // Own messages shouldn't count as unread or mention
      expect(channelCount!.unreadCount).toBe(0);
      expect(channelCount!.mentionCount).toBe(0);
      expect(channelCount!.hasMention).toBe(false);
    });

    it("should not count mentions in own messages for @everyone", async () => {
      await client.login(testUser.user.email, testUser.password);

      // User sends @everyone (shouldn't trigger their own mention count)
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: testUser.user.id, // Own message
        content: "@everyone check this out",
        mentionsEveryone: true,
      });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );

      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find(
        (c) => c.channelId === testServer.defaultChannel!.id,
      );

      expect(channelCount!.unreadCount).toBe(0);
      expect(channelCount!.mentionCount).toBe(0);
    });
  });

  describe("Mention count reset on mark as read", () => {
    it("should reset mention count when marking channel as read", async () => {
      await client.login(testUser.user.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create messages with mentions
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: `Hey @${testUser.user.username}`,
        mentionsUserIds: [testUser.user.id],
      });

      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "@everyone announcement",
        mentionsEveryone: true,
      });

      // Verify mentions exist
      let response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      let data = (await response.json()) as UnreadCountsResponse;
      let channelCount = data.value.find((c) => c.channelId === channelId);

      expect(channelCount!.mentionCount).toBe(2);
      expect(channelCount!.hasMention).toBe(true);

      // Mark channel as read
      const markReadRes = await client.put(
        `/api/v1/channels/${channelId}/read-state`,
        {},
      );
      expect(markReadRes.status).toBe(200);

      // Verify mentions are cleared
      response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      data = (await response.json()) as UnreadCountsResponse;
      channelCount = data.value.find((c) => c.channelId === channelId);

      expect(channelCount!.unreadCount).toBe(0);
      expect(channelCount!.mentionCount).toBe(0);
      expect(channelCount!.hasMention).toBe(false);
    });

    it("should only count new mentions after mark as read", async () => {
      await client.login(testUser.user.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create initial mention
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: `First mention @${testUser.user.username}`,
        mentionsUserIds: [testUser.user.id],
      });

      // Mark as read
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Small delay to ensure timestamp ordering
      await sleep(100);

      // Create new mention after reading
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: `New mention @${testUser.user.username}`,
        mentionsUserIds: [testUser.user.id],
      });

      // Should only have 1 unread mention (the new one)
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find((c) => c.channelId === channelId);

      expect(channelCount!.unreadCount).toBe(1);
      expect(channelCount!.mentionCount).toBe(1);
    });
  });

  describe("Unread indicator clearing on channel switch", () => {
    it("should persist cleared state after fetching unread counts again", async () => {
      await client.login(testUser.user.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create unread messages
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Unread message",
      });

      // Verify unread exists
      let response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      let data = (await response.json()) as UnreadCountsResponse;
      let channelCount = data.value.find((c) => c.channelId === channelId);
      expect(channelCount!.hasUnread).toBe(true);

      // Simulate opening channel (mark as read)
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Fetch unread counts again (simulating server switch or reconnect)
      response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      data = (await response.json()) as UnreadCountsResponse;
      channelCount = data.value.find((c) => c.channelId === channelId);

      // Should still show as read (not unread)
      expect(channelCount!.unreadCount).toBe(0);
      expect(channelCount!.hasUnread).toBe(false);
    });

    it("should correctly handle rapid channel switching", async () => {
      await client.login(testUser.user.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Create initial unread
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "Message 1",
      });

      // First "open channel" - mark as read
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Simulate switching away and back (fetch counts, which should NOT overwrite read state)
      const response1 = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const data1 = (await response1.json()) as UnreadCountsResponse;
      const count1 = data1.value.find((c) => c.channelId === channelId);
      expect(count1!.hasUnread).toBe(false);

      // Second "open channel" - should still be read
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Third fetch - should still be read
      const response2 = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const data2 = (await response2.json()) as UnreadCountsResponse;
      const count2 = data2.value.find((c) => c.channelId === channelId);
      expect(count2!.hasUnread).toBe(false);
    });

    it("should show new messages as unread after switching back", async () => {
      await client.login(testUser.user.email, testUser.password);
      const channelId = testServer.defaultChannel!.id;

      // Open channel (mark as read)
      await client.put(`/api/v1/channels/${channelId}/read-state`, {});

      // Small delay
      await sleep(100);

      // New message arrives while user is in different channel
      await createTestMessage({
        channelId,
        authorId: otherUser.user.id,
        content: "New message while away",
      });

      // Fetch unread counts (simulating returning to server/channel list)
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/unread-counts`,
      );
      const data = (await response.json()) as UnreadCountsResponse;
      const channelCount = data.value.find((c) => c.channelId === channelId);

      // Should show new message as unread
      expect(channelCount!.unreadCount).toBe(1);
      expect(channelCount!.hasUnread).toBe(true);
    });
  });

  describe("Member search rate limiting", () => {
    it("should allow normal search requests", async () => {
      await client.login(testUser.user.email, testUser.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/members/search?q=test&limit=8`,
      );

      expect(response.status).toBe(200);
    });

    it("should return 429 after exceeding rate limit", async () => {
      await client.login(testUser.user.email, testUser.password);
      const serverId = testServer.server.id;

      // Make many rapid requests (rate limit is 30 per minute)
      const requests = [];
      for (let i = 0; i < 35; i++) {
        requests.push(
          client.get(`/api/v1/servers/${serverId}/members/search?q=a&limit=8`),
        );
      }

      const responses = await Promise.all(requests);
      const statuses = responses.map((r) => r.status);

      // At least some should be rate limited (429)
      const rateLimited = statuses.filter((s) => s === 429);
      expect(rateLimited.length).toBeGreaterThan(0);

      // The rate limited response should have the correct error format
      const limitedResponse = responses.find((r) => r.status === 429);
      if (limitedResponse) {
        const body = (await limitedResponse.json()) as any;
        expect(body.code).toBe("RATE_LIMITED");
        expect(body.message).toContain("Try again in");
      }
    });
  });
});
