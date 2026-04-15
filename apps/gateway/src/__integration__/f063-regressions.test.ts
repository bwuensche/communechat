// F063 regression integration tests — server-side behaviors fixed during the
// QA pass on 2026-04-14. Each describe block pins one concrete bug so a
// refactor can't silently re-break it. See commits d58cc0c (dirty state +
// versionCount + history join) and 7b20aee (editor identity on lock/save
// WS events) for the originating context.
//
// Layout mirrors the existing F063 suites: auth client → seeded members →
// grant perms → assert HTTP contract. Where the bug concerns a WS payload
// that the integration harness can't observe directly, we assert the DB +
// route-response state that would carry the same identity forward.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  testDb,
  computeServerPermissions,
  type TestAuthClient,
} from "@commune/test-utils";
import { type UserRecord, type ServerRecord, actors, roles } from "@commune/db";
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

interface ArtifactListResponse {
  ok: boolean;
  value: { artifacts: ArtifactValue[]; hasMore: boolean };
}

interface LockValue {
  artifactId: string;
  editorId: string;
  editorUsername?: string | null;
  editorDisplayName?: string | null;
  acquiredAt: string;
  expiresAt: string;
}

interface LockAcquireSuccess {
  ok: true;
  value: LockValue;
}

interface ArtifactVersionMeta {
  id: string;
  artifactId: string;
  versionNumber: number;
  editorId: string;
  editorUsername?: string | null;
  editorDisplayName?: string | null;
  title: string;
  summary: string | null;
  createdAt: string;
}

