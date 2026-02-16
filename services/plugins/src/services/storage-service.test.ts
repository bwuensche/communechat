// Plugin storage service tests (F021c)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as storageService from "./storage-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    delete: vi.fn(),
    query: {
      pluginStorage: {
        findFirst: vi.fn(),
      },
    },
  },
  plugins: {
    id: "id",
    permissions: "permissions",
  },
  installedPlugins: {
    id: "id",
    pluginId: "pluginId",
    serverId: "serverId",
  },
  pluginStorage: {
    id: "id",
    installedPluginId: "installedPluginId",
    key: "key",
    value: "value",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  },
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
}));

import { checkMembership } from "../lib/permissions";

const mockPluginWithStorage = {
  id: "plugin1",
  name: "Test Plugin",
  permissions: ["readMessages", "useStorage"] as const,
};

const mockPluginWithoutStorage = {
  id: "plugin2",
  name: "No Storage Plugin",
  permissions: ["readMessages"] as const,
};

const mockInstalledPlugin = {
  id: "install1",
  pluginId: "plugin1",
  serverId: "server1",
  enabled: true,
};

const mockStorageEntry = {
  id: "storage1",
  installedPluginId: "install1",
  key: "test-key",
  value: { foo: "bar" },
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Storage Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listStorageKeys", () => {
    it("should return PLUGIN_NOT_INSTALLED for invalid installation", async () => {
      // Mock getInstalledPlugin to return empty
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await storageService.listStorageKeys(
        "invalid-id",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_NOT_INSTALLED");
      }
    });

    it("should return NOT_MEMBER for non-members", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await storageService.listStorageKeys("install1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return empty array when no keys exist", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      // Mock list keys query
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await storageService.listStorageKeys("install1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it("should return keys with prefix filter", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      // Mock list keys query
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi
              .fn()
              .mockResolvedValue([{ key: "user:1" }, { key: "user:2" }]),
          }),
        }),
      });

      const result = await storageService.listStorageKeys(
        "install1",
        "user1",
        "user:",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(["user:1", "user:2"]);
      }
    });
  });

  describe("getStorageValue", () => {
    it("should return KEY_NOT_FOUND for non-existent key", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.pluginStorage.findFirst as any).mockResolvedValue(null);

      const result = await storageService.getStorageValue(
        "install1",
        "user1",
        "missing-key",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("KEY_NOT_FOUND");
      }
    });

    it("should return value for existing key", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.pluginStorage.findFirst as any).mockResolvedValue(
        mockStorageEntry,
      );

      const result = await storageService.getStorageValue(
        "install1",
        "user1",
        "test-key",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.key).toBe("test-key");
        expect(result.value.value).toEqual({ foo: "bar" });
      }
    });
  });

  describe("setStorageValue", () => {
    it("should return PERMISSION_DENIED without useStorage permission", async () => {
      // Mock getInstalledPlugin with plugin that doesn't have useStorage
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: { ...mockInstalledPlugin, pluginId: "plugin2" },
                  plugin: mockPluginWithoutStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      const result = await storageService.setStorageValue(
        "install1",
        "user1",
        "test-key",
        { data: "value" },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return QUOTA_EXCEEDED when storage limit exceeded", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      // Mock current usage at near max (20MB - just a bit under)
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi
            .fn()
            .mockResolvedValue([{ totalBytes: 20 * 1024 * 1024 - 1000 }]), // Near 20MB
        }),
      });

      // Try to store a large value that would exceed quota
      const largeValue = "x".repeat(10000); // 10KB would push over

      const result = await storageService.setStorageValue(
        "install1",
        "user1",
        "test-key",
        largeValue,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("QUOTA_EXCEEDED");
      }
    });

    it("should create new storage entry successfully", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      // Mock current usage
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ totalBytes: 100 }]),
        }),
      });

      // Mock upsert
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([mockStorageEntry]),
          }),
        }),
      });

      const result = await storageService.setStorageValue(
        "install1",
        "user1",
        "test-key",
        { foo: "bar" },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.key).toBe("test-key");
        expect(result.value.value).toEqual({ foo: "bar" });
      }
    });
  });

  describe("deleteStorageValue", () => {
    it("should return PERMISSION_DENIED without useStorage permission", async () => {
      // Mock getInstalledPlugin with plugin that doesn't have useStorage
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: { ...mockInstalledPlugin, pluginId: "plugin2" },
                  plugin: mockPluginWithoutStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      const result = await storageService.deleteStorageValue(
        "install1",
        "user1",
        "test-key",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return KEY_NOT_FOUND for non-existent key", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.pluginStorage.findFirst as any).mockResolvedValue(null);

      const result = await storageService.deleteStorageValue(
        "install1",
        "user1",
        "missing-key",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("KEY_NOT_FOUND");
      }
    });

    it("should delete storage entry successfully", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.pluginStorage.findFirst as any).mockResolvedValue(
        mockStorageEntry,
      );
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await storageService.deleteStorageValue(
        "install1",
        "user1",
        "test-key",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.key).toBe("test-key");
      }
    });
  });

  describe("getStorageUsage", () => {
    it("should return PLUGIN_NOT_INSTALLED for invalid installation", async () => {
      // Mock getInstalledPlugin to return empty
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await storageService.getStorageUsage("invalid-id");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_NOT_INSTALLED");
      }
    });

    it("should return usage statistics", async () => {
      // Mock getInstalledPlugin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  installation: mockInstalledPlugin,
                  plugin: mockPluginWithStorage,
                },
              ]),
            }),
          }),
        }),
      });

      // Mock size query
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ totalBytes: 500000 }]), // 500KB
        }),
      });

      const result = await storageService.getStorageUsage("install1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.usedBytes).toBe(500000);
        expect(result.value.quotaBytes).toBe(20 * 1024 * 1024); // 20MB
        expect(result.value.percentUsed).toBe(2); // ~2.4%
      }
    });
  });
});
