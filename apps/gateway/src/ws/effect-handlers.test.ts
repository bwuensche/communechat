// Effect handlers tests (F028)

import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleEffectTrigger } from "./effect-handlers";
import type { EffectTriggerPayload } from "./effect-handlers";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    query: {
      channels: {
        findFirst: vi.fn(),
      },
    },
  },
  channels: {},
}));

// Mock permissions
vi.mock("../platform/permissions", () => ({
  checkUseVisualEffectsPermission: vi.fn(),
}));

// Mock Redis
vi.mock("../platform/redis", () => ({
  redis: {
    exists: vi.fn(),
    set: vi.fn(),
  },
}));

// Mock connection manager
vi.mock("./connection-manager", () => ({
  broadcastToChannel: vi.fn(),
}));

import { db } from "@commune/db";
import { checkUseVisualEffectsPermission } from "../platform/permissions";
import { redis } from "../platform/redis";
import { broadcastToChannel } from "./connection-manager";

describe("handleEffectTrigger", () => {
  const mockUserId = "user-123";
  const mockUsername = "TestUser";
  const mockChannelId = "channel-456";
  const mockServerId = "server-789";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("validation", () => {
    it("should return error for missing channelId", async () => {
      const payload = {
        type: "effect:trigger",
        channelId: "",
        effectType: "fireworks",
      } as EffectTriggerPayload;

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("error");
      if (result.type === "error") {
        expect(result.code).toBe("INVALID_PAYLOAD");
        expect(result.message).toContain("Missing");
      }
    });

    it("should return error for missing effectType", async () => {
      const payload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "" as any,
      } as EffectTriggerPayload;

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("error");
      if (result.type === "error") {
        expect(result.code).toBe("INVALID_PAYLOAD");
      }
    });
  });

  describe("channel lookup", () => {
    it("should return error if channel not found", async () => {
      vi.mocked(db.query.channels.findFirst).mockResolvedValue(undefined);

      const payload: EffectTriggerPayload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "fireworks",
      };

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("error");
      if (result.type === "error") {
        expect(result.code).toBe("CHANNEL_NOT_FOUND");
      }
    });
  });

  describe("permissions", () => {
    it("should return error if user lacks permission", async () => {
      vi.mocked(db.query.channels.findFirst).mockResolvedValue({
        id: mockChannelId,
        serverId: mockServerId,
        name: "general",
        type: "text",
        position: 0,
        createdAt: new Date(),
        categoryId: null,
        topic: null,
      });

      vi.mocked(checkUseVisualEffectsPermission).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission",
        },
      });

      const payload: EffectTriggerPayload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "hearts",
      };

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("error");
      if (result.type === "error") {
        expect(result.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("rate limiting", () => {
    it("should return error if user is rate limited", async () => {
      vi.mocked(db.query.channels.findFirst).mockResolvedValue({
        id: mockChannelId,
        serverId: mockServerId,
        name: "general",
        type: "text",
        position: 0,
        createdAt: new Date(),
        categoryId: null,
        topic: null,
      });

      vi.mocked(checkUseVisualEffectsPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      // User is rate limited
      vi.mocked(redis.exists).mockResolvedValue(1);

      const payload: EffectTriggerPayload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "confetti",
      };

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("error");
      if (result.type === "error") {
        expect(result.code).toBe("RATE_LIMITED");
        expect(result.message).toContain("wait");
      }
    });
  });

  describe("successful trigger", () => {
    beforeEach(() => {
      vi.mocked(db.query.channels.findFirst).mockResolvedValue({
        id: mockChannelId,
        serverId: mockServerId,
        name: "general",
        type: "text",
        position: 0,
        createdAt: new Date(),
        categoryId: null,
        topic: null,
      });

      vi.mocked(checkUseVisualEffectsPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      // User is not rate limited
      vi.mocked(redis.exists).mockResolvedValue(0);
      vi.mocked(redis.set).mockResolvedValue("OK");
    });

    it("should broadcast effect to channel", async () => {
      const payload: EffectTriggerPayload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "fireworks",
      };

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("effect:triggered");
      expect(broadcastToChannel).toHaveBeenCalledWith(
        mockChannelId,
        mockServerId,
        expect.objectContaining({
          type: "effect:triggered",
          effect: expect.objectContaining({
            type: "fireworks",
            channelId: mockChannelId,
            serverId: mockServerId,
          }),
        }),
      );
    });

    it("should set rate limit after successful trigger", async () => {
      const payload: EffectTriggerPayload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "hearts",
      };

      await handleEffectTrigger(mockUserId, mockUsername, payload);

      expect(redis.set).toHaveBeenCalledWith(
        expect.stringContaining(mockUserId),
        "1",
        "PX",
        5000,
      );
    });

    it("should return effect with correct structure", async () => {
      const payload: EffectTriggerPayload = {
        type: "effect:trigger",
        channelId: mockChannelId,
        effectType: "thumbsUp",
      };

      const result = await handleEffectTrigger(
        mockUserId,
        mockUsername,
        payload,
      );

      expect(result.type).toBe("effect:triggered");
      if (result.type === "effect:triggered") {
        expect(result.effect).toMatchObject({
          type: "thumbsUp",
          channelId: mockChannelId,
          serverId: mockServerId,
          triggeredBy: {
            userId: mockUserId,
            username: mockUsername,
          },
          duration: 3000, // thumbsUp duration
        });
        expect(result.effect.id).toMatch(/^effect_\d+_[a-z0-9]+$/);
        expect(result.effect.startedAt).toBeDefined();
      }
    });

    it("should use correct duration for each effect type", async () => {
      const effectDurations = {
        fireworks: 4000,
        hearts: 3000,
        thumbsUp: 3000,
        confetti: 4000,
        spaghettiMonster: 5000,
        sparkles: 3000,
      };

      for (const [effectType, expectedDuration] of Object.entries(
        effectDurations,
      )) {
        const payload: EffectTriggerPayload = {
          type: "effect:trigger",
          channelId: mockChannelId,
          effectType: effectType as any,
        };

        const result = await handleEffectTrigger(
          mockUserId,
          mockUsername,
          payload,
        );

        expect(result.type).toBe("effect:triggered");
        if (result.type === "effect:triggered") {
          expect(result.effect.duration).toBe(expectedDuration);
        }
      }
    });
  });
});