interface VersionListResponse {
  ok: boolean;
  // F063 hardening (PR-2): response now carries `{versions, retentionCap}`
  // so the history panel UI can render a truthful "at cap" footer against
  // operator-tuned `artifactRetentionCap` settings.
  value: { versions: ArtifactVersionMeta[]; retentionCap: number };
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

describe("F063 regressions (HTTP contract)", () => {
  let client: TestAuthClient;
  let author: { user: UserRecord; email: string; password: string };
  let editor: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord };

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    author = await createTestUser({
      email: "author@test.commune.local",
      username: "authoruser",
      displayName: "Author User",
      emailVerified: true,
    });
    editor = await createTestUser({
      email: "chrome2@test.commune.local",
      username: "chrome2",
      displayName: "Chrome Two",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: author.user.id,
      name: "Regression Server",
    });
    await createTestMember({
      userId: editor.user.id,
      serverId: testServer.server.id,
    });

    // Grant EDIT_ARTIFACTS + UPLOAD_ARTIFACTS to @everyone so both users can
    // exercise the full save/lock surface without per-test role plumbing.
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.EDIT_ARTIFACTS | Permissions.UPLOAD_ARTIFACTS,
    );
    await computeServerPermissions(author.user.id, testServer.server.id);
    await computeServerPermissions(editor.user.id, testServer.server.id);
  });

  // -------------------------------------------------------------------------
  // versionCount attached from first render (bug: History tab showed "(N)"
  // only after a save because listArtifacts / getArtifact didn't populate it)
  // -------------------------------------------------------------------------

  describe("versionCount on list + get", () => {
    it("GET /artifacts/:id returns versionCount without requiring a prior save", async () => {
      await client.login(author.email, author.password);
      const createRes = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "Fresh Artifact",
        content: "# v1",
      });
      expect(createRes.status).toBe(201);
      const { value: created } = (await createRes.json()) as ArtifactResponse;

      // Fetch the same artifact via the single-item endpoint. Before the fix
      // this omitted versionCount entirely, so the viewer's History tab
      // fell back to a count-less "History" label.
      const getRes = await client.get(`/api/v1/artifacts/${created.id}`);
      expect(getRes.status).toBe(200);
      const { value: fetched } = (await getRes.json()) as ArtifactResponse;
      expect(fetched.versionCount).toBe(1);
    });

    it("GET /artifacts (list) populates versionCount on every row", async () => {
      await client.login(author.email, author.password);

      // Two artifacts in the same server, neither saved a second time.
      const a = (await (
        await client.post("/api/v1/artifacts", {
          serverId: testServer.server.id,
          type: "markdown",
          title: "A",
          content: "# a1",
        })
      ).json()) as ArtifactResponse;
      const b = (await (
        await client.post("/api/v1/artifacts", {
          serverId: testServer.server.id,
          type: "text",
          title: "B",
          content: "b1",
        })
      ).json()) as ArtifactResponse;

      const listRes = await client.get(
        `/api/v1/artifacts?serverId=${testServer.server.id}`,
      );
      expect(listRes.status).toBe(200);
      const { value } = (await listRes.json()) as ArtifactListResponse;

      const byId = new Map(value.artifacts.map((r) => [r.id, r]));
      expect(byId.get(a.value.id)?.versionCount).toBe(1);
      expect(byId.get(b.value.id)?.versionCount).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // Editor identity on the lock acquire response body + WS broadcast payload
  // (bug: lock acquire only echoed the UUID, so the viewer's presence badge
  // read "<uuid> is editing" instead of a display name)
  // -------------------------------------------------------------------------

  describe("POST /artifacts/:id/lock enriches the response", () => {
    it("returns editorUsername + editorDisplayName alongside the lock", async () => {
      // author creates, chrome2 acquires
      await client.login(author.email, author.password);
      const create = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "Lock fixture",
        content: "# v1",
      });
      const { value: artifact } = (await create.json()) as ArtifactResponse;
      client.clearAllCookies();

      await client.login(editor.email, editor.password);
      const lockRes = await client.post(
        `/api/v1/artifacts/${artifact.id}/lock`,
        {},
      );
      expect(lockRes.status).toBe(200);
      const body = (await lockRes.json()) as LockAcquireSuccess;
      expect(body.value.editorId).toBe(editor.user.id);
      expect(body.value.editorUsername).toBe("chrome2");
      expect(body.value.editorDisplayName).toBe("Chrome Two");
    });
  });

  // -------------------------------------------------------------------------
  // History panel editor identity (bug: listArtifactVersions returned raw
  // editorId strings, so the UI rendered actor UUIDs for every row)
  // -------------------------------------------------------------------------

  describe("GET /artifacts/:id/versions — editor identity join", () => {
    it("returns editorUsername + editorDisplayName for each version row", async () => {
      await client.login(author.email, author.password);
      const create = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "markdown",
        title: "Version fixture",
        content: "# v1",
      });
      const { value: artifact } = (await create.json()) as ArtifactResponse;

      const versionsRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      expect(versionsRes.status).toBe(200);
      const body = (await versionsRes.json()) as VersionListResponse;

      // v1 was seeded synchronously by createArtifact so exactly one row
      // exists. That row must carry the author's identity from the join.
      expect(body.value.versions).toHaveLength(1);
      const v1 = body.value.versions[0]!;
      expect(v1.versionNumber).toBe(1);
      expect(v1.editorId).toBe(author.user.id);
      expect(v1.editorUsername).toBe("authoruser");
      expect(v1.editorDisplayName).toBe("Author User");
    });

    it("tolerates actors whose displayName is null", async () => {
      // Regression guard for the displayName-null fallback path in
      // listArtifactVersions. The join uses LEFT JOIN so the response
      // preserves the null rather than dropping the row.
      await testDb
        .update(actors)
        .set({ displayName: null })
        .where(eq(actors.id, author.user.id));

      await client.login(author.email, author.password);
      const create = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        type: "text",
        title: "Null displayName",
        content: "x",
      });
      const { value: artifact } = (await create.json()) as ArtifactResponse;

      const versionsRes = await client.get(
        `/api/v1/artifacts/${artifact.id}/versions`,
      );
      const body = (await versionsRes.json()) as VersionListResponse;
      expect(body.value.versions[0]!.editorUsername).toBe("authoruser");
      expect(body.value.versions[0]!.editorDisplayName).toBeNull();
    });
  });
});
