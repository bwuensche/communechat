// F063: Integration tests for the soft-lock presence model.
//
// Covers:
//   • POST /artifacts/:id/lock — acquire, 409 on conflict with editorId
//   • DELETE /artifacts/:id/lock — holder-only, generic 403 otherwise (H-003)
//   • Re-acquire by the same holder — idempotent refresh
//   • Save path rejects when a different user holds the lock
//   • H-003: 409 body reveals editorId only to EDIT_ARTIFACTS-authorized callers
//   • Permission-boundary lock acquire attempts
//
// Lock heartbeat + TTL expiry are WS-layer behaviors covered in the realtime
// unit tests (Phase 5). These integration tests focus on the HTTP contract.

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
import { type UserRecord, type ServerRecord, roles } from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface ArtifactValue {
  id: string;
  serverId: string;
  type: string;
  title: string;
  content: string;
}

interface ArtifactResponse {
  ok: boolean;
  value: ArtifactValue;
}

interface LockValue {
  artifactId: string;
  editorId: string;
  acquiredAt: string;
  expiresAt: string;
}

interface LockAcquireSuccess {
  ok: true;
  value: LockValue;
}

interface LockAcquireConflict {
  code: string; // "LOCK_HELD"
  message: string;
  holder?: {
    editorId: string;
    expiresAt: string;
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

// ---------- Tests ----------

describe("F063: Artifact soft-lock (HTTP contract)", () => {
  let client: TestAuthClient;
  let client2: TestAuthClient; // Second concurrent client
  let author: { user: UserRecord; email: string; password: string };
  let editorA: { user: UserRecord; email: string; password: string };
  let editorB: { user: UserRecord; email: string; password: string };
  let viewerOnly: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord };

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
    client2 = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();
    client2.clearAllCookies();

    author = await createTestUser({
      email: "author@test.commune.local",
      username: "author",
      emailVerified: true,
    });
    editorA = await createTestUser({
      email: "alice@test.commune.local",
      username: "alice",
      emailVerified: true,
    });
    editorB = await createTestUser({
      email: "bob@test.commune.local",
      username: "bob",
      emailVerified: true,
    });
    viewerOnly = await createTestUser({
      email: "viewer@test.commune.local",
      username: "viewer",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: author.user.id,
      name: "Lock Test Server",
    });
    await createTestMember({
      userId: editorA.user.id,
      serverId: testServer.server.id,
    });
    await createTestMember({
      userId: editorB.user.id,
      serverId: testServer.server.id,
    });
    await createTestMember({
      userId: viewerOnly.user.id,
      serverId: testServer.server.id,
    });

    // Grant EDIT_ARTIFACTS to @everyone so editors A and B can acquire locks.
    // Viewer still only has DEFAULT_PERMISSIONS (view only).
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.EDIT_ARTIFACTS | Permissions.UPLOAD_ARTIFACTS,
    );
    await computeServerPermissions(editorA.user.id, testServer.server.id);
    await computeServerPermissions(editorB.user.id, testServer.server.id);
    await computeServerPermissions(viewerOnly.user.id, testServer.server.id);
  });

  async function createArtifactAsAuthor(): Promise<string> {
    await client.login(author.email, author.password);
    const createRes = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      type: "markdown",
      title: "Locked Doc",
      content: "initial",
    });
    const { value } = (await createRes.json()) as ArtifactResponse;
    return value.id;
  }

  // -------------------------------------------------------------------------
  // Acquire / release
  // -------------------------------------------------------------------------

  describe("POST /api/v1/artifacts/:id/lock", () => {
    it("acquires a lock and returns ArtifactEditLock with TTL", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);

      const res = await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});
      expect(res.status).toBe(200);
      const data = (await res.json()) as LockAcquireSuccess;
      expect(data.value.artifactId).toBe(artifactId);
      expect(data.value.editorId).toBe(editorA.user.id);
      expect(typeof data.value.expiresAt).toBe("string");
      // TTL must be in the future (at least 10 seconds from now)
      const expiresAt = new Date(data.value.expiresAt).getTime();
      expect(expiresAt).toBeGreaterThan(Date.now() + 10_000);
    });

    it("is idempotent when the same holder re-acquires (refreshes TTL)", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);

      const first = await client.post(
        `/api/v1/artifacts/${artifactId}/lock`,
        {},
      );
      expect(first.status).toBe(200);
      const firstLock = ((await first.json()) as LockAcquireSuccess).value;

      // Wait a beat then re-acquire
      await new Promise((r) => setTimeout(r, 50));

      const second = await client.post(
        `/api/v1/artifacts/${artifactId}/lock`,
        {},
      );
      expect(second.status).toBe(200);
      const secondLock = ((await second.json()) as LockAcquireSuccess).value;
      expect(secondLock.editorId).toBe(editorA.user.id);
      // The TTL must be refreshed (>= the original)
      expect(new Date(secondLock.expiresAt).getTime()).toBeGreaterThanOrEqual(
        new Date(firstLock.expiresAt).getTime(),
      );
    });

    it("returns 409 LOCK_HELD when a different user holds the lock", async () => {
      const artifactId = await createArtifactAsAuthor();

      // Editor A acquires
      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);
      const acquireRes = await client.post(
        `/api/v1/artifacts/${artifactId}/lock`,
        {},
      );
      expect(acquireRes.status).toBe(200);

      // Editor B attempts on a second client
      await client2.login(editorB.email, editorB.password);
      const conflictRes = await client2.post(
        `/api/v1/artifacts/${artifactId}/lock`,
        {},
      );
      expect(conflictRes.status).toBe(409);
      const body = (await conflictRes.json()) as LockAcquireConflict;
      expect(body.code).toBe("LOCK_HELD");
      // B has EDIT_ARTIFACTS (and therefore VIEW_ARTIFACTS) — identity is allowed
      expect(body.holder?.editorId).toBe(editorA.user.id);
    });

    it("H-003: 409 does NOT leak editorId when caller lacks VIEW_ARTIFACTS", async () => {
      // Remove VIEW_ARTIFACTS from the @everyone role for this particular test.
      // Keep EDIT_ARTIFACTS revoked for viewerOnly too.
      const defaultRole = await testDb.query.roles.findFirst({
        where: and(
          eq(roles.serverId, testServer.server.id),
          eq(roles.isDefault, true),
        ),
      });
      if (!defaultRole) throw new Error("No default role");
      // Clear VIEW_ARTIFACTS bit on the @everyone role
      await testDb
        .update(roles)
        .set({
          permissions: defaultRole.permissions & ~Permissions.VIEW_ARTIFACTS,
        })
        .where(eq(roles.id, defaultRole.id));
      await computeServerPermissions(viewerOnly.user.id, testServer.server.id);

      const artifactId = await createArtifactAsAuthor();

      // Editor A acquires
      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);
      await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});

      // Viewer without VIEW attempts acquire — should fail the permission check
      // BEFORE leaking 409/editorId. Expected: 403 and no holder info.
      await client2.login(viewerOnly.email, viewerOnly.password);
      const res = await client2.post(
        `/api/v1/artifacts/${artifactId}/lock`,
        {},
      );
      expect(res.status).toBe(403);
      const body = (await res.json()) as LockAcquireConflict;
      expect(body.holder).toBeUndefined();
    });

    it("rejects lock acquire from users without EDIT_ARTIFACTS", async () => {
      // Revoke EDIT_ARTIFACTS from @everyone (keep VIEW)
      const defaultRole = await testDb.query.roles.findFirst({
        where: and(
          eq(roles.serverId, testServer.server.id),
          eq(roles.isDefault, true),
        ),
      });
      if (!defaultRole) throw new Error("No default role");
      await testDb
        .update(roles)
        .set({
          permissions: defaultRole.permissions & ~Permissions.EDIT_ARTIFACTS,
        })
        .where(eq(roles.id, defaultRole.id));
      await computeServerPermissions(viewerOnly.user.id, testServer.server.id);

      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(viewerOnly.email, viewerOnly.password);
      const res = await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});
      expect(res.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  // Release — holder-only, H-003 generic 403
  // -------------------------------------------------------------------------

  describe("DELETE /api/v1/artifacts/:id/lock", () => {
    it("allows the holder to release the lock", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);
      await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});

      const releaseRes = await client.delete(
        `/api/v1/artifacts/${artifactId}/lock`,
      );
      expect(releaseRes.status).toBe(200);

      // After release, another user can acquire
      await client2.login(editorB.email, editorB.password);
      const acquireRes = await client2.post(
        `/api/v1/artifacts/${artifactId}/lock`,
        {},
      );
      expect(acquireRes.status).toBe(200);
    });

    it("returns generic 403 to non-holders without leaking identity (H-003)", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);
      await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});

      await client2.login(editorB.email, editorB.password);
      const res = await client2.delete(`/api/v1/artifacts/${artifactId}/lock`);
      expect(res.status).toBe(403);
      const body = (await res.json()) as {
        holder?: unknown;
        editorId?: unknown;
      };
      expect(body.holder).toBeUndefined();
      expect(body.editorId).toBeUndefined();
    });

    it("returns 403 when no lock is held and caller is not the would-be holder", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);

      const res = await client.delete(`/api/v1/artifacts/${artifactId}/lock`);
      // Either 403 (not holder) or 404 (no lock) is acceptable — test for generic
      // no-leak behavior. Pick 403 to match the "non-holder" case.
      expect([403, 404]).toContain(res.status);
    });
  });

  // -------------------------------------------------------------------------
  // Save with/without lock
  // -------------------------------------------------------------------------

  describe("save under lock", () => {
    it("rejects a save when a different user holds the lock", async () => {
      const artifactId = await createArtifactAsAuthor();

      // Editor A acquires the lock
      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);
      await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});

      // Editor B attempts a save while A holds the lock
      await client2.login(editorB.email, editorB.password);
      const putRes = await client2.put(`/api/v1/artifacts/${artifactId}`, {
        content: "b tries to save",
      });
      expect(putRes.status).toBe(409);
      const body = (await putRes.json()) as { code?: string };
      expect(["LOCK_HELD", "LOCK_LOST"]).toContain(body.code);
    });

    it("allows the lock holder to save", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);
      await client.post(`/api/v1/artifacts/${artifactId}/lock`, {});

      const putRes = await client.put(`/api/v1/artifacts/${artifactId}`, {
        content: "a saves while holding lock",
      });
      expect(putRes.status).toBe(200);
    });

    it("allows saves when no lock is held", async () => {
      const artifactId = await createArtifactAsAuthor();

      client.clearAllCookies();
      await client.login(editorA.email, editorA.password);

      // No lock acquired — save directly
      const putRes = await client.put(`/api/v1/artifacts/${artifactId}`, {
        content: "lockless save",
      });
      expect(putRes.status).toBe(200);
    });
  });
});
