// F063 hardening (2026-04-15): metrics emission integration tests.
//
// These tests prove that the new histograms (`commune_artifact_content_bytes`
// and `commune_artifact_lock_duration_seconds`) actually `observe()` in the
// running gateway — complementing the unit tests in
// `packages/gateway-shared/src/__tests__/metrics.test.ts` which only verify
// that the histograms are registered with the right schema.
//
// The gateway-shared unit tests would not catch a bug like "I wired the
// setter but forgot to call `observe()` in the save path." This suite
// scrapes `/metrics` after real save + lock-release operations and asserts
// the histogram counts / sums advanced.
//
// Do NOT delete, skip, or `it.only` any test in this file.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import { type UserRecord, type ServerRecord, roles } from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";
import { testDb } from "@commune/test-utils";

const SERVER_URL = "http://localhost:3333";

interface ArtifactValue {
  id: string;
  content: string;
  updatedAt: string;
  type: string;
}

interface ArtifactResponse {
  ok: boolean;
  value: ArtifactValue;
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
  content = "# Baseline",
): Promise<ArtifactValue> {
  const response = await client.post("/api/v1/artifacts", {
    serverId,
    type: "markdown",
    title: "Metrics Test",
    content,
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as ArtifactResponse;
  return body.value;
}

/**
 * Scrape Prometheus metrics from the test gateway. Returns the raw text so
 * individual tests can do focused regex assertions on just the series they
 * care about — avoids coupling to unrelated counters that other tests may
 * have incidentally incremented in the same gateway process.
 */
async function scrapeMetrics(): Promise<string> {
  const response = await fetch(`${SERVER_URL}/metrics`);
  expect(response.status).toBe(200);
  return response.text();
}

/**
 * Parse a Prometheus histogram `_count` line for a specific label set.
 * Returns `null` if the series has no samples yet (the label combination
 * may not have been observed in this gateway run).
 *
 * Example: histogramCount(body, "commune_artifact_content_bytes", {type:"save",artifact_type:"markdown"})
 */
function histogramCount(
  body: string,
  metric: string,
  labels: Record<string, string>,
): number | null {
  const labelStr = Object.entries(labels)
    .map(([k, v]) => `${k}="${v}"`)
    .join(",");
  // Match `metric_count{...labels...} value` with labels in any order.
  // We build a lookahead-free regex over each label to tolerate ordering.
  const lines = body
    .split("\n")
    .filter((l) => l.startsWith(`${metric}_count{`));
  for (const line of lines) {
    // Safe over Prometheus text output: lines are short, well-formed, and
    // bounded by the exporter. No catastrophic-backtracking input exists.
    // eslint-disable-next-line security/detect-unsafe-regex
    const match = line.match(/\{([^}]+)\}\s+(\d+(?:\.\d+)?)/);
    if (!match) continue;
    const [, labelBody, count] = match;
    const haveAll = Object.entries(labels).every(([k, v]) =>
      labelBody!.includes(`${k}="${v}"`),
    );
    if (haveAll) return Number(count);
  }
  // Fall through — label set not present yet.
  void labelStr;
  return null;
}

describe("F063 hardening: observability histogram emission", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord };

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    owner = await createTestUser({
      email: "metrics-owner@test.commune.local",
      username: "metrics-owner",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Metrics Test Server",
    });

    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.UPLOAD_ARTIFACTS |
        Permissions.EDIT_ARTIFACTS |
        Permissions.VIEW_ARTIFACTS,
    );

    await client.login(owner.email, owner.password);
  });

  describe("commune_artifact_content_bytes", () => {
    it("histogram family is registered and exposed via /metrics", async () => {
      const body = await scrapeMetrics();
      // Registration sanity — `# TYPE` is emitted even for histograms with
      // zero observations (prom-client always declares the type / help
      // lines, but bucket samples are only emitted after an observe()).
      expect(body).toMatch(/# TYPE commune_artifact_content_bytes histogram/);
      // HELP metadata carries the F063 purpose string so operators can
      // discover what the metric is for.
      expect(body).toMatch(
        /# HELP commune_artifact_content_bytes .*save stage and artifact type/,
      );
    });

    it("increments `_count` for type=create,artifact_type=markdown when a markdown artifact is created", async () => {
      const before = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_content_bytes",
        { type: "create", artifact_type: "markdown" },
      );

      await createArtifactFixture(client, testServer.server.id);

      const after = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_content_bytes",
        { type: "create", artifact_type: "markdown" },
      );

      // Must have advanced by exactly 1 observation.
      expect(after).not.toBeNull();
      expect((after ?? 0) - (before ?? 0)).toBe(1);
    });

    it("increments `_count` for type=save when an artifact's content is updated", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      const before = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_content_bytes",
        { type: "save", artifact_type: "markdown" },
      );

      const saveResponse = await client.put(
        `/api/v1/artifacts/${artifact.id}`,
        {
          content: "# Updated for metrics",
          baseVersion: artifact.updatedAt,
        },
      );
      expect(saveResponse.status).toBe(200);

      const after = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_content_bytes",
        { type: "save", artifact_type: "markdown" },
      );

      expect(after).not.toBeNull();
      expect((after ?? 0) - (before ?? 0)).toBe(1);
    });

    it("does NOT observe on metadata-only saves (noop/title/summary)", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      const before = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_content_bytes",
        { type: "save", artifact_type: "markdown" },
      );

      const titleOnly = await client.put(`/api/v1/artifacts/${artifact.id}`, {
        title: "Renamed",
        baseVersion: artifact.updatedAt,
      });
      expect(titleOnly.status).toBe(200);

      const after = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_content_bytes",
        { type: "save", artifact_type: "markdown" },
      );

      // Metadata-only save must not skew the content-bytes distribution.
      expect(after ?? 0).toBe(before ?? 0);
    });
  });

  describe("commune_artifact_lock_duration_seconds", () => {
    it("histogram family is registered and exposed via /metrics", async () => {
      const body = await scrapeMetrics();
      expect(body).toMatch(
        /# TYPE commune_artifact_lock_duration_seconds histogram/,
      );
      expect(body).toMatch(
        /# HELP commune_artifact_lock_duration_seconds .*hold duration/,
      );
    });

    it("increments `_count` for type=released when a held lock is released", async () => {
      const artifact = await createArtifactFixture(
        client,
        testServer.server.id,
      );

      // Acquire the lock — fresh 60s TTL.
      const acquireResponse = await client.post(
        `/api/v1/artifacts/${artifact.id}/lock`,
        {},
      );
      expect(acquireResponse.status).toBe(200);

      const before = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_lock_duration_seconds",
        { type: "released" },
      );

      // Release the lock — observes duration via the Lua-returned acquiredAt.
      const releaseResponse = await client.delete(
        `/api/v1/artifacts/${artifact.id}/lock`,
      );
      expect(releaseResponse.status).toBe(200);

      const after = histogramCount(
        await scrapeMetrics(),
        "commune_artifact_lock_duration_seconds",
        { type: "released" },
      );

      expect(after).not.toBeNull();
      expect((after ?? 0) - (before ?? 0)).toBe(1);
    });
  });
});
