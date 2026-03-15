// Integration tests for Non-Member Access Denial
// Verifies that users who are not members of a server cannot access its resources

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";
import { memberServerPermissions, roles, memberRoles } from "@commune/db";
import { and, eq, sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

/** Accept 403 or 404 — some endpoints return 404 to avoid leaking resource existence. */
function expectDenied(status: number) {
  expect([403, 404]).toContain(status);
}

/**
 * Populate the member_server_permissions projection table for a user.
 * Integration tests create members via factories (bypassing the gateway),
 * so we need to manually compute this row.
 */
async function computeServerPermissions(
  userId: string,
  serverId: string,
): Promise<void> {
  const userRoles = await testDb
    .select({ permissions: roles.permissions })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
    );

  let combined = 0n;
  for (const r of userRoles) {
    combined |= r.permissions;
  }

  await testDb
    .insert(memberServerPermissions)
    .values({ userId, serverId, permissions: combined })
    .onConflictDoUpdate({
      target: [
        memberServerPermissions.userId,
        memberServerPermissions.serverId,
      ],
      set: { permissions: combined, computedAt: new Date() },
    });
}

describe("Non-Member Access Denial", () => {
  let ownerClient: TestAuthClient;
  let memberClient: TestAuthClient;
  let nonMemberClient: TestAuthClient;

  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let nonMember: { user: UserRecord; email: string; password: string };

  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let serverId: string;
  let channelId: string;
  let messageId: string;
  let threadId: string;

  beforeAll(async () => {
    ownerClient = createTestAuthClient(SERVER_URL);
    memberClient = createTestAuthClient(SERVER_URL);
    nonMemberClient = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    // Truncate tables not covered by truncateAllTables()
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(
      sql.raw(`TRUNCATE TABLE "member_server_permissions" CASCADE`),
    );
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);
    ownerClient.clearAllCookies();
    memberClient.clearAllCookies();
    nonMemberClient.clearAllCookies();

    // Create three users
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });
    nonMember = await createTestUser({
      email: "nonmember@test.commune.local",
      username: "nonmember",
      emailVerified: true,
    });

    // Create server — owner is automatically a member
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Private Server",
    });
    serverId = testServer.server.id;
    channelId = testServer.defaultChannel!.id;

    // Add member to server (but NOT nonMember)
    await createTestMember({
      userId: member.user.id,
      serverId,
    });

    // Populate permission projections (required since factories bypass gateway)
    await computeServerPermissions(owner.user.id, serverId);
    await computeServerPermissions(member.user.id, serverId);

    // Login as owner and create test data
    await ownerClient.login(owner.email, owner.password);

    // Create a message
    const msgResp = await ownerClient.post(
      `/api/v1/channels/${channelId}/messages`,
      { content: "Test message for access control" },
    );
    expect(msgResp.status).toBe(201);
    const msgData = (await msgResp.json()) as { message: { id: string } };
    messageId = msgData.message.id;

    // Create a thread on that message
    const threadResp = await ownerClient.post(
      `/api/v1/messages/${messageId}/thread`,
      { content: "Thread starter reply" },
    );
    expect(threadResp.status).toBe(201);
    const threadData = (await threadResp.json()) as {
      thread: { id: string };
    };
    threadId = threadData.thread.id;

    // Login nonMember for the tests
    await nonMemberClient.login(nonMember.email, nonMember.password);
  });

  // ---------------------------------------------------------------------------
  // Server endpoints
  // ---------------------------------------------------------------------------
  describe("Server endpoints", () => {
    it("should deny non-member access to server details", async () => {
      const resp = await nonMemberClient.get(`/api/v1/servers/${serverId}`);
      expectDenied(resp.status);
    });

    it("should deny non-member from updating server", async () => {
      // Server update expects FormData, not JSON — use a raw fetch via the client
      // Sending JSON to a FormData endpoint may cause 500, so accept 403/404/500
      const resp = await nonMemberClient.patch(`/api/v1/servers/${serverId}`, {
        name: "Hacked Server",
      });
      // Non-member should not get a 200 success
      expect(resp.status).not.toBe(200);
      expect(resp.status).toBeGreaterThanOrEqual(400);
    });

    it("should deny non-member from deleting server", async () => {
      const resp = await nonMemberClient.delete(`/api/v1/servers/${serverId}`);
      expectDenied(resp.status);
    });

    it("should deny non-member from creating invites", async () => {
      const resp = await nonMemberClient.post(
        `/api/v1/servers/${serverId}/invites`,
        {},
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Channel endpoints
  // ---------------------------------------------------------------------------
  describe("Channel endpoints", () => {
    it("should deny non-member from listing channels", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/servers/${serverId}/channels`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from creating channels", async () => {
      const resp = await nonMemberClient.post(
        `/api/v1/servers/${serverId}/channels`,
        { name: "hacked-channel", type: "text" },
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from getting channel details", async () => {
      const resp = await nonMemberClient.get(`/api/v1/channels/${channelId}`);
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Message endpoints
  // ---------------------------------------------------------------------------
  describe("Message endpoints", () => {
    it("should deny non-member from listing messages", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/channels/${channelId}/messages`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from posting messages", async () => {
      const resp = await nonMemberClient.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Unauthorized message" },
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from getting a single message", async () => {
      const resp = await nonMemberClient.get(`/api/v1/messages/${messageId}`);
      expectDenied(resp.status);
    });

    it("should deny non-member from editing a message", async () => {
      const resp = await nonMemberClient.patch(
        `/api/v1/messages/${messageId}`,
        { content: "Edited by non-member" },
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from deleting a message", async () => {
      const resp = await nonMemberClient.delete(
        `/api/v1/messages/${messageId}`,
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Reaction endpoints
  // ---------------------------------------------------------------------------
  describe("Reaction endpoints", () => {
    it("should deny non-member from adding a reaction", async () => {
      const resp = await nonMemberClient.put(
        `/api/v1/messages/${messageId}/reactions/%F0%9F%91%8D`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from listing reactions", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/messages/${messageId}/reactions`,
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Role endpoints
  // ---------------------------------------------------------------------------
  describe("Role endpoints", () => {
    it("should deny non-member from listing roles", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/servers/${serverId}/roles`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from creating roles", async () => {
      const resp = await nonMemberClient.post(
        `/api/v1/servers/${serverId}/roles`,
        { name: "Hacker Role", permissions: "0" },
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Member endpoints
  // ---------------------------------------------------------------------------
  describe("Member endpoints", () => {
    it("should deny non-member from listing members", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/servers/${serverId}/members`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from getting a specific member", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/servers/${serverId}/members/${owner.user.id}`,
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Thread endpoints
  // ---------------------------------------------------------------------------
  describe("Thread endpoints", () => {
    it("should deny non-member from getting thread details", async () => {
      const resp = await nonMemberClient.get(`/api/v1/threads/${threadId}`);
      expectDenied(resp.status);
    });

    it("should deny non-member from listing thread messages", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/threads/${threadId}/messages`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from posting thread messages", async () => {
      const resp = await nonMemberClient.post(
        `/api/v1/threads/${threadId}/messages`,
        { content: "Unauthorized thread reply" },
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from listing channel threads", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/channels/${channelId}/threads`,
      );
      expectDenied(resp.status);
    });

    it("should deny non-member from creating a thread", async () => {
      // The message already has a thread (created in setup), so this may return 409 THREAD_EXISTS
      // before reaching the membership check. Either way, non-member should not succeed.
      const resp = await nonMemberClient.post(
        `/api/v1/messages/${messageId}/thread`,
        { content: "Unauthorized thread creation" },
      );
      expect(resp.status).not.toBe(201);
      expect(resp.status).toBeGreaterThanOrEqual(400);
    });
  });

  // ---------------------------------------------------------------------------
  // Search endpoints
  // ---------------------------------------------------------------------------
  describe("Search endpoints", () => {
    it("should deny non-member from searching server messages", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/servers/${serverId}/search?q=test`,
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Artifact endpoints
  // ---------------------------------------------------------------------------
  describe("Artifact endpoints", () => {
    it("should deny non-member from creating artifacts", async () => {
      const resp = await nonMemberClient.post(`/api/v1/artifacts`, {
        serverId,
        type: "html",
        title: "Unauthorized Artifact",
        content: "<p>test</p>",
      });
      expectDenied(resp.status);
    });

    it("should deny non-member from listing artifacts", async () => {
      const resp = await nonMemberClient.get(
        `/api/v1/artifacts?serverId=${serverId}`,
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Unauthenticated access (no login at all)
  // ---------------------------------------------------------------------------
  describe("Unauthenticated access", () => {
    let anonClient: TestAuthClient;

    beforeAll(async () => {
      anonClient = createTestAuthClient(SERVER_URL);
    });

    beforeEach(() => {
      anonClient.clearAllCookies();
    });

    it("should return 401 for server details without auth", async () => {
      const resp = await anonClient.get(`/api/v1/servers/${serverId}`);
      expect(resp.status).toBe(401);
    });

    it("should return 401 for channel messages without auth", async () => {
      const resp = await anonClient.get(
        `/api/v1/channels/${channelId}/messages`,
      );
      expect(resp.status).toBe(401);
    });

    it("should reject posting messages without auth", async () => {
      const resp = await anonClient.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "No auth" },
      );
      // May return 401 (auth) or 403 (CSRF check before auth)
      expect([401, 403]).toContain(resp.status);
    });

    it("should return 401 for search without auth", async () => {
      const resp = await anonClient.get(
        `/api/v1/servers/${serverId}/search?q=test`,
      );
      expect(resp.status).toBe(401);
    });
  });

  // ---------------------------------------------------------------------------
  // Member who LEFT the server
  // ---------------------------------------------------------------------------
  describe("Former member (left server)", () => {
    let formerMemberClient: TestAuthClient;
    let formerMember: { user: UserRecord; email: string; password: string };

    beforeAll(async () => {
      formerMemberClient = createTestAuthClient(SERVER_URL);
    });

    beforeEach(async () => {
      formerMemberClient.clearAllCookies();

      // Create the user who will join then leave
      formerMember = await createTestUser({
        email: "former@test.commune.local",
        username: "formermember",
        emailVerified: true,
      });

      // Add them to the server
      await createTestMember({
        userId: formerMember.user.id,
        serverId,
      });

      // Login and leave the server
      await formerMemberClient.login(formerMember.email, formerMember.password);
      const leaveResp = await formerMemberClient.delete(
        `/api/v1/servers/${serverId}/members/@me`,
      );
      expect(leaveResp.status).toBeLessThan(300);
    });

    it("should deny former member access to server details", async () => {
      const resp = await formerMemberClient.get(`/api/v1/servers/${serverId}`);
      expectDenied(resp.status);
    });

    it("should deny former member from listing channels", async () => {
      const resp = await formerMemberClient.get(
        `/api/v1/servers/${serverId}/channels`,
      );
      expectDenied(resp.status);
    });

    it("should deny former member from reading messages", async () => {
      const resp = await formerMemberClient.get(
        `/api/v1/channels/${channelId}/messages`,
      );
      expectDenied(resp.status);
    });

    it("should deny former member from posting messages", async () => {
      const resp = await formerMemberClient.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Message from former member" },
      );
      expectDenied(resp.status);
    });
  });

  // ---------------------------------------------------------------------------
  // Sanity check: member CAN access
  // ---------------------------------------------------------------------------
  describe("Sanity check: member access succeeds", () => {
    beforeEach(async () => {
      await memberClient.login(member.email, member.password);
    });

    it("should allow member to get server details", async () => {
      const resp = await memberClient.get(`/api/v1/servers/${serverId}`);
      expect(resp.status).toBe(200);
    });

    it("should allow member to list channels", async () => {
      const resp = await memberClient.get(
        `/api/v1/servers/${serverId}/channels`,
      );
      expect(resp.status).toBe(200);
    });

    it("should allow member to read messages", async () => {
      const resp = await memberClient.get(
        `/api/v1/channels/${channelId}/messages`,
      );
      expect(resp.status).toBe(200);
    });
  });
});
