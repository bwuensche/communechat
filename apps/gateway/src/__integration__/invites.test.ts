// Integration tests for the Invite System
// Tests invite creation, preview, joining, expiration, and max-uses enforcement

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
import { invites } from "@commune/db";
import { eq, sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

// Response types
interface InviteResponse {
  code: string;
  url: string;
  expiresAt: string | null;
  maxUses: number | null;
}

interface InviteDetailsResponse {
  server: {
    id: string;
    name: string;
    iconUrl: string | null;
    description: string | null;
    memberCount: number;
  };
  invite: {
    code: string;
    expiresAt: string | null;
  };
}

interface JoinResponse {
  server: {
    id: string;
    name: string;
    ownerId: string;
  };
  member: {
    userId: string;
    serverId: string;
    nickname: string | null;
    roleIds: string[];
  };
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Invite System", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let joiner: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);
    client.clearAllCookies();

    owner = await createTestUser({
      email: "invowner@test.commune.local",
      username: "invowner",
      emailVerified: true,
    });

    joiner = await createTestUser({
      email: "invjoiner@test.commune.local",
      username: "invjoiner",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Invite Test Server",
    });
  });

  // ── Helper: create an invite as the owner ──────────────────────────
  async function createInvite(
    opts: { maxUses?: number; expiresIn?: number } = {},
  ): Promise<InviteResponse> {
    await client.login(owner.email, owner.password);
    const response = await client.post(
      `/api/v1/servers/${testServer.server.id}/invites`,
      opts,
    );
    expect(response.status).toBe(201);
    return (await response.json()) as InviteResponse;
  }

  // ─────────────────────────────────────────────────────────────────────
  // POST /api/v1/servers/:serverId/invites  —  Create invite
  // ─────────────────────────────────────────────────────────────────────
  describe("POST /api/v1/servers/:serverId/invites", () => {
    it("should create a basic invite with code and url", async () => {
      const invite = await createInvite();

      expect(invite.code).toBeDefined();
      expect(typeof invite.code).toBe("string");
      expect(invite.code.length).toBeGreaterThan(0);
      expect(invite.url).toContain(invite.code);
      expect(invite.expiresAt).toBeNull();
      expect(invite.maxUses).toBeNull();
    });

    it("should create an invite with maxUses", async () => {
      const invite = await createInvite({ maxUses: 5 });

      expect(invite.maxUses).toBe(5);
      expect(invite.expiresAt).toBeNull();
    });

    it("should create an invite with expiresIn", async () => {
      const invite = await createInvite({ expiresIn: 3600 });

      expect(invite.expiresAt).not.toBeNull();
      // Expiry should be roughly 1 hour from now
      const expiresAt = new Date(invite.expiresAt!);
      const expectedMin = new Date(Date.now() + 3500 * 1000);
      const expectedMax = new Date(Date.now() + 3700 * 1000);
      expect(expiresAt.getTime()).toBeGreaterThan(expectedMin.getTime());
      expect(expiresAt.getTime()).toBeLessThan(expectedMax.getTime());
    });

    it("should create an invite with both maxUses and expiresIn", async () => {
      const invite = await createInvite({ maxUses: 10, expiresIn: 86400 });

      expect(invite.maxUses).toBe(10);
      expect(invite.expiresAt).not.toBeNull();
    });

    it("should require authentication", async () => {
      client.clearAllCookies();

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/invites`,
        {},
      );

      expect(response.status).toBe(403);
    });

    it("should reject non-member creating invite", async () => {
      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/invites`,
        {},
      );

      expect(response.status).toBe(403);
    });

    it("should allow a regular member to create invite", async () => {
      // Add joiner as a member
      await createTestMember({
        userId: joiner.user.id,
        serverId: testServer.server.id,
      });

      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/invites`,
        {},
      );

      expect(response.status).toBe(201);
    });

    it("should reject invalid maxUses (negative)", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/invites`,
        { maxUses: -1 },
      );

      expect(response.status).toBe(400);
    });

    it("should reject expiresIn exceeding 7 days", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/invites`,
        { expiresIn: 604801 }, // 7 days + 1 second
      );

      expect(response.status).toBe(400);
    });

    it("should generate unique codes for multiple invites", async () => {
      const invite1 = await createInvite();
      const invite2 = await createInvite();

      expect(invite1.code).not.toBe(invite2.code);
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // GET /api/v1/invites/:code  —  Preview invite (no auth required)
  // ─────────────────────────────────────────────────────────────────────
  describe("GET /api/v1/invites/:code", () => {
    it("should return invite details without authentication", async () => {
      const invite = await createInvite();

      // Use raw fetch (no cookies) to verify no auth is needed
      const response = await fetch(
        `${SERVER_URL}/api/v1/invites/${invite.code}`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as InviteDetailsResponse;
      expect(data.server.id).toBe(testServer.server.id);
      expect(data.server.name).toBe("Invite Test Server");
      expect(data.server.memberCount).toBeGreaterThanOrEqual(1); // at least the owner
      expect(data.invite.code).toBe(invite.code);
    });

    it("should include server description and iconUrl (even when null)", async () => {
      const invite = await createInvite();

      const response = await fetch(
        `${SERVER_URL}/api/v1/invites/${invite.code}`,
      );
      const data = (await response.json()) as InviteDetailsResponse;

      // Our test server has no icon or description set
      expect(data.server).toHaveProperty("iconUrl");
      expect(data.server).toHaveProperty("description");
    });

    it("should return 404 for non-existent invite code", async () => {
      const response = await fetch(`${SERVER_URL}/api/v1/invites/DOESNOTEXIST`);

      expect(response.status).toBe(404);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_NOT_FOUND");
    });

    it("should return 400 for expired invite", async () => {
      // Create an invite, then manually set its expiration to the past
      const invite = await createInvite({ expiresIn: 3600 });

      await testDb
        .update(invites)
        .set({ expiresAt: new Date(Date.now() - 60_000) }) // 1 minute ago
        .where(eq(invites.code, invite.code));

      const response = await fetch(
        `${SERVER_URL}/api/v1/invites/${invite.code}`,
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_EXPIRED");
    });

    it("should return 400 for exhausted invite", async () => {
      // Create an invite with maxUses=1, then set uses=1 in the DB
      const invite = await createInvite({ maxUses: 1 });

      await testDb
        .update(invites)
        .set({ uses: 1 })
        .where(eq(invites.code, invite.code));

      const response = await fetch(
        `${SERVER_URL}/api/v1/invites/${invite.code}`,
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_EXHAUSTED");
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // POST /api/v1/invites/:code/join  —  Join server via invite
  // ─────────────────────────────────────────────────────────────────────
  describe("POST /api/v1/invites/:code/join", () => {
    it("should join server successfully", async () => {
      const invite = await createInvite();

      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      const response = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as JoinResponse;
      expect(data.server.id).toBe(testServer.server.id);
      expect(data.member.userId).toBe(joiner.user.id);
      expect(data.member.serverId).toBe(testServer.server.id);
    });

    it("should increment invite uses after join", async () => {
      const invite = await createInvite();

      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      await client.post(`/api/v1/invites/${invite.code}/join`, {});

      // Verify uses incremented in DB
      const dbInvite = await testDb.query.invites.findFirst({
        where: eq(invites.code, invite.code),
      });
      expect(dbInvite!.uses).toBe(1);
    });

    it("should allow the new member to access the server after joining", async () => {
      const invite = await createInvite();

      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      await client.post(`/api/v1/invites/${invite.code}/join`, {});

      // Verify the joiner can now fetch server details
      const serverResponse = await client.get(
        `/api/v1/servers/${testServer.server.id}`,
      );
      expect(serverResponse.status).toBe(200);
    });

    it("should require authentication", async () => {
      const invite = await createInvite();

      client.clearAllCookies();

      const response = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );

      expect(response.status).toBe(403);
    });

    it("should return 409 when already a member", async () => {
      const invite = await createInvite();

      // Owner is already a member
      client.clearAllCookies();
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );

      expect(response.status).toBe(409);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("ALREADY_MEMBER");
    });

    it("should return 404 for non-existent invite code", async () => {
      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      const response = await client.post(
        `/api/v1/invites/DOESNOTEXIST/join`,
        {},
      );

      expect(response.status).toBe(404);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_NOT_FOUND");
    });

    it("should reject expired invite", async () => {
      const invite = await createInvite({ expiresIn: 3600 });

      // Manually expire the invite
      await testDb
        .update(invites)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(invites.code, invite.code));

      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);

      const response = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_EXPIRED");
    });

    it("should reject exhausted invite (max uses reached)", async () => {
      const invite = await createInvite({ maxUses: 1 });

      // Use up the invite by having joiner join
      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);
      const firstJoin = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );
      expect(firstJoin.status).toBe(200);

      // Create a third user and attempt to join with the same invite
      const thirdUser = await createTestUser({
        email: "invthird@test.commune.local",
        username: "invthird",
        emailVerified: true,
      });

      client.clearAllCookies();
      await client.login(thirdUser.email, thirdUser.password);

      const response = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_EXHAUSTED");
    });

    it("should allow multiple joins up to maxUses", async () => {
      const invite = await createInvite({ maxUses: 2 });

      // First join
      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);
      const firstJoin = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );
      expect(firstJoin.status).toBe(200);

      // Second join
      const secondUser = await createTestUser({
        email: "invsecond@test.commune.local",
        username: "invsecond",
        emailVerified: true,
      });
      client.clearAllCookies();
      await client.login(secondUser.email, secondUser.password);
      const secondJoin = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );
      expect(secondJoin.status).toBe(200);

      // Third join should fail
      const thirdUser = await createTestUser({
        email: "invthird2@test.commune.local",
        username: "invthird2",
        emailVerified: true,
      });
      client.clearAllCookies();
      await client.login(thirdUser.email, thirdUser.password);
      const thirdJoin = await client.post(
        `/api/v1/invites/${invite.code}/join`,
        {},
      );
      expect(thirdJoin.status).toBe(400);

      const data = (await thirdJoin.json()) as ErrorResponse;
      expect(data.code).toBe("INVITE_EXHAUSTED");
    });

    it("should update member count visible in invite preview after join", async () => {
      const invite = await createInvite();

      // Check member count before join
      const beforeResponse = await fetch(
        `${SERVER_URL}/api/v1/invites/${invite.code}`,
      );
      const beforeData = (await beforeResponse.json()) as InviteDetailsResponse;
      const countBefore = beforeData.server.memberCount;

      // Join
      client.clearAllCookies();
      await client.login(joiner.email, joiner.password);
      await client.post(`/api/v1/invites/${invite.code}/join`, {});

      // Check member count after join
      const afterResponse = await fetch(
        `${SERVER_URL}/api/v1/invites/${invite.code}`,
      );
      const afterData = (await afterResponse.json()) as InviteDetailsResponse;
      expect(afterData.server.memberCount).toBe(countBefore + 1);
    });
  });
});
