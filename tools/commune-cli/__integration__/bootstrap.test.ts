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
  type ProfileLocation,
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

describe.skipIf(!runIntegration)("dev bootstrap (integration)", () => {
  let loc: ProfileLocation;

  beforeAll(async () => {
    loc = await createTempProfileLocation("commune-cli-integration-");
    // Ensure .gitignore file exists so the self-test is happy.
    await fs.writeFile(
      path.join(loc.repoRoot, ".gitignore"),
      ".commune-cli/\n",
    );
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

    const profile = await loadProfile("dev", loc);
    expect(profile?.entry.token).toBeTruthy();
    expect(profile?.entry.bootstrapServerId).toBe(result.serverId);
  });

  it("is idempotent: second run reports all steps skipped", async () => {
    const result = await runBootstrap({
      devBootstrapToken: DEV_TOKEN,
      apiUrl: API_URL,
      profileName: "dev",
      location: loc,
    });
    expect(result.ok).toBe(true);
    // Core resource-creation steps (3, 4, 6, 7, 8) should all be skipped.
    for (const step of [3, 4, 6, 7, 8]) {
      expect(result.skippedSteps).toContain(step);
    }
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

    const listRes = await client.raw<unknown[]>(
      `/api/v1/channels/${encodeURIComponent(
        profile!.entry.bootstrapChannelId!,
      )}/messages?limit=5`,
    );
    expect(Array.isArray(listRes.data)).toBe(true);
  });

  it("supports the file upload → metadata → download → delete round-trip", async () => {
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
});
