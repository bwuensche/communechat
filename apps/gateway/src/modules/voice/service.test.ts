// Voice service tests (F006)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as voiceService from "./service";
import { db } from "@commune/db";
import { getRedis } from "@commune/utils/redis";
import { Permissions } from "@commune/types";
import * as permissions from "../../platform/permissions";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      members: {
        findFirst: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
    },
  },
  channels: {
    id: "id",
    serverId: "serverId",
    type: "type",
  },
}));

// Mock Redis
vi.mock("@commune/utils/redis", () => ({
  getRedis: vi.fn(),
}));

// Mock pubsub
vi.mock("../../platform/pubsub", () => ({
  publishVoiceEvent: vi.fn().mockResolvedValue(undefined),
}));

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  getChannelPermissions: vi.fn(),
  hasPermission: vi.fn(),
}));

// Mock fetch for media service calls
global.fetch = vi.fn() as any;

describe("Voice Service", () => {
  const mockRedis = {
    hgetall: vi.fn(),
    hget: vi.fn(),
    hset: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    expire: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (getRedis as any).mockReturnValue(mockRedis);
  });

  describe("getParticipants", () => {
    it("should return empty array when no participants", async () => {
      mockRedis.hgetall.mockResolvedValue({});

      const participants = await voiceService.getParticipants("channel1");

      expect(participants).toEqual([]);
      expect(mockRedis.hgetall).toHaveBeenCalledWith(
        "voice:channel1:participants",
      );
    });

    it("should return participants sorted by join time", async () => {
      mockRedis.hgetall.mockResolvedValue({
        user1: JSON.stringify({
          userId: "user1",
          username: "User One",
          muted: false,
          deafened: false,
          streaming: false,
          speaking: false,
          joinedAt: 2000,
        }),
        user2: JSON.stringify({
          userId: "user2",
          username: "User Two",
          muted: true,
          deafened: false,
          streaming: false,
          speaking: false,
          joinedAt: 1000,
        }),
      });

      const participants = await voiceService.getParticipants("channel1");

      expect(participants).toHaveLength(2);
      expect(participants[0]?.userId).toBe("user2"); // Earlier joinedAt
      expect(participants[1]?.userId).toBe("user1");
    });

    it("should skip malformed entries", async () => {
      mockRedis.hgetall.mockResolvedValue({
        user1: JSON.stringify({
          userId: "user1",
          username: "User One",
          muted: false,
          deafened: false,
          streaming: false,
          speaking: false,
          joinedAt: 1000,
        }),
        user2: "invalid json",
      });

      const participants = await voiceService.getParticipants("channel1");

      expect(participants).toHaveLength(1);
      expect(participants[0]?.userId).toBe("user1");
    });
  });

  describe("getUserCurrentChannel", () => {
    it("should return channel ID when user is in a channel", async () => {
      mockRedis.get.mockResolvedValue("channel1");

      const channelId = await voiceService.getUserCurrentChannel("user1");

      expect(channelId).toBe("channel1");
      expect(mockRedis.get).toHaveBeenCalledWith("voice:user:user1:channel");
    });

    it("should return null when user is not in any channel", async () => {
      mockRedis.get.mockResolvedValue(null);

      const channelId = await voiceService.getUserCurrentChannel("user1");

      expect(channelId).toBeNull();
    });
  });

  describe("joinVoiceChannel", () => {
    it("should return error when channel not found", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await voiceService.joinVoiceChannel(
        "channel1",
        "user1",
        "TestUser",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return error when channel is not a voice channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "text",
      });

      const result = await voiceService.joinVoiceChannel(
        "channel1",
        "user1",
        "TestUser",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_VOICE_CHANNEL");
      }
    });
  });

  describe("leaveVoiceChannel", () => {
    it("should clean up user state on leave", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const result = await voiceService.leaveVoiceChannel("channel1", "user1");

      expect(result.ok).toBe(true);
      expect(mockRedis.del).toHaveBeenCalledWith("voice:user:user1:channel");
    });

    it("should still clean up even if media service fails", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });

      (global.fetch as any).mockRejectedValue(new Error("Network error"));

      const result = await voiceService.leaveVoiceChannel("channel1", "user1");

      expect(result.ok).toBe(true);
      expect(mockRedis.del).toHaveBeenCalledWith("voice:user:user1:channel");
    });
  });

  describe("getVoiceChannelState", () => {
    it("should return error when channel not found", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await voiceService.getVoiceChannelState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return error when channel is not a voice channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "text",
      });

      const result = await voiceService.getVoiceChannelState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_VOICE_CHANNEL");
      }
    });

    it("should return empty participants when media service unavailable", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });

      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockRejectedValue(new Error("Network error"));

      const result = await voiceService.getVoiceChannelState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.participants).toEqual([]);
      }
    });
  });

  describe("updateVoiceState", () => {
    it("should return error when user is not in the channel", async () => {
      mockRedis.get.mockResolvedValue("other-channel");

      const result = await voiceService.updateVoiceState("channel1", "user1", {
        muted: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_IN_CHANNEL");
      }
    });

    it("should return error when channel not found", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await voiceService.updateVoiceState("channel1", "user1", {
        muted: true,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should update muted state", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });
      mockRedis.hget.mockResolvedValue(
        JSON.stringify({
          userId: "user1",
          username: "TestUser",
          muted: false,
          deafened: false,
          streaming: false,
          speaking: false,
          joinedAt: 1000,
        }),
      );

      const result = await voiceService.updateVoiceState("channel1", "user1", {
        muted: true,
      });

      expect(result.ok).toBe(true);
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "voice:channel1:participants",
        "user1",
        expect.stringContaining('"muted":true'),
      );
      expect(mockRedis.expire).toHaveBeenCalledWith(
        "voice:channel1:participants",
        3600,
      );
    });

    it("should update deafened state", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });
      mockRedis.hget.mockResolvedValue(
        JSON.stringify({
          userId: "user1",
          username: "TestUser",
          muted: false,
          deafened: false,
          streaming: false,
          speaking: false,
          joinedAt: 1000,
        }),
      );

      const result = await voiceService.updateVoiceState("channel1", "user1", {
        deafened: true,
      });

      expect(result.ok).toBe(true);
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "voice:channel1:participants",
        "user1",
        expect.stringContaining('"deafened":true'),
      );
      expect(mockRedis.expire).toHaveBeenCalledWith(
        "voice:channel1:participants",
        3600,
      );
    });
  });

  describe("removeUserFromAllVoiceChannels", () => {
    it("should leave current channel when user is connected", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });
      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      await voiceService.removeUserFromAllVoiceChannels("user1");

      expect(mockRedis.del).toHaveBeenCalledWith("voice:user:user1:channel");
    });

    it("should do nothing when user is not connected", async () => {
      mockRedis.get.mockResolvedValue(null);

      await voiceService.removeUserFromAllVoiceChannels("user1");

      expect(mockRedis.del).not.toHaveBeenCalled();
    });
  });

  // Screen Share Tests (F007)
  describe("startScreenShare", () => {
    it("should return error when user is not in the channel", async () => {
      mockRedis.get.mockResolvedValue("other-channel");

      const result = await voiceService.startScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_IN_CHANNEL");
      }
    });

    it("should return error when channel not found", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await voiceService.startScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return error when user lacks SPEAK permission", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });
      vi.mocked(permissions.hasPermission).mockReturnValue(false);

      const result = await voiceService.startScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return error when another user is already sharing", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.SPEAK,
      });
      vi.mocked(permissions.hasPermission).mockReturnValue(true);

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 409,
        text: () => Promise.resolve("Another user is already sharing"),
      });

      const result = await voiceService.startScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ALREADY_SHARING");
      }
    });

    it("should start screen share successfully", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.SPEAK,
      });
      vi.mocked(permissions.hasPermission).mockReturnValue(true);

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const result = await voiceService.startScreenShare("channel1", "user1");

      expect(result.ok).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/rooms/channel1/screen/start"),
        expect.objectContaining({
          method: "POST",
        }),
      );
    });
  });

  describe("stopScreenShare", () => {
    it("should return error when user is not in the channel", async () => {
      mockRedis.get.mockResolvedValue("other-channel");

      const result = await voiceService.stopScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_IN_CHANNEL");
      }
    });

    it("should return error when channel not found", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await voiceService.stopScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return error when user is not sharing", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
        text: () => Promise.resolve("User is not sharing"),
      });

      const result = await voiceService.stopScreenShare("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_SHARING");
      }
    });

    it("should stop screen share successfully", async () => {
      mockRedis.get.mockResolvedValue("channel1");
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        type: "voice",
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const result = await voiceService.stopScreenShare("channel1", "user1");

      expect(result.ok).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/rooms/channel1/screen/stop"),
        expect.objectContaining({
          method: "POST",
        }),
      );
    });
  });
});
