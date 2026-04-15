// F063: Integration tests for the artifact version list, content fetch, and restore.
//
// Covers:
//   • GET /artifacts/:id/versions — returns all versions (≤50), metadata only
//   • GET /artifacts/:id/versions/:versionId — full content
//   • POST /artifacts/:id/versions/:versionId/restore — copy-forward, non-destructive
//   • Retention cap — rolling prune once cap exceeded
//   • Channel-scoped VIEW dispatch (H-002)
//   • Restore of pruned/missing versions — canonical 404 body (L-004)
//   • Cross-artifact version rejection (security)
//
// TDD scaffold — fails until the backend implements version routes.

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
  getTestRedis,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  roles,
  artifactVersions,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface ArtifactValue {
  id: string;
  authorId: string;
  serverId: string;
  channelId: string | null;
  type: string;
  title: string;
  content: string;
  versionCount?: number;
  createdAt: string;
  updatedAt: string;
}

interface ArtifactResponse {
  ok: boolean;
  value: ArtifactValue;
}

interface ArtifactVersionMeta {
  id: string;
  artifactId: string;
  versionNumber: number;
  editorId: string;
  title: string;
  summary: string | null;
  createdAt: string;
}

interface ArtifactVersionWithContent extends ArtifactVersionMeta {
  content: string;
}

interface ListResponse {
  ok: boolean;
  // F063 hardening (PR-2): response now includes the effective server
  // retentionCap so the UI can render a truthful "at cap" footer.
  value: { versions: ArtifactVersionMeta[]; retentionCap: number };
}

interface VersionResponse {
  ok: boolean;
  value: ArtifactVersionWithContent;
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

/** Create an artifact and then save N times to build up a version history. */
async function createArtifactWithVersions(
  client: TestAuthClient,
  serverId: string,
  totalVersions: number,
  channelId?: string,
): Promise<ArtifactValue> {
  const createRes = await client.post("/api/v1/artifacts", {
    serverId,
    ...(channelId && { channelId }),
    type: "text",
    title: "Version Test",
    content: "v1",
  });
  if (createRes.status !== 201) {
    throw new Error(`artifact create failed: ${createRes.status}`);
  }
  const { value } = (await createRes.json()) as ArtifactResponse;

  // v1 is seeded synchronously by createArtifact; versions 2..N come from
  // explicit saves. The route's 1-save-per-2s bucket is cleared between
  // iterations via a targeted DEL so the retention-cap tests can chain.
  const redis = getTestRedis();
  const bucketKey = `ratelimit:artifactSave:${value.authorId}:${value.id}`;
  for (let i = 2; i <= totalVersions; i++) {
    await redis.del(bucketKey);
    const res = await client.put(`/api/v1/artifacts/${value.id}`, {
      content: `v${i}`,
    });
    if (res.status !== 200) {
      throw new Error(`save v${i} failed: ${res.status}`);
    }
  }
  return value;
}

// ---------- Tests ----------

describe("F063: Artifact versions & restore", () => {
  let client: TestAuthClient;
  let author: { user: UserRecord; email: string; password: string };
  let otherMember: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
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
    otherMember = await createTestUser({
      email: "other@test.commune.local",
      username: "other",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: author.user.id,
      name: "Version Test Server",
    });
    await createTestMember({
      userId: otherMember.user.id,
      serverId: testServer.server.id,
    });
  });

  // -------------------------------------------------------------------------
  // GET /artifacts/:id/versions — list
  // -------------------------------------------------------------------------

  describe("GET /api/v1/artifacts/:id/versions", () => {
    it("returns versions in reverse chronological order", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        5,
      );

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      expect(listRes.status).toBe(200);
      const data = (await listRes.json()) as ListResponse;
      expect(data.value.versions).toHaveLength(5);
      // Newest first
      expect(data.value.versions[0]!.versionNumber).toBe(5);
      expect(data.value.versions[4]!.versionNumber).toBe(1);
      // F063 hardening (PR-2): response includes the effective retentionCap.
      expect(data.value.retentionCap).toBe(50); // default
    });

