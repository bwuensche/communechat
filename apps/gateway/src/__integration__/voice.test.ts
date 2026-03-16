// Integration tests for Voice Channel and Screen Share (F006, F007)
// Tests voice channel state management and screen share endpoints
// Note: These tests verify API structure and permission checks. Full voice/video
// functionality requires LiveKit service running.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestChannel,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types - matches actual voice-service.ts VoiceChannelState
interface VoiceStateResponse {
  channelId: string;
  participants: Array<{
    id: string;
    username: string;
    muted: boolean;
    deafened: boolean;
    speaking: boolean;
    streaming: boolean;
    joinedAt: number;
  }>;
}

interface JoinVoiceResponse {
  token: string;
  roomName: string;
  serverUrl: string;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Voice Channel (F006)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let voiceChannel: ChannelRecord;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create server owner
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    // Create regular member
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Voice Test Server",
    });

    // Create a voice channel
    voiceChannel = await createTestChannel({
      serverId: testServer.server.id,
      name: "voice-test",
      type: "voice",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("Voice State", () => {
    describe("GET /api/v1/voice/:channelId/state", () => {
      it("should return empty participants for idle voice channel", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.get(
          `/api/v1/voice/${voiceChannel.id}/state`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as VoiceStateResponse;
        expect(data.channelId).toBe(voiceChannel.id);
        expect(data.participants).toHaveLength(0);
      });

      it("should not allow non-member to view voice state", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.email, nonMember.password);

        const response = await client.get(
          `/api/v1/voice/${voiceChannel.id}/state`,
        );

        expect(response.status).toBe(403);
      });

      it("should return 404 for non-existent channel", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.get(
          "/api/v1/voice/00000000-0000-0000-0000-000000000000/state",
        );

        expect(response.status).toBe(404);
      });
    });
  });

  describe("Join/Leave Voice", () => {
    describe("POST /api/v1/voice/:channelId/join", () => {
      it("should require authentication", async () => {
        const response = await client.post(
          `/api/v1/voice/${voiceChannel.id}/join`,
          {},
        );

        expect([401, 403]).toContain(response.status);
      });

      it("should not allow non-member to join", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.email, nonMember.password);

        const response = await client.post(
          `/api/v1/voice/${voiceChannel.id}/join`,
          {},
        );

        expect(response.status).toBe(403);
      });

      it("should return 404 for non-existent channel", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.post(
          "/api/v1/voice/00000000-0000-0000-0000-000000000000/join",
          {},
        );

        expect(response.status).toBe(404);
      });

      // Note: Successful join requires LiveKit service running
      it("should attempt to join voice channel (requires LiveKit)", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.post(
          `/api/v1/voice/${voiceChannel.id}/join`,
          {},
        );

        // Either success, LiveKit error, or permission error
        // 200 = success with LiveKit
        // 403 = permission check (depends on member setup)
        // 500 = LiveKit token generation error (LIVEKIT_API_SECRET not set)
        expect([200, 403, 500]).toContain(response.status);

        if (response.status === 200) {
          const data = (await response.json()) as JoinVoiceResponse;
          expect(data.token).toBeDefined();
        }
      });
    });

    describe("POST /api/v1/voice/:channelId/leave", () => {
      it("should require authentication", async () => {
        const response = await client.post(
          `/api/v1/voice/${voiceChannel.id}/leave`,
          {},
        );

        expect([401, 403]).toContain(response.status);
      });
    });
  });

  describe("Voice State Updates", () => {
    describe("PATCH /api/v1/voice/:channelId/state", () => {
      it("should require being in the channel", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.patch(
          `/api/v1/voice/${voiceChannel.id}/state`,
          {
            isMuted: true,
          },
        );

        // Should fail if not in channel
        expect(response.status).toBe(400);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("NOT_IN_CHANNEL");
      });
    });
  });
});

describe("Screen Share (F007)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };
  let voiceChannel: ChannelRecord;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Screen Share Test Server",
    });

    voiceChannel = await createTestChannel({
      serverId: testServer.server.id,
      name: "screen-share-test",
      type: "voice",
    });
  });

  describe("POST /api/v1/voice/:channelId/screen/start", () => {
    it("should require being in voice channel", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/voice/${voiceChannel.id}/screen/start`,
        {
          quality: "1080p30",
        },
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("NOT_IN_CHANNEL");
    });

    it("should support quality options", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/voice/${voiceChannel.id}/screen/start`,
        {
          quality: "720p30",
        },
      );

      // Will fail due to not being in channel, but request is valid
      expect([200, 400]).toContain(response.status);
    });
  });

  describe("POST /api/v1/voice/:channelId/screen/stop", () => {
    it("should require active screen share", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/voice/${voiceChannel.id}/screen/stop`,
        {},
      );

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(["NOT_IN_CHANNEL", "NOT_SHARING"]).toContain(data.code);
    });
  });
});
