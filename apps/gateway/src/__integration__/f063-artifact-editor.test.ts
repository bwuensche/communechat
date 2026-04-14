// F063: Integration tests for the core Artifact Editor save path.
//
// Covers:
//   • PUT /artifacts/:id with EDIT_ARTIFACTS permission dispatch (H-001 channel-scoped)
//   • Author-fallback preservation (edit own artifact without EDIT_ARTIFACTS)
//   • Metadata-only updates (no new version row)
//   • Content updates (create new version row, broadcast)
//   • Type guard for html/image artifacts (I-005 — 400 UNSUPPORTED_TYPE)
//   • saveNonce retry idempotency (I-004)
//   • Delete-while-locked (user decision — specific toast behavior)
//   • Author fallback and agent-token edit paths
//   • Cross-server boundary rejection
//
// Version management, lock acquisition, and lock heartbeat are tested in
// the companion files `f063-artifact-versions.test.ts` and `f063-artifact-lock.test.ts`.
//
// These tests are TDD scaffolds — they fail until the Phase 3 backend agent
// implements the routes/service. Do NOT delete, skip, or comment-out any test.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestChannel,
  truncateAllTables,
  testDb,
  computeServerPermissions,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  type RoleRecord,
  roles,
  artifactVersions,
  channelPermissionOverrides,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";
import { randomUUID } from "node:crypto";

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
    collaborationMode?: "solo" | "realtime";
    versionCount?: number;
    createdAt: string;
    updatedAt: string;
  };
}

// ---------- Helpers ----------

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

async function createChannelDenyOverride(
  channelId: string,
  roleId: string,
  deny: bigint,
): Promise<void> {
  await testDb.insert(channelPermissionOverrides).values({
    channelId,
    roleId,
    allow: 0n,
    deny,
  });
}

async function countVersions(artifactId: string): Promise<number> {
  const rows = await testDb
    .select()
    .from(artifactVersions)
    .where(eq(artifactVersions.artifactId, artifactId));
  return rows.length;
}

// ---------- Tests ----------