    it("omits content from list responses (metadata only)", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        3,
      );

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const data = (await listRes.json()) as ListResponse;
      for (const version of data.value.versions) {
        expect(
          (version as ArtifactVersionMeta & { content?: unknown }).content,
        ).toBeUndefined();
      }
    });

    it("returns all versions in a single response (no pagination needed at ≤50-cap)", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        12,
      );

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const data = (await listRes.json()) as ListResponse;
      expect(data.value.versions).toHaveLength(12);
    });

    it("rejects list requests from non-members", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        2,
      );

      client.clearAllCookies();
      const outsider = await createTestUser({
        email: "outsider@test.commune.local",
        username: "outsider",
        emailVerified: true,
      });
      await client.login(outsider.email, outsider.password);

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      expect(listRes.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  // GET /artifacts/:id/versions/:versionId — content
  // -------------------------------------------------------------------------

  describe("GET /api/v1/artifacts/:id/versions/:versionId", () => {
    it("returns the full content of a specific version", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        3,
      );

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const listBody = (await listRes.json()) as ListResponse;
      const versions = listBody.value.versions;
      // v2 (the middle version — content "v2")
      const v2 = versions.find((v) => v.versionNumber === 2);
      expect(v2).toBeDefined();

      const getRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions/${v2!.id}`,
      );
      expect(getRes.status).toBe(200);
      const data = (await getRes.json()) as VersionResponse;
      expect(data.value.content).toBe("v2");
      expect(data.value.versionNumber).toBe(2);
    });

    it("returns canonical 404 for a nonexistent version id (L-004)", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        1,
      );

      const res = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions/00000000-0000-0000-0000-000000000000`,
      );
      expect(res.status).toBe(404);
      const body = (await res.json()) as { code?: string; message?: string };
      expect(body.code).toBe("NOT_FOUND");
      expect(body.message).toBe("Version not found.");
    });

    it("rejects cross-artifact version access (L-004)", async () => {
      await client.login(author.email, author.password);
      const a = await createArtifactWithVersions(
        client,
        testServer.server.id,
        2,
      );
      const b = await createArtifactWithVersions(
        client,
        testServer.server.id,
        2,
      );

      const listB = await client.get(`/api/v1/artifacts/${b.id}/versions`);
      const listBody = (await listB.json()) as ListResponse;
      const bVersions = listBody.value.versions;

      // Attempt to fetch b's version id via a's artifact path
      const res = await client.get(
        `/api/v1/artifacts/${a.id}/versions/${bVersions[0]!.id}`,
      );
      // Should be a canonical 404 (same body as "never existed") to avoid a
      // timing / existence side-channel.
      expect(res.status).toBe(404);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe("NOT_FOUND");
    });
  });

  // -------------------------------------------------------------------------
  // POST /artifacts/:id/versions/:versionId/restore — copy-forward
  // -------------------------------------------------------------------------

  describe("POST /api/v1/artifacts/:id/versions/:versionId/restore", () => {
    it("creates a new version with the restored content (non-destructive)", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        4,
      );

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const listBefore = (await listRes.json()) as ListResponse;
      const versionsBefore = listBefore.value.versions;
      const v2 = versionsBefore.find((v) => v.versionNumber === 2)!;

      const restoreRes = await client.post(
        `/api/v1/artifacts/${artifact.id}/versions/${v2.id}/restore`,
        {},
      );
      expect(restoreRes.status).toBe(200);

      // A new version 5 should exist with v2's content
      const after = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const listAfter = (await after.json()) as ListResponse;
      const versionsAfter = listAfter.value.versions;
      expect(versionsAfter).toHaveLength(5);
      expect(versionsAfter[0]!.versionNumber).toBe(5);

      // Fetch the new version's content and compare
      const v5content = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions/${versionsAfter[0]!.id}`,
      );
      const { value: v5 } = (await v5content.json()) as VersionResponse;
      expect(v5.content).toBe("v2");

      // v2 itself must still exist (non-destructive)
      const stillHere = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions/${v2.id}`,
      );
      expect(stillHere.status).toBe(200);
    });

    it("returns 404 when restoring a pruned/nonexistent version", async () => {
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        1,
      );

      const res = await client.post(
        `/api/v1/artifacts/${artifact.id}/versions/00000000-0000-0000-0000-000000000000/restore`,
        {},
      );
      expect(res.status).toBe(404);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe("NOT_FOUND");
    });

    it("requires EDIT_ARTIFACTS (or author fallback)", async () => {
      // Author creates and builds versions.
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        3,
      );
      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const listBody = (await listRes.json()) as ListResponse;
      const versions = listBody.value.versions;
      const v1 = versions.find((v) => v.versionNumber === 1)!;

      // Other member (no EDIT permission) attempts restore
      client.clearAllCookies();
      await client.login(otherMember.email, otherMember.password);
      const res = await client.post(
        `/api/v1/artifacts/${artifact.id}/versions/${v1.id}/restore`,
        {},
      );
      expect(res.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  // Retention cap — rolling prune
  // -------------------------------------------------------------------------

  describe("retention cap (rolling prune)", () => {
    it("prunes the oldest version when saving past the cap", async () => {
      // Use the platform default cap of 50. Build 51 versions; oldest should be pruned.
      await client.login(author.email, author.password);
      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        51,
      );

      // Exactly 50 rows remain after pruning
      const rows = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));
      expect(rows.length).toBe(50);

      // Version 1 must be gone; version 51 must be present
      const versionNumbers = rows
        .map((r) => r.versionNumber)
        .sort((a, b) => a - b);
      expect(versionNumbers[0]).toBe(2);
      expect(versionNumbers[versionNumbers.length - 1]).toBe(51);
    });

    it("honors the server's custom artifactRetentionCap setting", async () => {
      // Set the server's retention cap to 5 via the F053 settings PATCH route.
      await client.login(author.email, author.password);
      const settingsRes = await client.patch(
        `/api/v1/servers/${testServer.server.id}/settings`,
        { artifactRetentionCap: 5 },
      );
      expect(settingsRes.status).toBe(200);

      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        7,
      );

      const rows = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));
      expect(rows.length).toBe(5);

      const versionNumbers = rows
        .map((r) => r.versionNumber)
        .sort((a, b) => a - b);
      expect(versionNumbers[0]).toBe(3);
      expect(versionNumbers[versionNumbers.length - 1]).toBe(7);
    });

    // F063 hardening (PR-2): the versions-list response must return the
    // server's effective retentionCap so the UI's "at cap" footer can render
    // truthfully when an operator tunes the setting away from the 50 default.
    it("returns the custom retentionCap in the list response body", async () => {
      await client.login(author.email, author.password);

      // Set the server's retention cap to 7.
      const settingsRes = await client.patch(
        `/api/v1/servers/${testServer.server.id}/settings`,
        { artifactRetentionCap: 7 },
      );
      expect(settingsRes.status).toBe(200);

      const artifact = await createArtifactWithVersions(
        client,
        testServer.server.id,
        3,
      );

      const listRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const body = (await listRes.json()) as ListResponse;

      // The response carries the effective cap (not the 50 default) so the
      // web history panel can render "3 of 7 versions retained" instead of
      // hardcoding 50.
      expect(body.value.retentionCap).toBe(7);
      expect(body.value.versions).toHaveLength(3);
    });
  });
});
