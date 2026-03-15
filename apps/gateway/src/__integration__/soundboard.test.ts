// Integration tests for Soundboard (F027)
// Tests sound upload validation, listing, deletion, favorites, play, and permission checks
//
// NOTE: The soundboard service validates audio files using music-metadata, so fake
// audio content will be rejected. Tests that need a valid sound record in the DB
// insert directly via testDb rather than uploading through the API.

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
import {
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  memberServerPermissions,
  roles,
  memberRoles,
  serverSounds,
} from "@commune/db";
import { eq, and, sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface SoundResponse {
  id: string;
  serverId: string;
  name: string;
  filename: string;
  s3Key: string;
  duration: number;
  size: number;
  contentType: string;
  uploaderId: string;
  volume: number;
  playCount: number;
  createdAt: string;
  url: string;
}

interface SoundsListResponse {
  sounds: SoundResponse[];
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
    .values({ userId, serverId, permissions: combined })
    .onConflictDoUpdate({
      target: [
        memberServerPermissions.userId,
        memberServerPermissions.serverId,
      ],
      set: { permissions: combined, computedAt: new Date() },
    });
}

function createMockFile(
  filename: string,
  content: string,
  mimeType: string,
): File {
  const blob = new Blob([content], { type: mimeType });
  return new File([blob], filename, { type: mimeType });
}

/**
 * Upload a sound via raw fetch with FormData (hono/client limitation).
 * Note: This will fail audio validation with fake content -- use for
 * testing validation errors and permission checks only.
 */
async function uploadSound(
  client: TestAuthClient,
  serverId: string,
  name: string,
  filename = "test.mp3",
  content = "fake-audio-data",
  mimeType = "audio/mpeg",
): Promise<Response> {
  const formData = new FormData();
  formData.append("file", createMockFile(filename, content, mimeType));
  formData.append("name", name);

  return fetch(`${SERVER_URL}/api/v1/servers/${serverId}/sounds`, {
    method: "POST",
    body: formData,
    headers: {
      Cookie: client.getCookieHeader(),
      "X-CSRF-Token": client.getCsrfToken() || "",
    },
  });
}

/**
 * Insert a sound record directly into the database, bypassing audio validation.
 * Used for tests that need a valid sound to exist (favorites, play, delete, list).
 */
async function insertTestSound(
  serverId: string,
  uploaderId: string,
  name: string,
): Promise<string> {
  const [record] = await testDb
    .insert(serverSounds)
    .values({
      serverId,
      name,
      filename: `${name.toLowerCase().replace(/\s+/g, "-")}.mp3`,
      s3Key: `sounds/${serverId}/test-${Date.now()}.mp3`,
      duration: 5000, // 5 seconds
      size: 50000,
      contentType: "audio/mpeg",
      uploaderId,
    })
    .returning();

  return record!.id;
}

// ---------- Tests ----------

describe("Soundboard (F027)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    // Workaround: actors table rename
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);

    client.clearAllCookies();

    owner = await createTestUser({
      email: "sbowner@test.commune.local",
      username: "sbowner",
      emailVerified: true,
    });

    member = await createTestUser({
      email: "sbmember@test.commune.local",
      username: "sbmember",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Soundboard Test Server",
    });

    // Add member (gets @everyone role with USE_SOUNDBOARD but no MANAGE_SOUNDBOARD)
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    // Compute permissions for both users
    await computeServerPermissions(owner.user.id, testServer.server.id);
    await computeServerPermissions(member.user.id, testServer.server.id);
  });

  // ============ GET /api/v1/servers/:serverId/sounds ============

  describe("GET /servers/:serverId/sounds", () => {
    it("should return an empty list when no sounds exist", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SoundsListResponse;
      expect(data.sounds).toEqual([]);
    });

    it("should list sounds inserted into the database", async () => {
      await client.login(owner.email, owner.password);

      // Insert a sound record directly
      const soundId = await insertTestSound(
        testServer.server.id,
        owner.user.id,
        "Test Sound",
      );

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SoundsListResponse;
      expect(data.sounds).toHaveLength(1);
      expect(data.sounds[0]!.id).toBe(soundId);
      expect(data.sounds[0]!.name).toBe("Test Sound");
      expect(data.sounds[0]!.uploaderId).toBe(owner.user.id);
      expect(data.sounds[0]!.url).toBeDefined();
    });

    it("should require authentication", async () => {
      // No login
      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      expect(response.status).toBe(401);
    });

    it("should allow members with USE_SOUNDBOARD to list sounds", async () => {
      await client.login(member.email, member.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SoundsListResponse;
      expect(data.sounds).toEqual([]);
    });
  });

  // ============ POST /api/v1/servers/:serverId/sounds ============

  describe("POST /servers/:serverId/sounds (upload)", () => {
    it("should reject invalid audio data", async () => {
      await client.login(owner.email, owner.password);

      const response = await uploadSound(
        client,
        testServer.server.id,
        "My Sound",
      );
      // Fake audio content fails music-metadata parsing
      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_AUDIO");
    });

    it("should reject member without MANAGE_SOUNDBOARD", async () => {
      await client.login(member.email, member.password);

      const response = await uploadSound(
        client,
        testServer.server.id,
        "Blocked Sound",
      );
      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("PERMISSION_DENIED");
    });

    it("should require authentication", async () => {
      const response = await uploadSound(
        client,
        testServer.server.id,
        "No Auth Sound",
      );
      expect(response.status).toBe(403);
    });

    it("should reject upload without a file", async () => {
      await client.login(owner.email, owner.password);

      const formData = new FormData();
      formData.append("name", "No File Sound");

      const response = await fetch(
        `${SERVER_URL}/api/v1/servers/${testServer.server.id}/sounds`,
        {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        },
      );
      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_INPUT");
    });

    it("should reject upload without a name", async () => {
      await client.login(owner.email, owner.password);

      const formData = new FormData();
      formData.append(
        "file",
        createMockFile("test.mp3", "fake-audio", "audio/mpeg"),
      );

      const response = await fetch(
        `${SERVER_URL}/api/v1/servers/${testServer.server.id}/sounds`,
        {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        },
      );
      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_INPUT");
    });
  });

  // ============ DELETE /api/v1/sounds/:soundId ============

  describe("DELETE /sounds/:soundId", () => {
    let soundId: string;

    beforeEach(async () => {
      // Insert a sound record directly (bypasses audio validation)
      soundId = await insertTestSound(
        testServer.server.id,
        owner.user.id,
        "Delete Me",
      );
      await client.login(owner.email, owner.password);
    });

    it("should allow owner (admin) to delete a sound", async () => {
      const response = await client.delete(`/api/v1/sounds/${soundId}`);
      expect(response.status).toBe(200);

      // Verify it's gone
      const listRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      const list = (await listRes.json()) as SoundsListResponse;
      expect(list.sounds).toHaveLength(0);
    });

    it("should reject member without MANAGE_SOUNDBOARD who is not the uploader", async () => {
      client.clearAllCookies();
      await client.login(member.email, member.password);

      const response = await client.delete(`/api/v1/sounds/${soundId}`);
      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("PERMISSION_DENIED");
    });

    it("should return 404 for non-existent sound", async () => {
      const fakeId = "00000000-0000-0000-0000-000000000000";
      const response = await client.delete(`/api/v1/sounds/${fakeId}`);
      expect(response.status).toBe(404);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("SOUND_NOT_FOUND");
    });
  });

  // ============ POST /api/v1/sounds/:soundId/favorite ============

  describe("POST /sounds/:soundId/favorite", () => {
    let soundId: string;

    beforeEach(async () => {
      soundId = await insertTestSound(
        testServer.server.id,
        owner.user.id,
        "Fav Sound",
      );
      await client.login(owner.email, owner.password);
    });

    it("should add a sound to favorites", async () => {
      const response = await client.post(
        `/api/v1/sounds/${soundId}/favorite`,
        {},
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as { success: boolean };
      expect(data.success).toBe(true);
    });

    it("should be idempotent - adding same favorite twice succeeds", async () => {
      await client.post(`/api/v1/sounds/${soundId}/favorite`, {});
      const second = await client.post(
        `/api/v1/sounds/${soundId}/favorite`,
        {},
      );
      expect(second.status).toBe(200);
    });

    it("should allow member with USE_SOUNDBOARD to add favorite", async () => {
      client.clearAllCookies();
      await client.login(member.email, member.password);

      const response = await client.post(
        `/api/v1/sounds/${soundId}/favorite`,
        {},
      );
      expect(response.status).toBe(200);
    });

    it("should return 404 for non-existent sound", async () => {
      const fakeId = "00000000-0000-0000-0000-000000000000";
      const response = await client.post(
        `/api/v1/sounds/${fakeId}/favorite`,
        {},
      );
      expect(response.status).toBe(404);
    });

    it("should show favorited sound in favorites list", async () => {
      await client.post(`/api/v1/sounds/${soundId}/favorite`, {});

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds/favorites`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as { favoriteIds: string[] };
      expect(data.favoriteIds).toContain(soundId);
    });
  });

  // ============ DELETE /api/v1/sounds/:soundId/favorite ============

  describe("DELETE /sounds/:soundId/favorite", () => {
    let soundId: string;

    beforeEach(async () => {
      soundId = await insertTestSound(
        testServer.server.id,
        owner.user.id,
        "Unfav Sound",
      );
      await client.login(owner.email, owner.password);

      // Add it to favorites first
      await client.post(`/api/v1/sounds/${soundId}/favorite`, {});
    });

    it("should remove a sound from favorites", async () => {
      const response = await client.delete(
        `/api/v1/sounds/${soundId}/favorite`,
      );
      expect(response.status).toBe(200);

      // Verify it's gone from favorites
      const favRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds/favorites`,
      );
      const favData = (await favRes.json()) as { favoriteIds: string[] };
      expect(favData.favoriteIds).not.toContain(soundId);
    });

    it("should be idempotent - removing non-favorited sound succeeds", async () => {
      // Remove first
      await client.delete(`/api/v1/sounds/${soundId}/favorite`);
      // Remove again
      const response = await client.delete(
        `/api/v1/sounds/${soundId}/favorite`,
      );
      expect(response.status).toBe(200);
    });
  });

  // ============ POST /api/v1/sounds/:soundId/play ============

  describe("POST /sounds/:soundId/play", () => {
    let soundId: string;

    beforeEach(async () => {
      soundId = await insertTestSound(
        testServer.server.id,
        owner.user.id,
        "Play Sound",
      );
      await client.login(owner.email, owner.password);
    });

    it("should record a playback", async () => {
      const response = await client.post(`/api/v1/sounds/${soundId}/play`, {});
      expect(response.status).toBe(200);

      const data = (await response.json()) as { success: boolean };
      expect(data.success).toBe(true);
    });

    it("should increment play count", async () => {
      // Play twice
      await client.post(`/api/v1/sounds/${soundId}/play`, {});
      await client.post(`/api/v1/sounds/${soundId}/play`, {});

      // Check the sound list for updated play count
      const listRes = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      const list = (await listRes.json()) as SoundsListResponse;
      const sound = list.sounds.find((s) => s.id === soundId);
      expect(sound).toBeDefined();
      expect(sound!.playCount).toBe(2);
    });

    it("should allow member with USE_SOUNDBOARD to play", async () => {
      client.clearAllCookies();
      await client.login(member.email, member.password);

      const response = await client.post(`/api/v1/sounds/${soundId}/play`, {});
      expect(response.status).toBe(200);
    });

    it("should return 404 for non-existent sound", async () => {
      const fakeId = "00000000-0000-0000-0000-000000000000";
      const response = await client.post(`/api/v1/sounds/${fakeId}/play`, {});
      expect(response.status).toBe(404);
    });

    it("should require authentication", async () => {
      client.clearAllCookies();

      const response = await client.post(`/api/v1/sounds/${soundId}/play`, {});
      expect(response.status).toBe(403);
    });
  });

  // ============ Permission edge cases ============

  describe("Permission checks", () => {
    it("should reject non-member from listing sounds", async () => {
      const outsider = await createTestUser({
        email: "sboutsider@test.commune.local",
        username: "sboutsider",
        emailVerified: true,
      });

      client.clearAllCookies();
      await client.login(outsider.email, outsider.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/sounds`,
      );
      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_MEMBER");
    });

    it("should reject non-member from uploading sounds", async () => {
      const outsider = await createTestUser({
        email: "sboutsider2@test.commune.local",
        username: "sboutsider2",
        emailVerified: true,
      });

      client.clearAllCookies();
      await client.login(outsider.email, outsider.password);

      const response = await uploadSound(
        client,
        testServer.server.id,
        "Outsider Sound",
      );
      expect(response.status).toBe(403);
    });
  });
});
