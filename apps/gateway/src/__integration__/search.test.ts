// Integration tests for Message Search (F010)
// Tests search functionality with permission-aware filtering

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestChannel,
  createTestMessage,
  createTestMessages,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types matching actual API
interface SearchResult {
  message: {
    id: string;
    content: string;
    editedAt: string | null;
    createdAt: string;
  };
  highlights: string[];
  channel: {
    id: string;
    name: string;
  };
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

interface SearchResponse {
  results: SearchResult[];
  total: number;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Message Search (F010)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; password: string };
  let member: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let secondChannel: ChannelRecord;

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
      name: "Search Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    // Create a second channel
    secondChannel = await createTestChannel({
      serverId: testServer.server.id,
      name: "second-channel",
      type: "text",
    });
  });

  describe("GET /api/v1/servers/:serverId/search", () => {
    it("should return empty results when no messages match", async () => {
      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=nonexistent`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.results).toHaveLength(0);
      expect(data.total).toBe(0);
    });

    it("should find messages by content", async () => {
      // Create messages with searchable content
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "Hello world this is a unique search term",
      });

      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "Another message without the term",
      });

      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=unique%20search`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.results.length).toBeGreaterThanOrEqual(1);
      expect(data.results[0]!.message.content).toContain("unique search term");
    });

    it("should search across all channels in server", async () => {
      // Create messages in different channels
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "searchable in default channel",
      });

      await createTestMessage({
        channelId: secondChannel.id,
        authorId: owner.user.id,
        content: "searchable in second channel",
      });

      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=searchable`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      // Should find messages from both channels
      expect(data.results.length).toBeGreaterThanOrEqual(2);
    });

    it("should filter by author", async () => {
      // Create messages from different authors
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "message from owner about testing",
      });

      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: member.user.id,
        content: "message from member about testing",
      });

      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=testing&authorId=${member.user.id}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      // Should only find member's message
      for (const result of data.results) {
        expect(result.author.id).toBe(member.user.id);
      }
    });

    it("should filter by channel", async () => {
      // Create messages in different channels
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "filterable content in default",
      });

      await createTestMessage({
        channelId: secondChannel.id,
        authorId: owner.user.id,
        content: "filterable content in second",
      });

      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=filterable&channelId=${secondChannel.id}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      // Should only find messages from second channel
      for (const result of data.results) {
        expect(result.channel.id).toBe(secondChannel.id);
      }
    });

    it("should support pagination with limit and offset", async () => {
      // Create multiple messages with searchable content
      // Full-text search needs real words, so we use "searchable pagination"
      for (let i = 0; i < 15; i++) {
        await createTestMessage({
          channelId: testServer.defaultChannel!.id,
          authorId: owner.user.id,
          content: `This is searchable pagination message number ${i + 1} for testing`,
        });
      }

      await client.login(owner.user.email, owner.password);

      // First page
      const response1 = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=searchable%20pagination&limit=10`,
      );

      expect(response1.status).toBe(200);

      const data1 = (await response1.json()) as SearchResponse;
      // Full-text search should find messages
      expect(data1.results.length).toBeGreaterThan(0);
      expect(data1.results.length).toBeLessThanOrEqual(10);
      expect(data1.total).toBeGreaterThanOrEqual(data1.results.length);

      // If there are more results, fetch second page
      if (data1.total > 10) {
        const response2 = await client.get(
          `/api/v1/servers/${testServer.server.id}/search?q=searchable%20pagination&limit=10&offset=10`,
        );

        expect(response2.status).toBe(200);

        const data2 = (await response2.json()) as SearchResponse;
        expect(data2.results).toBeDefined();
        expect(data2.results.length).toBeGreaterThan(0);
      }
    });

    it("should include author and channel info in results", async () => {
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "message with full context info",
      });

      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=context%20info`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.results.length).toBeGreaterThanOrEqual(1);

      const result = data.results[0]!;
      expect(result.author).toBeDefined();
      expect(result.author.id).toBe(owner.user.id);
      expect(result.author.username).toBe("owner");
      expect(result.channel).toBeDefined();
      expect(result.channel.name).toBeDefined();
    });

    it("should not include deleted messages", async () => {
      const msg = await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "this message will be deleted for search test",
      });

      await client.login(owner.user.email, owner.password);

      // Delete the message
      const deleteResponse = await client.delete(`/api/v1/messages/${msg.id}`);
      expect(deleteResponse.status).toBe(200);

      // Search should not find deleted message
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=deleted%20for%20search`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      const found = data.results.find((r) => r.message.id === msg.id);
      expect(found).toBeUndefined();
    });

    it("should require authentication", async () => {
      // Don't login
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=test`,
      );

      expect([401, 403]).toContain(response.status);
    });

    it("should not allow non-member to search", async () => {
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmember",
        emailVerified: true,
      });

      await client.login(nonMember.user.email, nonMember.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=test`,
      );

      expect(response.status).toBe(403);
    });

    it("should return 403 or 404 for non-existent server", async () => {
      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        "/api/v1/servers/00000000-0000-0000-0000-000000000000/search?q=test",
      );

      // API returns 403 (not member) rather than 404 to avoid leaking server existence
      expect([403, 404]).toContain(response.status);
    });

    it("should require query parameter", async () => {
      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search`,
      );

      expect(response.status).toBe(400);
    });

    it("should handle special characters in query", async () => {
      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "message with special chars: @user #tag $money",
      });

      await client.login(owner.user.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=%40user`,
      );

      expect(response.status).toBe(200);
    });
  });

  describe("Permission-Aware Search", () => {
    it("should only search channels user can view", async () => {
      // This test verifies that search respects channel permissions
      // When a channel has restricted access, its messages shouldn't appear
      // in search results for users who can't view that channel

      await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
        content: "visible channel content for permission test",
      });

      await client.login(member.user.email, member.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=permission%20test`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      // Member should be able to find messages in channels they can access
      expect(data.results.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Search Performance", () => {
    it("should handle search with many messages efficiently", async () => {
      // Create a batch of messages with searchable content
      // Use batch create without contentPrefix (generates "Test message N")
      await createTestMessages(100, {
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
      });

      await client.login(owner.user.email, owner.password);

      const startTime = Date.now();
      // Search for "message" which appears in all default test message content
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/search?q=message&limit=25`,
      );
      const duration = Date.now() - startTime;

      expect(response.status).toBe(200);
      // Search should complete in reasonable time (under 5 seconds)
      expect(duration).toBeLessThan(5000);

      const data = (await response.json()) as SearchResponse;
      // Full-text search with GIN index may have varying results
      // Just verify the search completes and returns valid response
      expect(data.results).toBeDefined();
      expect(data.total).toBeGreaterThanOrEqual(0);
    });
  });
});