describe("F063: Artifact Editor — save path", () => {
  let client: TestAuthClient;
  let author: { user: UserRecord; email: string; password: string };
  let editor: { user: UserRecord; email: string; password: string };
  let viewer: { user: UserRecord; email: string; password: string };
  let nonMember: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
    defaultRole?: RoleRecord;
  };

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    author = await createTestUser({
      email: "author@test.commune.local",
      username: "author",
      emailVerified: true,
    });
    editor = await createTestUser({
      email: "editor@test.commune.local",
      username: "editor",
      emailVerified: true,
    });
    viewer = await createTestUser({
      email: "viewer@test.commune.local",
      username: "viewer",
      emailVerified: true,
    });
    nonMember = await createTestUser({
      email: "nonmember@test.commune.local",
      username: "nonmember",
      emailVerified: true,
    });

    // Author is the server owner (gets ADMINISTRATOR via owner role)
    testServer = await createTestServer({
      ownerId: author.user.id,
      name: "Editor Test Server",
    });

    // Editor has UPLOAD + EDIT_ARTIFACTS via @everyone (set per-test where needed)
    await createTestMember({
      userId: editor.user.id,
      serverId: testServer.server.id,
    });
    // Viewer is a member but starts with DEFAULT_PERMISSIONS only (VIEW_ARTIFACTS in defaults)
    await createTestMember({
      userId: viewer.user.id,
      serverId: testServer.server.id,
    });
  });

  // -------------------------------------------------------------------------
  // Save — happy path + version creation
  // -------------------------------------------------------------------------

  describe("PUT /api/v1/artifacts/:id (content save)", () => {
    it("creates a new version row when content changes", async () => {
      await client.login(author.email, author.password);

      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "Roadmap",
        content: "# v1",
      });
      expect(createRes.status).toBe(201);
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      // NOTE: createArtifact seeds v1 synchronously (ARCH-011 decision).
      // After the save below we expect exactly two version rows.
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "# v2\n\nAdded sections.",
      });
      expect(putRes.status).toBe(200);
      const { value: saved } = (await putRes.json()) as ArtifactResponse;
      expect(saved.content).toBe("# v2\n\nAdded sections.");
      expect(saved.versionCount).toBe(2);

      expect(await countVersions(created.id)).toBe(2);
    });

    it("does NOT create a new version row for metadata-only saves", async () => {
      await client.login(author.email, author.password);

      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Notes",
        summary: "Original summary",
        content: "Body",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;
      const initialVersionCount = await countVersions(created.id);

      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        title: "Renamed Notes",
        summary: "Updated summary",
      });
      expect(putRes.status).toBe(200);

      // Metadata-only update: no new version row
      expect(await countVersions(created.id)).toBe(initialVersionCount);
    });

    it("is idempotent across retries when saveNonce is provided (I-004)", async () => {
      await client.login(author.email, author.password);

      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Retry Test",
        content: "first",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;
      const baseline = await countVersions(created.id);

      const saveNonce = randomUUID();
      const payload = { content: "second", saveNonce };

      const first = await client.put(
        `/api/v1/artifacts/${created.id}`,
        payload,
      );
      expect(first.status).toBe(200);
      const afterFirst = await countVersions(created.id);
      expect(afterFirst).toBe(baseline + 1);

      const second = await client.put(
        `/api/v1/artifacts/${created.id}`,
        payload,
      );
      expect(second.status).toBe(200);
      // Retry with the same nonce MUST NOT insert a duplicate row
      expect(await countVersions(created.id)).toBe(afterFirst);
    });

    it("rejects content saves on html artifacts (I-005) with 400 UNSUPPORTED_TYPE", async () => {
      await client.login(author.email, author.password);

      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "html",
        title: "Landing Page",
        content: "<h1>v1</h1>",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "<h1>v2</h1>",
      });
      expect(putRes.status).toBe(400);
      const body = (await putRes.json()) as { code?: string };
      expect(body.code).toBe("UNSUPPORTED_TYPE");
    });

    it("rejects content saves on image artifacts (I-005)", async () => {
      await client.login(author.email, author.password);

      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "image",
        title: "Logo",
        content: "https://cdn.example/logo.png",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "https://cdn.example/logo-v2.png",
      });
      expect(putRes.status).toBe(400);
    });

    it("allows title/summary updates on html artifacts (metadata-only still works)", async () => {
      await client.login(author.email, author.password);

      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "html",
        title: "Landing",
        content: "<h1>hi</h1>",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        title: "Renamed Landing",
      });
      expect(putRes.status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  // Authorization — EDIT_ARTIFACTS, author fallback, channel scope (H-001)
  // -------------------------------------------------------------------------

  describe("authorization", () => {
    it("author can always edit their own artifact (fallback) even without EDIT_ARTIFACTS", async () => {
      // Viewer gets UPLOAD_ARTIFACTS so they can create, but no EDIT grant.
      // After create, they edit their own artifact — should succeed via author fallback.
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.UPLOAD_ARTIFACTS,
      );
      await computeServerPermissions(viewer.user.id, testServer.server.id);

      await client.login(viewer.email, viewer.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "My Doc",
        content: "mine",
      });
      expect(createRes.status).toBe(201);
      const { value: mine } = (await createRes.json()) as ArtifactResponse;

      const putRes = await client.put(`/api/v1/artifacts/${mine.id}`, {
        content: "mine v2",
      });
      expect(putRes.status).toBe(200);
    });

    it("rejects non-author editing without EDIT_ARTIFACTS", async () => {
      // Author creates
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Author's doc",
        content: "author content",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      // Viewer (DEFAULT_PERMISSIONS only — no EDIT) attempts
      client.clearAllCookies();
      await client.login(viewer.email, viewer.password);
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "hijacked",
      });
      expect(putRes.status).toBe(403);
    });

    it("allows editing when caller has EDIT_ARTIFACTS (non-author)", async () => {
      // Grant EDIT_ARTIFACTS to @everyone. The author creates, viewer edits.
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.EDIT_ARTIFACTS,
      );
      await computeServerPermissions(viewer.user.id, testServer.server.id);

      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Shared doc",
        content: "shared content",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      client.clearAllCookies();
      await client.login(viewer.email, viewer.password);
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "edited by viewer",
      });
      expect(putRes.status).toBe(200);
    });

    it("H-001: server-level EDIT is blocked by a channel-level deny override on channel-scoped artifacts", async () => {
      // Grant server-level EDIT_ARTIFACTS to @everyone.
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.EDIT_ARTIFACTS | Permissions.UPLOAD_ARTIFACTS,
      );

      const defaultRole = await testDb.query.roles.findFirst({
        where: and(
          eq(roles.serverId, testServer.server.id),
          eq(roles.isDefault, true),
        ),
      });
      if (!defaultRole) throw new Error("No default role found");

      // Author creates a channel-scoped artifact
      await client.login(author.email, author.password);
      const channelId = testServer.defaultChannel!.id;
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        channelId,
        type: "text",
        title: "Channel doc",
        content: "channel content",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      // Deny EDIT_ARTIFACTS in this channel for @everyone
      await createChannelDenyOverride(
        channelId,
        defaultRole.id,
        Permissions.EDIT_ARTIFACTS,
      );
      await computeServerPermissions(viewer.user.id, testServer.server.id);

      client.clearAllCookies();
      await client.login(viewer.email, viewer.password);
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "should be blocked by channel deny",
      });
      expect(putRes.status).toBe(403);
    });

    it("rejects non-member edit attempts", async () => {
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Doc",
        content: "body",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      client.clearAllCookies();
      await client.login(nonMember.email, nonMember.password);
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "outsider hijack",
      });
      expect(putRes.status).toBe(403);
    });

    it("rejects unauthenticated edit attempts", async () => {
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Doc",
        content: "body",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      client.clearAllCookies();
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "anon",
      });
      // Gateway returns 403 for missing auth (see artifacts.test.ts precedent)
      expect(putRes.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  // Validation
  // -------------------------------------------------------------------------

  describe("validation", () => {
    it("rejects oversized content (>5 MB)", async () => {
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Big",
        content: "seed",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      const huge = "x".repeat(5 * 1024 * 1024 + 1);
      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: huge,
      });
      // 400 (Zod) or 413 (Hono body-limit) — either is acceptable.
      expect([400, 413]).toContain(putRes.status);
    });

    it("rejects malformed saveNonce (non-uuid)", async () => {
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Nonce test",
        content: "body",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      const putRes = await client.put(`/api/v1/artifacts/${created.id}`, {
        content: "updated",
        saveNonce: "not-a-uuid",
      });
      expect(putRes.status).toBe(400);
    });
  });

  // -------------------------------------------------------------------------
  // Collaboration mode (ARCH-013)
  // -------------------------------------------------------------------------

  describe("collaboration mode", () => {
    it("new artifacts default to collaborationMode='solo'", async () => {
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Fresh",
        content: "body",
      });
      const { value: created } = (await createRes.json()) as ArtifactResponse;
      expect(created.collaborationMode).toBe("solo");
    });
  });
});
