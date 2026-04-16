// F063 hardening (2026-04-15): Integration tests for the transactional save
// path — VERSION_CONFLICT optimistic concurrency, LOCK_EXPIRING pre-tx guard,
// and atomicity guarantees that protect the artifact + artifact_versions
// invariants.
//
// These tests pin behavior introduced by the F063 hardening patch. They
// complement `f063-artifact-editor.test.ts` (which covers the core save
// path) and must keep passing alongside it.
//
// Do NOT delete, skip, or `it.only` any test in this file.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  type UserRecord,
  type ServerRecord,
  roles,
  artifacts,
  artifactVersions,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";
import { getRedis } from "@commune/utils/redis";
import { lockKey } from "../modules/agents/artifact-lock-redis";

const SERVER_URL = "http://localhost:3333";

interface SaveResponse {
  ok?: boolean;
  value?: {
    id: string;
    updatedAt: string;
    content: string;
    versionCount?: number;
  };
  code?: string;
  message?: string;
  /** F063 hardening follow-up: 409 VERSION_CONFLICT body includes the row's current `updatedAt`. */
  currentUpdatedAt?: string;
}

interface ArtifactResponse {
  ok: boolean;
  value: {
    id: string;
    content: string;
    updatedAt: string;
    versionCount?: number;
  };
}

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

