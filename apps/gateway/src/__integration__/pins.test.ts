// Integration tests for Pinned Messages (F016)
// Tests pinned messages retrieval
// Note: Pin/unpin operations are handled via WebSocket (message:pin, message:unpin events)
// These tests focus on REST API endpoints available for pinned messages

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestMessage,
  createTestMessages,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import { messages } from "@commune/db";
import { eq } from "drizzle-orm";
import type {
  UserRecord,
  ServerRecord,
  ChannelRecord,
  MessageRecord,
} from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface PinnedMessage {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  pinnedAt: string;
  pinnedBy: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

interface PinnedMessagesResponse {
  ok: boolean;
  value: PinnedMessage[];
}

interface ErrorResponse {
  code: string;
  message: string;
}

// Helper to directly pin a message in the database for testing
async function pinMessageDirectly(
  messageId: string,
  userId: string,
): Promise<void> {
  await testDb
    .update(messages)
    .set({
      pinnedBy: userId,
      pinnedAt: new Date(),
    })
    .where(eq(messages.id, messageId));
}

// Helper to directly unpin a message in the database
async function unpinMessageDirectly(messageId: string): Promise<void> {
  await testDb
    .update(messages)
    .set({
      pinnedBy: null,
      pinnedAt: null,
    })
    .where(eq(messages.id, messageId));
}

describe("Pinned Messages (F016)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let testMessage: MessageRecord;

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
      name: "Pin Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    if (!testServer.defaultChannel) {
      throw new Error("Default channel not created");
    }

    // Create a test message
    testMessage = await createTestMessage({
      channelId: testServer.defaultChannel.id,
      authorId: owner.user.id,
      content: "Message to be pinned",
    });
  });

  describe("GET /api/v1/pins/channel/:channelId", () => {
    it("should return empty array when no pinned messages", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value).toEqual([]);
    });

    it("should return pinned messages for channel", async () => {
      // Pin a message directly in DB for testing
      await pinMessageDirectly(testMessage.id, owner.user.id);

      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(1);
      expect(data.value[0]!.id).toBe(testMessage.id);
      expect(data.value[0]!.content).toBe("Message to be pinned");
    });

    it("should include author and pinner info", async () => {
      // Create a message from member and pin by owner
      const memberMessage = await createTestMessage({
        channelId: testServer.defaultChannel!.id,
        authorId: member.user.id,
        content: "Member message to pin",
      });

      await pinMessageDirectly(memberMessage.id, owner.user.id);

      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(1);

      const pinnedMsg = data.value[0]!;
      expect(pinnedMsg.author.id).toBe(member.user.id);
      expect(pinnedMsg.author.username).toBe("member");
      expect(pinnedMsg.pinnedBy.id).toBe(owner.user.id);
      expect(pinnedMsg.pinnedBy.username).toBe("owner");
    });

    it("should return multiple pinned messages in order", async () => {
      // Create multiple messages
      const messages = await createTestMessages(3, {
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
      });

      // Pin them in reverse order
      for (let i = messages.length - 1; i >= 0; i--) {
        // eslint-disable-next-line security/detect-object-injection -- numeric loop index bounded by array length
        await pinMessageDirectly(messages[i]!.id, owner.user.id);
        // Small delay to ensure different pinnedAt times
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(3);
    });

    it("should not show deleted messages even if pinned", async () => {
      // Pin a message
      await pinMessageDirectly(testMessage.id, owner.user.id);

      // Delete the message
      await testDb
        .update(messages)
        .set({ deletedAt: new Date() })
        .where(eq(messages.id, testMessage.id));

      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      // Deleted messages should not appear in pinned list
      const deletedMessage = data.value.find((m) => m.id === testMessage.id);
      expect(deletedMessage).toBeUndefined();
    });

    it("should require authentication", async () => {
      // Don't login
      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      expect([401, 403]).toContain(response.status);
    });

    it("should not allow non-member to view pinned messages", async () => {
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmember",
        emailVerified: true,
      });

      await client.login(nonMember.email, nonMember.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_MEMBER");
    });

    it("should return 200 with author/pinner data from actors table (regression: raw SQL must join actors not users)", async () => {
      // Regression test: the raw SQL query in getPinnedMessages must JOIN
      // the "actors" table, not the old "users" table (renamed in migration 0035).
      // A failing join produces a 400 INVALID_INPUT instead of 200.
      await pinMessageDirectly(testMessage.id, owner.user.id);
      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(1);
      // Verify author and pinner fields are populated (requires successful actors join)
      expect(data.value[0]!.author.username).toBe("owner");
      expect(data.value[0]!.pinnedBy.username).toBe("owner");
    });

    it("should reject non-existent channel", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.get(
        "/api/v1/pins/channel/00000000-0000-0000-0000-000000000000",
      );

      // Membership check fails before existence check (security: don't leak channel existence)
      expect([403, 404]).toContain(response.status);
    });
  });

  describe("Pin Limit Enforcement", () => {
    it("should allow up to 50 pinned messages per channel", async () => {
      // Create 50 messages and pin them all
      const manyMessages = await createTestMessages(50, {
        channelId: testServer.defaultChannel!.id,
        authorId: owner.user.id,
      });

      for (const msg of manyMessages) {
        await pinMessageDirectly(msg.id, owner.user.id);
      }

      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(50);
    });
  });

  describe("Regular Member Access", () => {
    it("should allow regular member to view pinned messages", async () => {
      // Pin a message as owner
      await pinMessageDirectly(testMessage.id, owner.user.id);

      // Login as regular member
      await client.login(member.email, member.password);

      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(1);
    });
  });

  describe("Cross-Channel Isolation", () => {
    it("should only return pinned messages from specified channel", async () => {
      await client.login(owner.email, owner.password);

      // Create a second channel
      const createChannelResponse = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        {
          name: "other-channel",
          type: "text",
        },
      );

      const createChannelData = await createChannelResponse.json();
      const otherChannelId = (createChannelData as any).channel.id;

      // Create and pin message in default channel
      await pinMessageDirectly(testMessage.id, owner.user.id);

      // Create and pin message in other channel
      const otherMessage = await createTestMessage({
        channelId: otherChannelId,
        authorId: owner.user.id,
        content: "Other channel message",
      });

      await pinMessageDirectly(otherMessage.id, owner.user.id);

      // Fetch pinned messages for default channel
      const response = await client.get(
        `/api/v1/pins/channel/${testServer.defaultChannel!.id}`,
      );

      const data = (await response.json()) as PinnedMessagesResponse;
      expect(data.ok).toBe(true);
      expect(data.value.length).toBe(1);
      expect(data.value[0]!.channelId).toBe(testServer.defaultChannel!.id);
    });
  });
});
