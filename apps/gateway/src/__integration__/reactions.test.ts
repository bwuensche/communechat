// Integration tests for reaction endpoints
// Tests the one-reaction-per-user-per-message behavior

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

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
  hasReacted: boolean;
}

interface ReactionsResponse {
  reactions: ReactionSummary[];
}

describe("Reaction System - One Reaction Per User", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; password: string };
  let testUser2: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let testMessage: MessageRecord;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    // Clean database between tests
    await truncateAllTables();

    // Reset client cookies
    client.clearAllCookies();

    // Create first test user (owner)
    testUser = await createTestUser({
      email: "reactiontest@test.commune.local",
      username: "reactiontester",
      emailVerified: true,
    });

    // Create second test user (member)
    testUser2 = await createTestUser({
      email: "reactiontest2@test.commune.local",
      username: "reactiontester2",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: testUser.user.id,
      name: "Reaction Test Server",
    });

    // Add second user as member
    await createTestMember({
      userId: testUser2.user.id,
      serverId: testServer.server.id,
    });

    if (!testServer.defaultChannel) {
      throw new Error("Default channel not created");
    }

    // Create a test message
    testMessage = await createTestMessage({
      channelId: testServer.defaultChannel.id,
      authorId: testUser.user.id,
      content: "Message for reaction testing",
    });
  });

  it("should add a reaction to a message", async () => {
    // Login
    const loginResponse = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse.status).toBe(200);

    // Add reaction
    const addResponse = await client.put(
      `/api/v1/messages/${testMessage.id}/reactions/👍`,
    );
    expect(addResponse.status).toBe(201);

    // Verify reaction was added
    const getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    expect(getResponse.status).toBe(200);

    const data = (await getResponse.json()) as ReactionsResponse;
    expect(data.ok).toBe(true);
    expect(data.reactions).toHaveLength(1);
    expect(data.reactions[0]!.emoji).toBe("👍");
    expect(data.reactions[0]!.count).toBe(1);
    expect(data.reactions[0]!.hasReacted).toBe(true);
  });

  it("should be idempotent - adding same reaction twice has no effect", async () => {
    // Login
    await client.login(testUser.user.email, testUser.password);

    // Add reaction twice
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);
    const secondAdd = await client.put(
      `/api/v1/messages/${testMessage.id}/reactions/👍`,
    );
    expect(secondAdd.status).toBe(201);

    // Verify only one reaction exists
    const getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    const data = (await getResponse.json()) as ReactionsResponse;
    expect(data.reactions).toHaveLength(1);
    expect(data.reactions[0]!.count).toBe(1);
  });

  it("should replace existing reaction when user reacts with different emoji", async () => {
    // Login
    await client.login(testUser.user.email, testUser.password);

    // Add first reaction
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    // Verify thumbs up is there
    let getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    let data = (await getResponse.json()) as ReactionsResponse;
    expect(data.reactions).toHaveLength(1);
    expect(data.reactions[0]!.emoji).toBe("👍");

    // Add different reaction - should replace
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/❤️`);

    // Verify old reaction is gone, new one is there
    getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    data = (await getResponse.json()) as ReactionsResponse;
    expect(data.reactions).toHaveLength(1);
    expect(data.reactions[0]!.emoji).toBe("❤️");
    expect(data.reactions[0]!.count).toBe(1);
    expect(data.reactions[0]!.hasReacted).toBe(true);
  });

  it("should allow multiple users to react with different emojis", async () => {
    // User 1 adds thumbs up
    await client.login(testUser.user.email, testUser.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    // User 2 adds heart
    client.clearAllCookies();
    await client.login(testUser2.user.email, testUser2.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/❤️`);

    // Get reactions
    const getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    const data = (await getResponse.json()) as ReactionsResponse;

    // Should have 2 different reactions
    expect(data.reactions).toHaveLength(2);

    const thumbsUp = data.reactions.find((r) => r.emoji === "👍");
    const heart = data.reactions.find((r) => r.emoji === "❤️");

    expect(thumbsUp).toBeDefined();
    expect(thumbsUp?.count).toBe(1);

    expect(heart).toBeDefined();
    expect(heart?.count).toBe(1);
    expect(heart?.hasReacted).toBe(true); // User 2 is logged in
  });

  it("should allow multiple users to react with same emoji", async () => {
    // User 1 adds thumbs up
    await client.login(testUser.user.email, testUser.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    // User 2 also adds thumbs up
    client.clearAllCookies();
    await client.login(testUser2.user.email, testUser2.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    // Get reactions
    const getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    const data = (await getResponse.json()) as ReactionsResponse;

    // Should have 1 reaction type with count 2
    expect(data.reactions).toHaveLength(1);
    expect(data.reactions[0]!.emoji).toBe("👍");
    expect(data.reactions[0]!.count).toBe(2);
    expect(data.reactions[0]!.userIds).toHaveLength(2);
  });

  it("should remove reaction when user clicks same emoji they have", async () => {
    // Login and add reaction
    await client.login(testUser.user.email, testUser.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    // Remove reaction
    const deleteResponse = await client.delete(
      `/api/v1/messages/${testMessage.id}/reactions/👍`,
    );
    expect(deleteResponse.status).toBe(200);

    // Verify reaction is gone
    const getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    const data = (await getResponse.json()) as ReactionsResponse;
    expect(data.reactions).toHaveLength(0);
  });

  it("should handle reaction replacement maintaining other users reactions", async () => {
    // User 1 and User 2 both add thumbs up
    await client.login(testUser.user.email, testUser.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    client.clearAllCookies();
    await client.login(testUser2.user.email, testUser2.password);
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/👍`);

    // Verify both have thumbs up
    let getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    let data = (await getResponse.json()) as ReactionsResponse;
    expect(data.reactions[0]!.count).toBe(2);

    // User 2 changes to heart
    await client.put(`/api/v1/messages/${testMessage.id}/reactions/❤️`);

    // Verify: thumbs up count is 1, heart count is 1
    getResponse = await client.get(
      `/api/v1/messages/${testMessage.id}/reactions`,
    );
    data = (await getResponse.json()) as ReactionsResponse;

    expect(data.reactions).toHaveLength(2);

    const thumbsUp = data.reactions.find((r) => r.emoji === "👍");
    const heart = data.reactions.find((r) => r.emoji === "❤️");

    expect(thumbsUp?.count).toBe(1);
    expect(heart?.count).toBe(1);
    expect(heart?.hasReacted).toBe(true); // User 2's current reaction
    expect(thumbsUp?.hasReacted).toBe(false); // User 2 no longer has this
  });

  it("should require authentication to add reaction", async () => {
    // Don't login - try to add reaction
    const addResponse = await client.put(
      `/api/v1/messages/${testMessage.id}/reactions/👍`,
    );

    // Should fail with 401 or 403
    expect([401, 403]).toContain(addResponse.status);
  });
});
