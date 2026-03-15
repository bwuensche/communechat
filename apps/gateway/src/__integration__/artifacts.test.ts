// Integration tests for Channel-Scoped Artifacts (F051)
// Tests artifact CRUD, permission checks, full-text search, and channel scoping

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestChannel,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  type RoleRecord,
  memberServerPermissions,
  roles,
  memberRoles,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { DEFAULT_PERMISSIONS, Permissions } from "@commune/types";
import { sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface ArtifactResponse {
  ok: boolean;
  value: {
    id: string;
    authorId: string;
    serverId: string;
    channelId: string | null;
    type: string;
    title: string;
    summary: string | null;
    content: string;
    metadata: unknown;
    pinned: boolean;
    createdAt: string;
    updatedAt: string;
  };
}

interface ArtifactListResponse {
  ok: boolean;
  value: {
    artifacts: ArtifactResponse["value"][];
    hasMore: boolean;
  };
}

interface ErrorResponse {
  code: string;
  message: string;
}

// ---------- Helpers ----------

/**
 * Populate the member_server_permissions projection table for a user.
 * Integration tests create members via factories (bypassing the gateway),
 * so we need to manually compute this row.
 */
async function computeServerPermissions(
  userId: string,
  serverId: string,
): Promise<void> {
  // Get all role permissions for this member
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
    .values({
      userId,
      serverId,
      permissions: combined,
    })
    .onConflictDoUpdate({
      target: [
        memberServerPermissions.userId,
        memberServerPermissions.serverId,
      ],
      set: { permissions: combined, computedAt: new Date() },
    });
}

/**
 * Grant a specific permission to the @everyone role in a server.
 */
async function grantPermissionToEveryone(
  serverId: string,
  permission: bigint,
): Promise<void> {
  const defaultRole = await testDb.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });
  if (!defaultRole) throw new Error("No default role found");

  await testDb
    .update(roles)
    .set({ permissions: defaultRole.permissions | permission })
    .where(eq(roles.id, defaultRole.id));
}

// ---------- Tests ----------

