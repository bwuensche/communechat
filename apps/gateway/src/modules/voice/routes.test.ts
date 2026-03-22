// Voice routes tests (F006, F007)
// Tests for REST API endpoints including screen share

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { voiceRoutes } from "./routes";

// Mock dependencies
vi.mock("@commune/db", () => ({
  db: {
    query: {
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  users: {},
  actors: {},
  eq: vi.fn(),
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(),
}));

vi.mock("./service", () => ({
  joinVoiceChannel: vi.fn(),
  leaveVoiceChannel: vi.fn(),
  getVoiceChannelState: vi.fn(),
  updateVoiceState: vi.fn(),
  startScreenShare: vi.fn(),
  stopScreenShare: vi.fn(),
}));

vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

import { db } from "@commune/db";
import * as voiceService from "./service";

describe("Voice Routes", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", voiceRoutes);
  });

  describe("POST /api/v1/voice/:channelId/join", () => {
    it("should return 404 when user not found", async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      const response = await app.request("/api/v1/voice/channel1/join", {
        method: "POST",
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("NOT_FOUND");
    });

    it("should join voice channel successfully", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "test-user-id",
        username: "testuser",
        displayName: "Test User",
      });
      vi.mocked(voiceService.joinVoiceChannel).mockResolvedValue({
        ok: true,
        value: {
          token: "livekit-token",
          url: "wss://livekit.example.com",
          participants: [],
        },
      });

      const response = await app.request("/api/v1/voice/channel1/join", {
        method: "POST",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { token: string; url: string };
      expect(body.token).toBe("livekit-token");
      expect(body.url).toBe("wss://livekit.example.com");
    });

    it("should return 403 when user lacks permission", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "test-user-id",
        username: "testuser",
        displayName: "Test User",
      });
      vi.mocked(voiceService.joinVoiceChannel).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "User lacks permission" },
      });

      const response = await app.request("/api/v1/voice/channel1/join", {
        method: "POST",
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("PERMISSION_DENIED");
    });

    it("should return 404 when channel not found", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "test-user-id",
        username: "testuser",
        displayName: "Test User",
      });
      vi.mocked(voiceService.joinVoiceChannel).mockResolvedValue({
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      });

      const response = await app.request("/api/v1/voice/channel1/join", {
        method: "POST",
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("CHANNEL_NOT_FOUND");
    });
  });

  describe("POST /api/v1/voice/:channelId/leave", () => {
    it("should leave voice channel successfully", async () => {
      vi.mocked(voiceService.leaveVoiceChannel).mockResolvedValue({
        ok: true,
        value: undefined,
      });

      const response = await app.request("/api/v1/voice/channel1/leave", {
        method: "POST",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { success: boolean };
      expect(body.success).toBe(true);
    });

    it("should return 400 when leave fails", async () => {
      vi.mocked(voiceService.leaveVoiceChannel).mockResolvedValue({
        ok: false,
        error: { code: "NOT_IN_CHANNEL", message: "User not in channel" },
      });

      const response = await app.request("/api/v1/voice/channel1/leave", {
        method: "POST",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("NOT_IN_CHANNEL");
    });
  });

  describe("GET /api/v1/voice/:channelId/state", () => {
    it("should return voice channel state", async () => {
      vi.mocked(voiceService.getVoiceChannelState).mockResolvedValue({
        ok: true,
        value: {
          channelId: "channel1",
          participants: [
            {
              userId: "user1",
              username: "User One",
              muted: false,
              deafened: false,
              streaming: false,
              speaking: false,
              joinedAt: 1000,
            },
          ],
        },
      });

      const response = await app.request("/api/v1/voice/channel1/state", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        channelId: string;
        participants: unknown[];
      };
      expect(body.channelId).toBe("channel1");
      expect(body.participants).toHaveLength(1);
    });

    it("should return 404 when channel not found", async () => {
      vi.mocked(voiceService.getVoiceChannelState).mockResolvedValue({
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      });

      const response = await app.request("/api/v1/voice/channel1/state", {
        method: "GET",
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("CHANNEL_NOT_FOUND");
    });

    it("should return 403 when permission denied", async () => {
      vi.mocked(voiceService.getVoiceChannelState).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Permission denied" },
      });

      const response = await app.request("/api/v1/voice/channel1/state", {
        method: "GET",
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("PERMISSION_DENIED");
    });
  });

  // ============================================================================
  // Screen Share Route Tests (F007)
  // ============================================================================

  describe("POST /api/v1/voice/:channelId/screen/start", () => {
    it("should start screen share successfully", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: true,
        value: { effectiveQuality: "1080p30" as const },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quality: "1080p30" }),
        },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        success: boolean;
        effectiveQuality: string;
      };
      expect(body.success).toBe(true);
      expect(body.effectiveQuality).toBe("1080p30");
      expect(voiceService.startScreenShare).toHaveBeenCalledWith(
        "channel1",
        "test-user-id",
        "1080p30",
      );
    });

    it("should use default quality when not specified", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: true,
        value: { effectiveQuality: "1080p30" as const },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
        },
      );

      expect(response.status).toBe(200);
      expect(voiceService.startScreenShare).toHaveBeenCalledWith(
        "channel1",
        "test-user-id",
        "1080p30",
      );
    });

    it("should accept all valid quality options", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: true,
        value: { effectiveQuality: "1080p30" as const },
      });

      const qualities = ["720p30", "1080p30", "1080p60", "1440p30", "1440p60"];

      for (const quality of qualities) {
        vi.clearAllMocks();
        await app.request("/api/v1/voice/channel1/screen/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quality }),
        });
        expect(voiceService.startScreenShare).toHaveBeenCalledWith(
          "channel1",
          "test-user-id",
          quality,
        );
      }
    });

    it("should reject invalid quality with 400", async () => {
      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quality: "invalid-quality" }),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should use default quality when not specified", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: true,
        value: { effectiveQuality: "1080p30" as const },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      expect(response.status).toBe(200);
      expect(voiceService.startScreenShare).toHaveBeenCalledWith(
        "channel1",
        "test-user-id",
        "1080p30",
      );
    });

    it("should return 403 when permission denied", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "User lacks SPEAK permission",
        },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
        },
      );

      expect(response.status).toBe(403);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("PERMISSION_DENIED");
    });

    it("should return 404 when channel not found", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
        },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("CHANNEL_NOT_FOUND");
    });

    it("should return 409 when another user is already sharing", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: false,
        error: {
          code: "ALREADY_SHARING",
          message: "Another user is already sharing",
        },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
        },
      );

      expect(response.status).toBe(409);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("ALREADY_SHARING");
    });

    it("should return 400 when user not in channel", async () => {
      vi.mocked(voiceService.startScreenShare).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_IN_CHANNEL",
          message: "User must be in voice channel",
        },
      });

      const response = await app.request(
        "/api/v1/voice/channel1/screen/start",
        {
          method: "POST",
        },
      );

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("NOT_IN_CHANNEL");
    });
  });

  describe("POST /api/v1/voice/:channelId/screen/stop", () => {
    it("should stop screen share successfully", async () => {
      vi.mocked(voiceService.stopScreenShare).mockResolvedValue({
        ok: true,
        value: undefined,
      });

      const response = await app.request("/api/v1/voice/channel1/screen/stop", {
        method: "POST",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { success: boolean };
      expect(body.success).toBe(true);
      expect(voiceService.stopScreenShare).toHaveBeenCalledWith(
        "channel1",
        "test-user-id",
      );
    });

    it("should return 404 when channel not found", async () => {
      vi.mocked(voiceService.stopScreenShare).mockResolvedValue({
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      });

      const response = await app.request("/api/v1/voice/channel1/screen/stop", {
        method: "POST",
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("CHANNEL_NOT_FOUND");
    });

    it("should return 400 when user is not sharing", async () => {
      vi.mocked(voiceService.stopScreenShare).mockResolvedValue({
        ok: false,
        error: { code: "NOT_SHARING", message: "User is not sharing" },
      });

      const response = await app.request("/api/v1/voice/channel1/screen/stop", {
        method: "POST",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("NOT_SHARING");
    });

    it("should return 400 when user not in channel", async () => {
      vi.mocked(voiceService.stopScreenShare).mockResolvedValue({
        ok: false,
        error: { code: "NOT_IN_CHANNEL", message: "User not in channel" },
      });

      const response = await app.request("/api/v1/voice/channel1/screen/stop", {
        method: "POST",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("NOT_IN_CHANNEL");
    });
  });
});
