// Recent commands store tests (F030)

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  useRecentCommandsStore,
  resolveRecentCommands,
} from "./recentCommands";
import type { SlashCommand as PluginCommand } from "../lib/command-types";

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, "localStorage", {
  value: localStorageMock,
});

// Helper to create commands
const createCommand = (
  name: string,
  pluginId = "test-plugin",
): PluginCommand => ({
  name,
  description: `${name} command`,
  options: [],
  pluginId,
  installedPluginId: `installed-${pluginId}`,
});

describe("useRecentCommandsStore", () => {
  beforeEach(() => {
    // Reset store state before each test
    useRecentCommandsStore.setState({ recentByServer: {} });
    localStorageMock.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("trackCommandUsage", () => {
    it("should add new command to recent list", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();
      const command = createCommand("test");

      trackCommandUsage("server-1", command);

      const recents = getRecentCommands("server-1");
      expect(recents.length).toBe(1);
      expect(recents[0]?.commandName).toBe("test");
      expect(recents[0]?.pluginId).toBe("test-plugin");
      expect(recents[0]?.useCount).toBe(1);
    });

    it("should update existing command timestamp and count", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();
      const command = createCommand("test");

      trackCommandUsage("server-1", command);
      const firstRecent = getRecentCommands("server-1")[0];
      const firstTime = firstRecent?.usedAt;
      const firstCount = firstRecent?.useCount;

      // Track same command again
      trackCommandUsage("server-1", command);
      const secondRecent = getRecentCommands("server-1")[0];

      expect(getRecentCommands("server-1").length).toBe(1);
      expect(secondRecent?.useCount).toBe((firstCount || 0) + 1);
      expect(secondRecent?.usedAt).toBeGreaterThanOrEqual(firstTime || 0);
    });

    it("should maintain max 10 commands per server", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();

      // Add 12 commands
      for (let i = 0; i < 12; i++) {
        trackCommandUsage("server-1", createCommand(`cmd-${i}`));
      }

      const recents = getRecentCommands("server-1");
      expect(recents.length).toBe(10);
    });

    it("should sort by recency", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();

      trackCommandUsage("server-1", createCommand("first"));
      trackCommandUsage("server-1", createCommand("second"));
      trackCommandUsage("server-1", createCommand("third"));

      const recents = getRecentCommands("server-1");
      expect(recents[0]?.commandName).toBe("third");
      expect(recents[1]?.commandName).toBe("second");
      expect(recents[2]?.commandName).toBe("first");
    });

    it("should isolate commands by serverId", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();

      trackCommandUsage("server-1", createCommand("cmd-1"));
      trackCommandUsage("server-2", createCommand("cmd-2"));

      expect(getRecentCommands("server-1").length).toBe(1);
      expect(getRecentCommands("server-1")[0]?.commandName).toBe("cmd-1");
      expect(getRecentCommands("server-2").length).toBe(1);
      expect(getRecentCommands("server-2")[0]?.commandName).toBe("cmd-2");
    });
  });

  describe("getRecentCommands", () => {
    it("should return recent commands for server", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();

      trackCommandUsage("server-1", createCommand("test"));

      const recents = getRecentCommands("server-1");
      expect(recents.length).toBe(1);
    });

    it("should filter out commands older than 30 days", () => {
      const { trackCommandUsage, getRecentCommands } =
        useRecentCommandsStore.getState();

      // Add a command
      trackCommandUsage("server-1", createCommand("old"));

      // Get recents initially
      expect(getRecentCommands("server-1").length).toBe(1);

      // Mock Date.now to be 31 days later
      const thirtyOneDays = 31 * 24 * 60 * 60 * 1000;
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + thirtyOneDays);

      // Old command should be filtered out
      expect(getRecentCommands("server-1").length).toBe(0);
    });

    it("should return empty array for unknown server", () => {
      const { getRecentCommands } = useRecentCommandsStore.getState();
      expect(getRecentCommands("unknown-server")).toEqual([]);
    });
  });

  describe("clearRecentCommands", () => {
    it("should clear commands for specific server", () => {
      const { trackCommandUsage, getRecentCommands, clearRecentCommands } =
        useRecentCommandsStore.getState();

      trackCommandUsage("server-1", createCommand("cmd-1"));
      trackCommandUsage("server-2", createCommand("cmd-2"));

      clearRecentCommands("server-1");

      expect(getRecentCommands("server-1").length).toBe(0);
      expect(getRecentCommands("server-2").length).toBe(1);
    });

    it("should not affect other servers", () => {
      const { trackCommandUsage, getRecentCommands, clearRecentCommands } =
        useRecentCommandsStore.getState();

      trackCommandUsage("server-1", createCommand("cmd-1"));
      trackCommandUsage("server-2", createCommand("cmd-2"));

      clearRecentCommands("server-1");

      expect(getRecentCommands("server-2").length).toBe(1);
      expect(getRecentCommands("server-2")[0]?.commandName).toBe("cmd-2");
    });
  });

  describe("clearAllRecentCommands", () => {
    it("should clear all recent commands", () => {
      const { trackCommandUsage, getRecentCommands, clearAllRecentCommands } =
        useRecentCommandsStore.getState();

      trackCommandUsage("server-1", createCommand("cmd-1"));
      trackCommandUsage("server-2", createCommand("cmd-2"));

      clearAllRecentCommands();

      expect(getRecentCommands("server-1").length).toBe(0);
      expect(getRecentCommands("server-2").length).toBe(0);
    });
  });
});

describe("resolveRecentCommands", () => {
  it("should resolve recent commands to full plugin commands", () => {
    const recentCommands = [
      {
        commandName: "test",
        pluginId: "plugin-1",
        usedAt: Date.now(),
        useCount: 1,
      },
    ];
    const availableCommands = [
      createCommand("test", "plugin-1"),
      createCommand("other", "plugin-2"),
    ];

    const resolved = resolveRecentCommands(recentCommands, availableCommands);

    expect(resolved.length).toBe(1);
    expect(resolved[0]?.name).toBe("test");
    expect(resolved[0]?.pluginId).toBe("plugin-1");
  });

  it("should filter out commands that no longer exist", () => {
    const recentCommands = [
      {
        commandName: "removed",
        pluginId: "plugin-1",
        usedAt: Date.now(),
        useCount: 1,
      },
    ];
    const availableCommands = [createCommand("other", "plugin-2")];

    const resolved = resolveRecentCommands(recentCommands, availableCommands);

    expect(resolved.length).toBe(0);
  });

  it("should match by both name and pluginId", () => {
    const recentCommands = [
      {
        commandName: "test",
        pluginId: "plugin-1",
        usedAt: Date.now(),
        useCount: 1,
      },
    ];
    const availableCommands = [
      createCommand("test", "plugin-2"), // Same name, different plugin
    ];

    const resolved = resolveRecentCommands(recentCommands, availableCommands);

    // Should not match because pluginId is different
    expect(resolved.length).toBe(0);
  });

  it("should preserve order from recent commands", () => {
    const recentCommands = [
      {
        commandName: "first",
        pluginId: "plugin-1",
        usedAt: Date.now(),
        useCount: 1,
      },
      {
        commandName: "second",
        pluginId: "plugin-1",
        usedAt: Date.now() - 1000,
        useCount: 1,
      },
    ];
    const availableCommands = [
      createCommand("second", "plugin-1"),
      createCommand("first", "plugin-1"),
    ];

    const resolved = resolveRecentCommands(recentCommands, availableCommands);

    expect(resolved.length).toBe(2);
    expect(resolved[0]?.name).toBe("first");
    expect(resolved[1]?.name).toBe("second");
  });
});