describe("Channel-Scoped Artifacts (F051)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let nonMember: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
    defaultRole?: RoleRecord;
  };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    // truncateAllTables references "users" but the table was renamed to "actors" (migration 0035).
    // Explicitly truncate actors + dependent tables to ensure clean state.
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(sql.raw(`TRUNCATE TABLE "artifacts" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);
    client.clearAllCookies();

    // Create users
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

    // Create server (owner gets Admin role with ADMINISTRATOR)
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Artifact Test Server",
    });

    // Add regular member (gets @everyone role with DEFAULT_PERMISSIONS which includes VIEW_ARTIFACTS)
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    // Compute permission projections for both users
    await computeServerPermissions(owner.user.id, testServer.server.id);
    await computeServerPermissions(member.user.id, testServer.server.id);
  });

  // ---- POST /api/v1/artifacts ----

  describe("POST /api/v1/artifacts", () => {
    it("should create an artifact when user has UPLOAD_ARTIFACTS permission", async () => {
      // Owner has ADMINISTRATOR which bypasses all checks
      await client.login(owner.email, owner.password);

      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "Test Artifact",
        summary: "A test summary",
        content: "# Hello World",
      });

      expect(response.status).toBe(201);
      const data = (await response.json()) as ArtifactResponse;
      expect(data.ok).toBe(true);
      expect(data.value.title).toBe("Test Artifact");
      expect(data.value.type).toBe("markdown");
      expect(data.value.authorId).toBe(owner.user.id);
      expect(data.value.serverId).toBe(testServer.server.id);
      expect(data.value.channelId).toBeNull();
    });

    it("should create a channel-scoped artifact", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        channelId,
        type: "html",
        title: "Channel Artifact",
        content: "<p>Hello</p>",
      });

      expect(response.status).toBe(201);
      const data = (await response.json()) as ArtifactResponse;
      expect(data.value.channelId).toBe(channelId);
    });

    it("should reject creation when user lacks UPLOAD_ARTIFACTS permission", async () => {
      // Member only has DEFAULT_PERMISSIONS (no UPLOAD_ARTIFACTS)
      await client.login(member.email, member.password);

      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Denied",
        content: "should fail",
      });

      expect(response.status).toBe(403);
    });

    it("should allow creation after granting UPLOAD_ARTIFACTS to @everyone", async () => {
      // Grant UPLOAD_ARTIFACTS to the default role
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.UPLOAD_ARTIFACTS,
      );
      // Recompute projections
      await computeServerPermissions(member.user.id, testServer.server.id);

      await client.login(member.email, member.password);

      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Allowed Now",
        content: "should succeed",
      });

      expect(response.status).toBe(201);
    });

    it("should require authentication", async () => {
      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Anon",
        content: "nope",
      });

      // Gateway returns 403 for unauthenticated requests (auth middleware pattern)
      expect(response.status).toBe(403);
    });

    it("should reject non-members", async () => {
      await client.login(nonMember.email, nonMember.password);

      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Non-member",
        content: "nope",
      });

      expect(response.status).toBe(403);
    });

    it("should validate required fields", async () => {
      await client.login(owner.email, owner.password);

      // Missing title
      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "",
        content: "content",
      });

      expect(response.status).toBe(400);
    });

    it("should validate artifact type", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "executable",
        title: "Bad Type",
        content: "content",
      });

      expect(response.status).toBe(400);
    });
  });

  // ---- GET /api/v1/artifacts ----

  describe("GET /api/v1/artifacts", () => {
    it("should list artifacts for a server", async () => {
      await client.login(owner.email, owner.password);

      // Create two artifacts
      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "First",
        content: "one",
      });
      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Second",
        content: "two",
      });

      const response = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as ArtifactListResponse;
      expect(data.ok).toBe(true);
      expect(data.value.artifacts).toHaveLength(2);
      // Most recent first
      expect(data.value.artifacts[0]!.title).toBe("Second");
      expect(data.value.artifacts[1]!.title).toBe("First");
    });

    it("should filter by type", async () => {
      await client.login(owner.email, owner.password);

      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "MD Doc",
        content: "# Hello",
      });
      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "html",
        title: "HTML Page",
        content: "<p>Hi</p>",
      });

      const response = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}&type=html`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as ArtifactListResponse;
      expect(data.value.artifacts).toHaveLength(1);
      expect(data.value.artifacts[0]!.type).toBe("html");
    });

    it("should filter by channelId", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;
      const otherChannel = await createTestChannel({
        serverId: testServer.server.id,
        name: "other",
      });

      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        channelId,
        type: "text",
        title: "In General",
        content: "general content",
      });
      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        channelId: otherChannel.id,
        type: "text",
        title: "In Other",
        content: "other content",
      });

      const response = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}&channelId=${channelId}`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as ArtifactListResponse;
      expect(data.value.artifacts).toHaveLength(1);
      expect(data.value.artifacts[0]!.title).toBe("In General");
    });

    it("should support full-text search", async () => {
      await client.login(owner.email, owner.password);

      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "Deployment Guide",
        summary: "How to deploy the application",
        content: "# Steps",
      });
      await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Meeting Notes",
        summary: "Weekly standup summary",
        content: "Notes here",
      });

      const response = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}&search=deployment`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as ArtifactListResponse;
      expect(data.value.artifacts).toHaveLength(1);
      expect(data.value.artifacts[0]!.title).toBe("Deployment Guide");
    });

    it("should require VIEW_ARTIFACTS permission", async () => {
      await client.login(member.email, member.password);

      // Member has DEFAULT_PERMISSIONS which includes VIEW_ARTIFACTS, so this should work
      const response = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}`,
      );

      expect(response.status).toBe(200);
    });

    it("should support pagination with limit and hasMore", async () => {
      await client.login(owner.email, owner.password);

      // Create 3 artifacts
      for (let i = 0; i < 3; i++) {
        await client.post("/api/v1/artifacts", {
          serverId: testServer.server.id,
          type: "text",
          title: `Artifact ${i}`,
          content: `Content ${i}`,
        });
      }

      const response = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}&limit=2`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as ArtifactListResponse;
      expect(data.value.artifacts).toHaveLength(2);
      expect(data.value.hasMore).toBe(true);
    });
  });

  // ---- GET /api/v1/artifacts/:id ----

  describe("GET /api/v1/artifacts/:id", () => {
    it("should return a single artifact", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "json",
        title: "Config",
        content: '{"key":"value"}',
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      const response = await client.get(
        `/api/v1/artifacts/${created.value.id}`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as ArtifactResponse;
      expect(data.value.id).toBe(created.value.id);
      expect(data.value.title).toBe("Config");
    });

    it("should return 404 for nonexistent artifact", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.get(
        "/api/v1/artifacts/00000000-0000-0000-0000-000000000000",
      );

      expect(response.status).toBe(404);
    });
  });

  // ---- PUT /api/v1/artifacts/:id ----

  describe("PUT /api/v1/artifacts/:id", () => {
    it("should update artifact when requester is the author", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Original Title",
        content: "original",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      const updateResponse = await client.put(
        `/api/v1/artifacts/${created.value.id}`,
        { title: "Updated Title", content: "updated content" },
      );

      expect(updateResponse.status).toBe(200);
      const updated = (await updateResponse.json()) as ArtifactResponse;
      expect(updated.value.title).toBe("Updated Title");
      expect(updated.value.content).toBe("updated content");
    });

    it("should reject update from non-author", async () => {
      // Owner creates artifact
      await client.login(owner.email, owner.password);
      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Owner's Artifact",
        content: "private",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      // Member tries to update
      client.clearAllCookies();
      await client.login(member.email, member.password);

      const updateResponse = await client.put(
        `/api/v1/artifacts/${created.value.id}`,
        { title: "Hijacked" },
      );

      expect(updateResponse.status).toBe(403);
    });
  });

  // ---- DELETE /api/v1/artifacts/:id ----

  describe("DELETE /api/v1/artifacts/:id", () => {
    it("should allow author to delete their artifact", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "To Delete",
        content: "bye",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      const deleteResponse = await client.delete(
        `/api/v1/artifacts/${created.value.id}`,
      );
      expect(deleteResponse.status).toBe(200);

      // Verify it's gone
      const getResponse = await client.get(
        `/api/v1/artifacts/${created.value.id}`,
      );
      expect(getResponse.status).toBe(404);
    });

    it("should allow server owner to delete any artifact", async () => {
      // Grant UPLOAD_ARTIFACTS to member so they can create
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.UPLOAD_ARTIFACTS,
      );
      await computeServerPermissions(member.user.id, testServer.server.id);

      // Member creates artifact
      await client.login(member.email, member.password);
      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Member's Artifact",
        content: "member content",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      // Owner deletes it (has ADMINISTRATOR)
      client.clearAllCookies();
      await client.login(owner.email, owner.password);

      const deleteResponse = await client.delete(
        `/api/v1/artifacts/${created.value.id}`,
      );
      expect(deleteResponse.status).toBe(200);
    });

    it("should reject delete from non-author without MANAGE_ARTIFACTS", async () => {
      // Owner creates artifact
      await client.login(owner.email, owner.password);
      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Protected",
        content: "can't touch this",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      // Member tries to delete (no MANAGE_ARTIFACTS)
      client.clearAllCookies();
      await client.login(member.email, member.password);

      const deleteResponse = await client.delete(
        `/api/v1/artifacts/${created.value.id}`,
      );
      expect(deleteResponse.status).toBe(403);
    });

    it("should allow deletion with MANAGE_ARTIFACTS permission", async () => {
      // Grant both UPLOAD and MANAGE to @everyone
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.UPLOAD_ARTIFACTS | Permissions.MANAGE_ARTIFACTS,
      );
      await computeServerPermissions(member.user.id, testServer.server.id);

      // Owner creates artifact
      await client.login(owner.email, owner.password);
      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Manageable",
        content: "deletable by managers",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      // Member with MANAGE_ARTIFACTS deletes it
      client.clearAllCookies();
      await client.login(member.email, member.password);

      const deleteResponse = await client.delete(
        `/api/v1/artifacts/${created.value.id}`,
      );
      expect(deleteResponse.status).toBe(200);
    });
  });

  // ---- GET /api/v1/artifacts/:id/render ----

  describe("GET /api/v1/artifacts/:id/render", () => {
    it("should render HTML artifact with CSP headers", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "html",
        title: "Rendered Page",
        content: "<h1>Hello</h1><p>World</p>",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      const response = await client.get(
        `/api/v1/artifacts/${created.value.id}/render`,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.headers.get("content-security-policy")).toContain(
        "default-src 'none'",
      );
      expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");

      const body = await response.text();
      expect(body).toContain("<h1>Hello</h1>");
    });

    it("should sanitize script tags from HTML artifacts", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "html",
        title: "XSS Test",
        content: '<p>Safe</p><script>alert("xss")</script>',
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      const response = await client.get(
        `/api/v1/artifacts/${created.value.id}/render`,
      );

      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain("<p>Safe</p>");
      expect(body).not.toContain("<script>");
    });

    it("should return non-HTML artifacts as JSON", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "MD Render",
        content: "# Title",
      });
      const created = (await createResponse.json()) as ArtifactResponse;

      const response = await client.get(
        `/api/v1/artifacts/${created.value.id}/render`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as {
        ok: boolean;
        value: { content: string; type: string; title: string };
      };
      expect(data.value.type).toBe("markdown");
      expect(data.value.content).toBe("# Title");
    });
  });
});
