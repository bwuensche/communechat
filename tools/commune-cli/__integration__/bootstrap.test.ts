// Integration test for `dev bootstrap`.
//
// This suite runs ONLY when COMMUNE_INTEGRATION is set in the environment.
// It requires a live gateway with DEV_BOOTSTRAP_TOKEN configured.
//
// How to run:
//   1. In one terminal:
//        docker-compose up -d
//        DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local pnpm --filter @commune/gateway dev
//   2. In another terminal:
//        COMMUNE_INTEGRATION=1 COMMUNE_DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local \
//          pnpm --filter @commune/cli test:integration
//
// The suite exercises the full bootstrap → send → list → bootstrap-again →
// reset lifecycle and asserts idempotency at each step.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { promises as fs } from "fs";
import path from "path";
import os from "os";

import {
  createTempProfileLocation,
  loadProfile,
  saveProfile,
  type MonorepoProfileLocation,
} from "../src/lib/profile";
import { runBootstrap, E2E_AGENT_EMAIL } from "../src/lib/bootstrap";
import { CliClient } from "../src/lib/client";
import {
  uploadFile,
  downloadFile,
  deleteFile,
  getFileMetadata,
} from "../src/commands/file";

const runIntegration = !!process.env.COMMUNE_INTEGRATION;
const API_URL = process.env.COMMUNE_API_URL ?? "http://localhost:3000";
const DEV_TOKEN =
  process.env.COMMUNE_DEV_BOOTSTRAP_TOKEN ?? "dev-bootstrap-local";

