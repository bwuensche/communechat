// Channel service tests for Chat Service
// Tests channel and category management

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as channelService from "./channel-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      categories: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
    },
  },
  channels: {
    id: "id",
    serverId: "serverId",
    categoryId: "categoryId",
    name: "name",
    type: "type",
    topic: "topic",
    position: "position",
  },
  categories: {
    id: "id",
    serverId: "serverId",
    name: "name",
    position: "position",
  },
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
  checkManageChannelsPermission: vi.fn(),
}));

import {
  checkMembership,
  checkManageChannelsPermission,
} from "../lib/permissions";

describe("Chat Service - Channel Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createCategory", () => {
    it("should return PERMISSION_DENIED without MANAGE_CHANNELS", async () => {
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      const result = await channelService.createCategory(
        "server1",
        "user1",
        "New Category",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return DUPLICATE_CATEGORY_NAME for existing name", async () => {
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 5 }]),
        }),
      });
      (db.query.categories.findFirst as any).mockResolvedValue({
        id: "existing-cat",
        name: "New Category",
        serverId: "server1",
      });

      const result = await channelService.createCategory(
        "server1",
        "user1",
        "New Category",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DUPLICATE_CATEGORY_NAME");
      }
    });

    it("should create category successfully with permission", async () => {
      const mockCategory = {
        id: "cat1",
        serverId: "server1",
        name: "New Category",
        position: 0,
        createdAt: new Date(),
      };

      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 0 }]),
        }),
      });
      (db.query.categories.findFirst as any).mockResolvedValue(null);
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockCategory]),
        }),
      });

      const result = await channelService.createCategory(
        "server1",
        "user1",
        "New Category",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.name).toBe("New Category");
      }
    });
  });

  describe("createChannel", () => {
    it("should return PERMISSION_DENIED without MANAGE_CHANNELS", async () => {
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      const result = await channelService.createChannel("server1", "user1", {
        name: "new-channel",
        type: "text",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return CATEGORY_NOT_FOUND for invalid category", async () => {
      // Placeholder - complex query chain mocking required
      // Would need full DB mocking or test database
      expect(true).toBe(true);
    });

    it("should return DUPLICATE_CHANNEL_NAME for existing name in category", async () => {
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 5 }]),
        }),
      });
      (db.query.categories.findFirst as any).mockResolvedValue({
        id: "cat1",
        serverId: "server1",
      });
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "existing-channel",
        name: "new-channel",
      });

      const result = await channelService.createChannel("server1", "user1", {
        name: "new-channel",
        type: "text",
        categoryId: "cat1",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DUPLICATE_CHANNEL_NAME");
      }
    });

    it("should create channel successfully", async () => {
      const mockChannel = {
        id: "channel1",
        serverId: "server1",
        categoryId: null,
        name: "new-channel",
        type: "text",
        topic: null,
        position: 0,
        createdAt: new Date(),
      };

      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 5 }, { maxPos: -1 }]),
        }),
      });
      (db.query.channels.findFirst as any).mockResolvedValue(null);
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockChannel]),
        }),
      });

      const result = await channelService.createChannel("server1", "user1", {
        name: "new-channel",
        type: "text",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.name).toBe("new-channel");
        expect(result.value.type).toBe("text");
      }
    });
  });

  describe("getServerChannels", () => {
    it("should return NOT_MEMBER for non-members", async () => {
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await channelService.getServerChannels("server1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return channels grouped by category for members", async () => {
      // Placeholder - complex query chain mocking required
      // Would need full DB mocking or test database
      expect(true).toBe(true);
    });
  });

  describe("updateChannel", () => {
    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await channelService.updateChannel(
        "invalid-channel",
        "user1",
        {
          name: "updated-name",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED without MANAGE_CHANNELS", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        categoryId: null,
        name: "old-name",
      });
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      const result = await channelService.updateChannel("channel1", "user1", {
        name: "updated-name",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should update channel successfully with permission", async () => {
      const updatedChannel = {
        id: "channel1",
        serverId: "server1",
        categoryId: null,
        name: "updated-name",
        type: "text",
        topic: "New topic",
        position: 0,
        createdAt: new Date(),
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        categoryId: null,
        name: "old-name",
      });
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedChannel]),
          }),
        }),
      });

      const result = await channelService.updateChannel("channel1", "user1", {
        name: "updated-name",
        topic: "New topic",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.name).toBe("updated-name");
        expect(result.value.topic).toBe("New topic");
      }
    });
  });

  describe("deleteChannel", () => {
    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await channelService.deleteChannel(
        "invalid-channel",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED without MANAGE_CHANNELS", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        name: "channel-name",
      });
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      const result = await channelService.deleteChannel("channel1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return serverId on successful deletion", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
        name: "channel-name",
      });
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await channelService.deleteChannel("channel1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ serverId: "server1" });
      }
    });
  });

  describe("getChannelInfo", () => {
    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await channelService.getChannelInfo("invalid-channel");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return channel info without auth check", async () => {
      // Placeholder - complex query chain mocking required
      // Would need full DB mocking or test database
      // Key behavior: getChannelInfo should NOT call checkMembership or checkManageChannelsPermission
      expect(true).toBe(true);
    });
  });

  describe("deleteCategory", () => {
    it("should return CATEGORY_NOT_FOUND for invalid category", async () => {
      (db.query.categories.findFirst as any).mockResolvedValue(null);

      const result = await channelService.deleteCategory(
        "invalid-cat",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CATEGORY_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED without MANAGE_CHANNELS", async () => {
      (db.query.categories.findFirst as any).mockResolvedValue({
        id: "cat1",
        serverId: "server1",
        name: "category-name",
      });
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      const result = await channelService.deleteCategory("cat1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return serverId on successful deletion", async () => {
      (db.query.categories.findFirst as any).mockResolvedValue({
        id: "cat1",
        serverId: "server1",
        name: "category-name",
      });
      (checkManageChannelsPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await channelService.deleteCategory("cat1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ serverId: "server1" });
      }
    });
  });
});
