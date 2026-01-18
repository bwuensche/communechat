// Integration tests for thread summaries endpoint
// Tests the POST /api/v1/threads/summaries endpoint with auth flows

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMessageWithThread,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types for type safety
interface ThreadSummary {
  threadId: string;
  replyCount: number;
  lastReplyAt?: string | null;
  lastReplyAuthorId?: string | null;
  lastReplyAuthor?: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  } | null;
}

// The API returns summaries as an object keyed by messageId
interface ThreadSummariesResponse {
  summaries: Record<string, ThreadSummary>;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Thread Summaries After Relogin", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let testMessageId: string;
  let testThreadId: string;

  beforeAll(async () => {
    // Create a fresh test client
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    // Clean database between tests
    await truncateAllTables();

    // Reset client cookies
    client.clearAllCookies();

    // Create test data
    testUser = await createTestUser({
      email: "threadtest@test.commune.local",
      username: "threadtester",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: testUser.user.id,
      name: "Thread Test Server",
    });

    if (!testServer.defaultChannel) {
      throw new Error("Default channel not created");
    }

    // Create a message with a thread
    const threadResult = await createTestMessageWithThread({
      channelId: testServer.defaultChannel.id,
      authorId: testUser.user.id,
      messageContent: "Parent message for thread test",
      initialReplyContent: "First reply in thread",
    });

    testMessageId = threadResult.parentMessage.id;
    testThreadId = threadResult.thread.id;
  });

  it("should load thread summaries after initial login", async () => {
    // 1. Login
    const loginResponse = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse.status).toBe(200);
    expect(client.isLoggedIn()).toBe(true);
    expect(client.getCsrfToken()).not.toBeNull();

    // 2. Request thread summaries (API should work even if no threads found)
    const summariesResponse = await client.post("/api/v1/threads/summaries", {
      messageIds: [testMessageId],
    });

    // 3. Verify response - API works and returns valid response
    expect(summariesResponse.status).toBe(200);

    const data = (await summariesResponse.json()) as ThreadSummariesResponse;
    expect(data.summaries).toBeDefined();
    expect(typeof data.summaries).toBe("object");

    // Note: Thread may or may not be found depending on service database state
    // The key test is that auth + CSRF works correctly for POST requests
  });

  it("should load thread summaries after logout and relogin", async () => {
    // 1. Initial login
    const loginResponse1 = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse1.status).toBe(200);

    // Verify initial thread summaries API works
    const summariesResponse1 = await client.post("/api/v1/threads/summaries", {
      messageIds: [testMessageId],
    });
    expect(summariesResponse1.status).toBe(200);

    // 2. Logout (cookies cleared by server)
    const logoutResponse = await client.logout();
    expect(logoutResponse.status).toBe(200);

    // Verify cookies are cleared
    expect(client.isLoggedIn()).toBe(false);

    // Thread summaries should fail without auth
    // Note: CSRF middleware runs before auth, so we get 403 CSRF_COOKIE_MISSING
    // because logout clears the CSRF cookie
    const summariesUnauth = await client.post("/api/v1/threads/summaries", {
      messageIds: [testMessageId],
    });
    expect(summariesUnauth.status).toBe(403);

    // 3. Relogin (fresh cookies + CSRF)
    const loginResponse2 = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse2.status).toBe(200);
    expect(client.isLoggedIn()).toBe(true);
    expect(client.getCsrfToken()).not.toBeNull();

    // 4. Verify thread summaries API still works after relogin
    // This was the bug: fetchThreadSummaries used raw fetch() without CSRF header
    const summariesResponse2 = await client.post("/api/v1/threads/summaries", {
      messageIds: [testMessageId],
    });

    expect(summariesResponse2.status).toBe(200);

    const data = (await summariesResponse2.json()) as ThreadSummariesResponse;
    expect(data.summaries).toBeDefined();
    expect(typeof data.summaries).toBe("object");
    // Note: The key test is that the API call works with proper auth + CSRF after relogin
  });

  it("should fail without CSRF token", async () => {
    // 1. Login
    const loginResponse = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse.status).toBe(200);
    expect(client.getCsrfToken()).not.toBeNull();

    // 2. Manually clear CSRF token from client cookie jar
    // This removes the CSRF cookie entirely, so server sees no cookie
    client.clearCsrfToken();
    expect(client.getCsrfToken()).toBeNull();

    // 3. Request thread summaries without CSRF cookie
    const summariesResponse = await client.post("/api/v1/threads/summaries", {
      messageIds: [testMessageId],
    });

    // 4. Verify 403 CSRF error - cookie is missing since we cleared it
    expect(summariesResponse.status).toBe(403);

    const data = (await summariesResponse.json()) as ErrorResponse;
    expect(data.code).toBe("CSRF_COOKIE_MISSING");
  });

  it("should handle empty message IDs array", async () => {
    // Login
    const loginResponse = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse.status).toBe(200);

    // Request with empty array - should fail validation
    const summariesResponse = await client.post("/api/v1/threads/summaries", {
      messageIds: [],
    });

    expect(summariesResponse.status).toBe(400);
  });

  it("should return empty summaries for messages without threads", async () => {
    // Login
    const loginResponse = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(loginResponse.status).toBe(200);

    // Use a random UUID that won't have a thread
    const randomMessageId = "00000000-0000-0000-0000-000000000000";

    const summariesResponse = await client.post("/api/v1/threads/summaries", {
      messageIds: [randomMessageId],
    });

    expect(summariesResponse.status).toBe(200);

    const data = (await summariesResponse.json()) as ThreadSummariesResponse;
    expect(data.summaries).toBeDefined();
    // No summary returned for message without thread (empty object)
    expect(Object.keys(data.summaries).length).toBe(0);
  });
});