// File upload goes through the gateway's S3 layer (set via S3_ENDPOINT on
// the gateway side). When the S3 service is not running locally the test
// would hang on DNS/connect timeouts and fail with UPLOAD_FAILED — not a
// CLI bug, just missing infra. Probe once so the suite can skip the file
// round-trip cleanly instead of going red.
async function s3Reachable(): Promise<boolean> {
  const endpoint = process.env.S3_ENDPOINT;
  if (!endpoint) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 500);
    await fetch(endpoint, { signal: controller.signal });
    clearTimeout(timer);
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!runIntegration)("dev bootstrap (integration)", () => {
  let loc: MonorepoProfileLocation;
  let s3Up = false;

  beforeAll(async () => {
    loc = await createTempProfileLocation("commune-cli-integration-");
    // Ensure .gitignore file exists so the self-test is happy.
    await fs.writeFile(
      path.join(loc.repoRoot, ".gitignore"),
      ".commune-cli/\n",
    );
    s3Up = await s3Reachable();
  });

  afterAll(async () => {
    await fs.rm(loc.repoRoot, { recursive: true, force: true });
  });

  it("provisions a fresh environment on first run", async () => {
    const result = await runBootstrap({
      devBootstrapToken: DEV_TOKEN,
      apiUrl: API_URL,
      profileName: "dev",
      location: loc,
    });
    expect(result.ok).toBe(true);
    expect(result.userId).toBeTruthy();
    expect(result.serverId).toBeTruthy();
    expect(result.channelId).toBeTruthy();
    expect(result.email).toBe(E2E_AGENT_EMAIL);
    expect(result.defaultsMirrored).toBe(true);

    const profile = await loadProfile("dev", loc);
    expect(profile?.entry.token).toBeTruthy();
    expect(profile?.entry.bootstrapServerId).toBe(result.serverId);
    expect(profile?.entry.defaults).toEqual({
      serverId: result.serverId,
      channelId: result.channelId,
    });
  });

  it("is idempotent: second run reports creation steps skipped", async () => {
    const result = await runBootstrap({
      devBootstrapToken: DEV_TOKEN,
      apiUrl: API_URL,
      profileName: "dev",
      location: loc,
    });
    expect(result.ok).toBe(true);
    // Every creation step (3, 4, 5, 6) should report skipped on re-run.
    // Defaults mirror (7.5) also skips because values already match.
    // Steps 7 (profile write) and 8 (smoke test) are unconditional — they
    // always appear in completedSteps, never in skippedSteps.
    for (const step of [3, 4, 5, 6, 7.5]) {
      expect(result.skippedSteps).toContain(step);
    }
    for (const step of [1, 2, 7, 8]) {
      expect(result.completedSteps).toContain(step);
    }
    expect(result.defaultsMirrored).toBe(false);
  });

  it("can post and list messages in the bootstrap channel", async () => {
    const profile = await loadProfile("dev", loc);
    expect(profile?.entry.token).toBeTruthy();
    expect(profile?.entry.bootstrapChannelId).toBeTruthy();

    const client = new CliClient({
      apiUrl: API_URL,
      token: profile!.entry.token!,
    });

    const sendRes = await client.raw<unknown>(
      `/api/v1/channels/${encodeURIComponent(
        profile!.entry.bootstrapChannelId!,
      )}/messages`,
      {
        method: "POST",
        body: JSON.stringify({ content: "hello from integration test" }),
        headers: { "content-type": "application/json" },
      },
    );
    expect(sendRes.ok).toBe(true);

    const listRes = await client.raw<{ messages: unknown[] }>(
      `/api/v1/channels/${encodeURIComponent(
        profile!.entry.bootstrapChannelId!,
      )}/messages?limit=5`,
    );
    expect(Array.isArray(listRes.data.messages)).toBe(true);
  });

  it("supports the file upload → metadata → download → delete round-trip", async () => {
    if (!s3Up) {
      // S3_ENDPOINT unreachable — local docker-compose doesn't include MinIO.
      // The round-trip still hits the live gateway but the upload goes to the
      // S3 layer; skip cleanly rather than going red on missing infra.
      return;
    }
    const profile = await loadProfile("dev", loc);
    expect(profile?.entry.token).toBeTruthy();
    expect(profile?.entry.bootstrapChannelId).toBeTruthy();

    const client = new CliClient({
      apiUrl: API_URL,
      token: profile!.entry.token!,
    });

    // Create a tiny fixture on disk so uploadFile has something to read.
    const fixtureDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "commune-cli-file-int-"),
    );
    const fixturePath = path.join(fixtureDir, "hello.txt");
    const payload = "hello commune-cli integration";
    await fs.writeFile(fixturePath, payload);

    try {
      // 1. Upload
      const uploaded = await uploadFile(client, {
        channelId: profile!.entry.bootstrapChannelId!,
        path: fixturePath,
      });
      const fileId = uploaded.data.file.id;
      expect(fileId).toBeTruthy();
      expect(uploaded.data.file.filename).toBe("hello.txt");
      expect(uploaded.data.file.size).toBe(Buffer.byteLength(payload));

      // 2. Metadata fetch by ID
      const meta = await getFileMetadata(client, fileId);
      expect(meta.data.file.id).toBe(fileId);

      // 3. Download content to a tmp file and verify bytes round-trip
      const downloadPath = path.join(fixtureDir, "downloaded.txt");
      const downloaded = await downloadFile(client, fileId, downloadPath);
      expect(downloaded.data.size).toBe(Buffer.byteLength(payload));
      const onDisk = await fs.readFile(downloadPath, "utf8");
      expect(onDisk).toBe(payload);

      // 4. Delete and verify metadata now 404s
      const deleted = await deleteFile(client, fileId);
      expect(deleted.data.success).toBe(true);

      await expect(getFileMetadata(client, fileId)).rejects.toMatchObject({
        code: "E_NOT_FOUND",
      });
    } finally {
      await fs.rm(fixtureDir, { recursive: true, force: true });
    }
  });

  it("--no-set-defaults preserves an existing custom default", async () => {
    // Seed a custom channel default that doesn't match the bootstrap IDs,
    // then re-run bootstrap with setDefaults: false. The profile's defaults
    // block must come out untouched and defaultsMirrored must be false.
    await saveProfile(
      "dev",
      { defaults: { serverId: "srv_custom", channelId: "ch_custom" } },
      loc,
    );

    const result = await runBootstrap({
      devBootstrapToken: DEV_TOKEN,
      apiUrl: API_URL,
      profileName: "dev",
      location: loc,
      setDefaults: false,
    });
    expect(result.ok).toBe(true);
    expect(result.defaultsMirrored).toBe(false);
    // 7.5 should not appear in either list when setDefaults is false.
    expect(result.completedSteps).not.toContain(7.5);
    expect(result.skippedSteps).not.toContain(7.5);

    const profile = await loadProfile("dev", loc);
    expect(profile?.entry.defaults).toEqual({
      serverId: "srv_custom",
      channelId: "ch_custom",
    });
  });
});
