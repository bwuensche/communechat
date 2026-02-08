// Plugin service tests (F021b)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as pluginService from "./plugin-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      plugins: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      installedPlugins: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      servers: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  plugins: {
    id: "id",
    name: "name",
    description: "description",
    version: "version",
    author: "author",
    iconUrl: "iconUrl",
    permissions: "permissions",
    entryPoint: "entryPoint",
    category: "category",
    downloadCount: "downloadCount",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  },
  installedPlugins: {
    id: "id",
    pluginId: "pluginId",
    serverId: "serverId",
    enabled: "enabled",
    config: "config",
    installedBy: "installedBy",
    installedAt: "installedAt",
    updatedAt: "updatedAt",
  },
  pluginCommands: {
    id: "id",
    installedPluginId: "installedPluginId",
    serverId: "serverId",
    name: "name",
    description: "description",
    options: "options",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  },
  servers: {
    id: "id",
    name: "name",
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
  checkAdministratorPermission: vi.fn(),
}));

import {
  checkMembership,
  checkAdministratorPermission,
} from "../lib/permissions";

const mockPlugin = {
  id: "plugin1",
  name: "Test Plugin",
  description: "A test plugin",
  version: "1.0.0",
  author: "Test Author",
  iconUrl: null,
  permissions: ["readMessages", "sendMessages"],
  entryPoint: "https://example.com/plugin.js",
  category: "utilities",
  downloadCount: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockInstalledPlugin = {
  id: "install1",
  pluginId: "plugin1",
  serverId: "server1",
  enabled: true,
  config: {},
  installedBy: "user1",
  installedAt: new Date(),
  updatedAt: new Date(),
};

const mockUser = {
  id: "user1",
  username: "testuser",
  displayName: "Test User",
  avatarUrl: null,
};

const mockServer = {
  id: "server1",
  name: "Test Server",
};

describe("Plugin Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listPlugins", () => {
    it("should return paginated plugins", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                offset: vi.fn().mockResolvedValue([mockPlugin]),
              }),
            }),
          }),
        }),
      });

      const result = await pluginService.listPlugins({ limit: 10, offset: 0 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.plugins).toHaveLength(1);
        expect(result.value.plugins[0]?.name).toBe("Test Plugin");
      }
    });
  });

  describe("getPlugin", () => {
    it("should return PLUGIN_NOT_FOUND for invalid ID", async () => {
      (db.query.plugins.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.getPlugin("invalid-id");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_NOT_FOUND");
      }
    });

    it("should return plugin details for valid ID", async () => {
      (db.query.plugins.findFirst as any).mockResolvedValue(mockPlugin);

      const result = await pluginService.getPlugin("plugin1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.name).toBe("Test Plugin");
        expect(result.value.version).toBe("1.0.0");
      }
    });
  });

  describe("installPlugin", () => {
    it("should return SERVER_NOT_FOUND for invalid server", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.installPlugin(
        "plugin1",
        "invalid-server",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SERVER_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED without ADMINISTRATOR", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing ADMINISTRATOR" },
      });

      const result = await pluginService.installPlugin(
        "plugin1",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return PLUGIN_NOT_FOUND for invalid plugin", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.plugins.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.installPlugin(
        "invalid-plugin",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_NOT_FOUND");
      }
    });

    it("should return PLUGIN_ALREADY_INSTALLED for duplicate install", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.plugins.findFirst as any).mockResolvedValue(mockPlugin);
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(
        mockInstalledPlugin,
      );

      const result = await pluginService.installPlugin(
        "plugin1",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_ALREADY_INSTALLED");
      }
    });

    it("should install plugin successfully", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.plugins.findFirst as any).mockResolvedValue(mockPlugin);
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(null);
      (db.query.users.findFirst as any).mockResolvedValue(mockUser);
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockInstalledPlugin]),
        }),
      });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await pluginService.installPlugin(
        "plugin1",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.pluginId).toBe("plugin1");
        expect(result.value.enabled).toBe(true);
        expect(result.value.plugin.name).toBe("Test Plugin");
      }
    });
  });

  describe("uninstallPlugin", () => {
    it("should return SERVER_NOT_FOUND for invalid server", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.uninstallPlugin(
        "plugin1",
        "invalid-server",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SERVER_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED without ADMINISTRATOR", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing ADMINISTRATOR" },
      });

      const result = await pluginService.uninstallPlugin(
        "plugin1",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return PLUGIN_NOT_INSTALLED for non-installed plugin", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.uninstallPlugin(
        "plugin1",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_NOT_INSTALLED");
      }
    });

    it("should uninstall plugin successfully", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(
        mockInstalledPlugin,
      );
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await pluginService.uninstallPlugin(
        "plugin1",
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.pluginId).toBe("plugin1");
        expect(result.value.serverId).toBe("server1");
      }
    });
  });

  describe("updateInstalledPlugin", () => {
    it("should return SERVER_NOT_FOUND for invalid server", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.updateInstalledPlugin(
        "plugin1",
        "invalid-server",
        "user1",
        { enabled: false },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SERVER_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED without ADMINISTRATOR", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing ADMINISTRATOR" },
      });

      const result = await pluginService.updateInstalledPlugin(
        "plugin1",
        "server1",
        "user1",
        { enabled: false },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return PLUGIN_NOT_INSTALLED for non-installed plugin", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.updateInstalledPlugin(
        "plugin1",
        "server1",
        "user1",
        { enabled: false },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PLUGIN_NOT_INSTALLED");
      }
    });

    it("should update enabled status successfully", async () => {
      const updatedPlugin = { ...mockInstalledPlugin, enabled: false };

      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(
        mockInstalledPlugin,
      );
      (db.query.plugins.findFirst as any).mockResolvedValue(mockPlugin);
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedPlugin]),
          }),
        }),
      });
      (db.query.users.findFirst as any).mockResolvedValue(mockUser);

      const result = await pluginService.updateInstalledPlugin(
        "plugin1",
        "server1",
        "user1",
        { enabled: false },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.enabled).toBe(false);
      }
    });

    it("should update config successfully", async () => {
      const newConfig = { setting1: "value1" };
      const updatedPlugin = { ...mockInstalledPlugin, config: newConfig };

      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkAdministratorPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });
      (db.query.installedPlugins.findFirst as any).mockResolvedValue(
        mockInstalledPlugin,
      );
      (db.query.plugins.findFirst as any).mockResolvedValue(mockPlugin);
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedPlugin]),
          }),
        }),
      });
      (db.query.users.findFirst as any).mockResolvedValue(mockUser);

      const result = await pluginService.updateInstalledPlugin(
        "plugin1",
        "server1",
        "user1",
        { config: newConfig },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.config).toEqual(newConfig);
      }
    });
  });

  describe("getServerPlugins", () => {
    it("should return SERVER_NOT_FOUND for invalid server", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(null);

      const result = await pluginService.getServerPlugins(
        "invalid-server",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SERVER_NOT_FOUND");
      }
    });

    it("should return NOT_MEMBER for non-members", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await pluginService.getServerPlugins("server1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return installed plugins for server members", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(mockServer);
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([
                  {
                    installation: mockInstalledPlugin,
                    plugin: mockPlugin,
                    user: mockUser,
                  },
                ]),
              }),
            }),
          }),
        }),
      });

      const result = await pluginService.getServerPlugins("server1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(1);
        expect(result.value[0]?.plugin.name).toBe("Test Plugin");
        expect(result.value[0]?.installedByUser?.username).toBe("testuser");
      }
    });
  });
});