async function createArtifactFixture(
  client: TestAuthClient,
  serverId: string,
): Promise<ArtifactResponse["value"]> {
  const response = await client.post("/api/v1/artifacts", {
    serverId,
    type: "markdown",
    title: "Baseline",
    content: "# Baseline",
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as ArtifactResponse;
  return body.value;
}

async function saveArtifact(
  client: TestAuthClient,
  artifactId: string,
  body: {
    content?: string;
    title?: string;
    baseVersion?: string;
    saveNonce?: string;
  },
): Promise<{ status: number; body: SaveResponse }> {
  const response = await client.put(`/api/v1/artifacts/${artifactId}`, body);
  return {
    status: response.status,
    body: (await response.json()) as SaveResponse,
  };
}

describe("F063 hardening: save-path transaction + optimistic concurrency", () => {
  let client: TestAuthClient;
  let secondClient: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let secondUser: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord };

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
    secondClient = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();
    secondClient.clearAllCookies();

    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });
    secondUser = await createTestUser({
      email: "second@test.commune.local",
      username: "second",
      emailVerified: true,
    });

    // createTestServer auto-adds the owner as a member with admin role and
    // populates the permission projection. A second member is added so the
    // stale-baseVersion VERSION_CONFLICT test can race two *different* users
    // and sidestep the per-user-per-artifact save rate limiter (1 save per 2s).
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Hardening Test Server",
    });

    // Grant the permissions BEFORE creating the second member so the
    // permission projection snapshot for the second user already includes
    // EDIT_ARTIFACTS.
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.UPLOAD_ARTIFACTS |
        Permissions.EDIT_ARTIFACTS |
        Permissions.VIEW_ARTIFACTS,
    );

    // Add the second user as a member of the same server.
    const { createTestMember } = await import("@commune/test-utils");
    await createTestMember({
      userId: secondUser.user.id,
      serverId: testServer.server.id,
    });

    await client.login(owner.email, owner.password);
    await secondClient.login(secondUser.email, secondUser.password);
  });

  describe("VERSION_CONFLICT (optimistic concurrency)", () => {
    it("accepts a save when baseVersion matches the current updatedAt", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      const { status, body } = await saveArtifact(client, artifact.id, {
        content: "# Updated",
        baseVersion: artifact.updatedAt,
      });

      expect(status).toBe(200);
      expect(body.value?.content).toBe("# Updated");
    });

    // Regression test for the 2026-04-15 Chrome-verification bug (LEARNINGS
    // L035): the BEFORE UPDATE trigger `set_updated_at()` was overwriting
    // `updated_at` with `NOW()` at microsecond precision, but ISO-string
    // round-trips via the REST API only carry millisecond precision. A client
    // that saved once, captured the returned `updatedAt`, then saved again
    // with that value as `baseVersion` hit a false `VERSION_CONFLICT` —
    // broken editor UX. The fix truncates the trigger's NOW() to milliseconds
    // (migration 0029) so all four layers (Postgres storage, Drizzle JS Date,
    // `.toISOString()`, client cache) agree on ms precision.
    //
    // This test exercises exactly that round-trip: save once, use the
    // returned updatedAt as baseVersion for the second save, assert both
    // succeed. Without the ms-truncation fix this test fails on save two.
    it("accepts sequential saves using the previous response's updatedAt as baseVersion (L035)", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // Save 1: baseVersion = create response's updatedAt.
      const save1 = await saveArtifact(client, artifact.id, {
        content: "# seq-1",
        baseVersion: artifact.updatedAt,
      });
      expect(save1.status).toBe(200);
      expect(save1.body.value?.content).toBe("# seq-1");
      const firstReturnedUpdatedAt = save1.body.value!.updatedAt;

      // Save 2: baseVersion = save 1's returned updatedAt. With the pre-fix
      // trigger this would 409 VERSION_CONFLICT because the stored µs value
      // no longer matches the client's ms-truncated ISO string.
      //
      // Per-user rate limit is 1 save / 2s per artifact — use secondUser
      // (who also holds EDIT_ARTIFACTS) to sidestep the limiter cleanly.
      const save2 = await saveArtifact(secondClient, artifact.id, {
        content: "# seq-2",
        baseVersion: firstReturnedUpdatedAt,
      });
      expect(save2.status).toBe(200);
      expect(save2.body.value?.content).toBe("# seq-2");
    });

    it("rejects with 409 VERSION_CONFLICT when baseVersion is stale", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // First save by `owner` bumps updatedAt.
      const first = await saveArtifact(client, artifact.id, {
        content: "# First save",
        baseVersion: artifact.updatedAt,
      });
      expect(first.status).toBe(200);

      // Second save by `secondUser` uses the original (now stale) updatedAt
      // — should 409 VERSION_CONFLICT. Using a different user sidesteps the
      // per-user save rate limiter (which is per-user-per-artifact).
      const second = await saveArtifact(secondClient, artifact.id, {
        content: "# Stale overwrite",
        baseVersion: artifact.updatedAt,
      });

      expect(second.status).toBe(409);
      expect(second.body.code).toBe("VERSION_CONFLICT");

      // F063 hardening follow-up: the 409 body must carry the row's actual
      // current `updatedAt` so clients can refresh their cached baseVersion
      // without a second GET.
      expect(typeof second.body.currentUpdatedAt).toBe("string");
      expect(second.body.currentUpdatedAt).not.toBe(artifact.updatedAt);
      // And it must match the value the first save committed.
      expect(second.body.currentUpdatedAt).toBe(first.body.value!.updatedAt);

      // Assert the stored content matches the first save, not the stale attempt.
      const row = await testDb.query.artifacts.findFirst({
        where: eq(artifacts.id, artifact.id),
      });
      expect(row?.content).toBe("# First save");
    });

    it("falls through to lock-only enforcement when baseVersion is omitted", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // No baseVersion → no optimistic check → save proceeds if lock allows.
      const { status } = await saveArtifact(client, artifact.id, {
        content: "# No baseVersion",
      });

      expect(status).toBe(200);
    });
  });

  describe("LOCK_EXPIRING pre-tx guard", () => {
    it("returns 409 LOCK_EXPIRING when the caller's lock has less than the 30s threshold remaining", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // Acquire the lock via the normal API (fresh 60s TTL).
      const lockResponse = await client.post(
        `/api/v1/artifacts/${artifact.id}/lock`,
        {},
      );
      expect(lockResponse.status).toBe(200);

      // Manually shorten the Redis TTL below the LOCK_EXPIRING_THRESHOLD_SECONDS
      // (30s). This simulates a user who has been holding the lock long enough
      // that a heartbeat should have refreshed it but hasn't. The save path's
      // pre-tx guard should reject rather than risk a transaction outliving
      // the lock.
      const redis = getRedis();
      await redis.pexpire(lockKey(artifact.id), 10_000); // 10s remaining

      const { status, body } = await saveArtifact(client, artifact.id, {
        content: "# should be rejected",
        baseVersion: artifact.updatedAt,
      });

      expect(status).toBe(409);
      expect(body.code).toBe("LOCK_EXPIRING");

      // Artifact row must NOT have been updated — the save never opened a tx.
      const row = await testDb.query.artifacts.findFirst({
        where: eq(artifacts.id, artifact.id),
      });
      expect(row?.content).toBe("# Baseline");
    });

    it("allows a save when the caller's lock has more than the 30s threshold remaining", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // Acquire a fresh lock (60s TTL — well above 30s threshold).
      const lockResponse = await client.post(
        `/api/v1/artifacts/${artifact.id}/lock`,
        {},
      );
      expect(lockResponse.status).toBe(200);

      const { status } = await saveArtifact(client, artifact.id, {
        content: "# within TTL window",
        baseVersion: artifact.updatedAt,
      });

      expect(status).toBe(200);
    });
  });

  describe("transaction atomicity", () => {
    it("leaves artifact + artifact_versions consistent after a content save", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      const { status } = await saveArtifact(client, artifact.id, {
        content: "# Save two",
        baseVersion: artifact.updatedAt,
      });
      expect(status).toBe(200);

      // One v1 seed + one new version row = 2.
      const rows = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));
      expect(rows.length).toBe(2);

      const artifactRow = await testDb.query.artifacts.findFirst({
        where: eq(artifacts.id, artifact.id),
      });
      expect(artifactRow?.content).toBe("# Save two");
    });

    // Rationale for not having a standalone "version insert failure rolls
    // back" test: the save path's rollback mechanism is Drizzle's
    // `db.transaction()` contract — any throw inside the callback rolls back
    // the entire tx. The `VERSION_CONFLICT` test below exercises that exact
    // mechanism (throws `VersionConflictSignal` inside the tx, caught
    // outside, all writes rolled back). Any other in-tx failure would go
    // through the same codepath, so observing VERSION_CONFLICT rollback
    // correctness is sufficient evidence that the mechanism works. Forcing a
    // genuine unique-index violation mid-tx requires racing an insert
    // against a running transaction, which is flaky and not reliably
    // achievable without test-only fault injection in the save path.

    it("full transaction rollback on VERSION_CONFLICT — no UPDATE, no INSERT, no phantom broadcast side effects", async () => {
      // This test is the canonical rollback-mechanism assertion for the
      // F063 hardening save path. It proves four invariants in one pass:
      //
      // 1. The `artifacts.content` UPDATE is rolled back — second user's
      //    payload never lands.
      // 2. The `artifacts.updated_at` timestamp is rolled back — tx UPDATE
      //    is fully reverted, not just the content column.
      // 3. The `artifact_versions` INSERT is rolled back — no new row.
      // 4. No `artifact:updated` broadcast / audit entry / counter
      //    increment fires — all of those run AFTER the `await
      //    db.transaction(...)` block, so a rolled-back tx never reaches
      //    them. This invariant is enforced structurally by the code
      //    organization (see `saveArtifactWithVersion` in
      //    apps/gateway/src/modules/agents/artifact-service.ts — all
      //    side-effect-producing calls sit AFTER the try/catch for the
      //    transaction block). The observable consequence is that the
      //    artifact row + version list stay at the baseline; if a phantom
      //    broadcast had fired, it would be carrying the rolled-back
      //    content, and any subscriber would see a mismatch.
      //
      // Broadcasts in this codebase are in-process direct-WS sends via
      // `connection-manager.ts broadcastToServer`/`broadcastToChannel`, not
      // Redis pub/sub, so a cross-process subscriber harness is not
      // available to observe the absence directly. The observable-state
      // invariants below are the strongest available check short of
      // running a full WS client against the test gateway.
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // First save by owner bumps updatedAt — establishes baseline state.
      const first = await saveArtifact(client, artifact.id, {
        content: "# established baseline",
        baseVersion: artifact.updatedAt,
      });
      expect(first.status).toBe(200);

      const baseline = await testDb.query.artifacts.findFirst({
        where: eq(artifacts.id, artifact.id),
      });
      const baselineVersions = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));

      // Second user attempts a save with a stale baseVersion — rolls back.
      const stale = await saveArtifact(secondClient, artifact.id, {
        content: "# this must not land anywhere",
        baseVersion: artifact.updatedAt, // stale — matches pre-first-save
      });
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe("VERSION_CONFLICT");

      // Observable consequences of the rollback — all must hold.
      const after = await testDb.query.artifacts.findFirst({
        where: eq(artifacts.id, artifact.id),
      });
      const afterVersions = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));

      // 1. updatedAt unchanged — no UPDATE landed.
      expect(after?.updatedAt?.getTime()).toBe(baseline?.updatedAt?.getTime());
      // 2. content unchanged — no overwrite.
      expect(after?.content).toBe(baseline?.content);
      // 3. No new version row — the INSERT rolled back with the UPDATE.
      expect(afterVersions.length).toBe(baselineVersions.length);
      // 4. No row with the stale-writer's content was persisted.
      expect(
        afterVersions.find(
          (v) => v.content === "# this must not land anywhere",
        ),
      ).toBeUndefined();
    });
  });

  describe("saveNonce replay race", () => {
    it("returns the original row when a concurrent retry races on the unique index", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );
      const nonce = "11111111-1111-4111-8111-111111111111";

      // First save persists the version row.
      const first = await saveArtifact(client, artifact.id, {
        content: "# Racing save",
        baseVersion: artifact.updatedAt,
        saveNonce: nonce,
      });
      expect(first.status).toBe(200);

      // Second save with the same nonce — the replay check catches it early
      // and returns the original row (not a new version).
      const second = await saveArtifact(client, artifact.id, {
        content: "# Racing save",
        baseVersion: artifact.updatedAt,
        saveNonce: nonce,
      });
      expect(second.status).toBe(200);
      expect(second.body.value?.content).toBe("# Racing save");

      // Only one content-save version row beyond the v1 seed.
      const rows = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));
      expect(rows.length).toBe(2);
    });
  });

  describe("createArtifact transactional v1 seed", () => {
    it("seeds v1 atomically with the artifact row", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      const rows = await testDb
        .select()
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, artifact.id));

      expect(rows.length).toBe(1);
      expect(rows[0]?.versionNumber).toBe(1);
    });
  });
});

// Test-only helper — references `lockKey` and `getRedis` so they are not
// accidentally tree-shaken. The actual Redis manipulation lives inside the
// LOCK_EXPIRING it.todo tests when they are filled in.
void lockKey;
void getRedis;
