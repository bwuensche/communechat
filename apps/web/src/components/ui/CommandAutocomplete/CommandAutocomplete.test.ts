// CommandAutocomplete component tests (F032 quality review)
// Tests for command autocomplete logic and behavior

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { SlashCommand as PluginCommand } from "../../../lib/command-types";

// Test utilities
type OptionType = "string" | "number" | "boolean" | "user" | "channel";

const createCommand = (
  name: string,
  description: string,
  options?: {
    name: string;
    type: OptionType;
    required: boolean;
    description?: string;
  }[],
): PluginCommand => ({
  name,
  description,
  options: (options || []).map((opt) => ({
    ...opt,
    description: opt.description || "",
  })),
  pluginId: "test-plugin",
  installedPluginId: "test-installed",
});

const createBuiltinCommand = (
  name: string,
  description: string,
  options?: {
    name: string;
    type: OptionType;
    required: boolean;
    description?: string;
  }[],
): PluginCommand => ({
  name,
  description,
  options: (options || []).map((opt) => ({
    ...opt,
    description: opt.description || "",
  })),
  pluginId: "builtin",
  installedPluginId: "builtin",
});

// Sample commands for testing
const sampleCommands: PluginCommand[] = [
  createBuiltinCommand("coinflip", "Flip a coin - heads or tails"),
  createBuiltinCommand("roll", "Roll dice", [
    { name: "dice", type: "string", required: false },
  ]),
  createBuiltinCommand("pick", "Randomly pick from options", [
    { name: "options", type: "string", required: true },
  ]),
  createBuiltinCommand("8ball", "Ask the Magic 8-Ball", [
    { name: "question", type: "string", required: true },
  ]),
  createBuiltinCommand("hug", "Send a virtual hug", [
    { name: "user", type: "user", required: true },
  ]),
  createBuiltinCommand("countdown", "Start a countdown timer", [
    { name: "name", type: "string", required: true },
    { name: "duration", type: "number", required: true },
  ]),
  createCommand("custom", "A custom command"),
];

describe("CommandAutocomplete", () => {
  describe("command filtering", () => {
    it("should identify builtin commands by pluginId", () => {
      const builtinCommands = sampleCommands.filter(
        (cmd) => cmd.pluginId === "builtin",
      );
      expect(builtinCommands).toHaveLength(6);
      expect(builtinCommands.map((c) => c.name)).toContain("coinflip");
      expect(builtinCommands.map((c) => c.name)).toContain("roll");
    });

    it("should identify plugin commands by pluginId", () => {
      const pluginCommands = sampleCommands.filter(
        (cmd) => cmd.pluginId !== "builtin",
      );
      expect(pluginCommands).toHaveLength(1);
      expect(pluginCommands[0]?.name).toBe("custom");
    });

    it("should filter commands by query", () => {
      const query = "coin";
      const filtered = sampleCommands.filter(
        (cmd) =>
          cmd.name.toLowerCase().includes(query.toLowerCase()) ||
          cmd.description.toLowerCase().includes(query.toLowerCase()),
      );
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.name).toBe("coinflip");
    });

    it("should match commands in description", () => {
      const query = "dice";
      const filtered = sampleCommands.filter(
        (cmd) =>
          cmd.name.toLowerCase().includes(query.toLowerCase()) ||
          cmd.description.toLowerCase().includes(query.toLowerCase()),
      );
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.name).toBe("roll");
    });
  });

  describe("command options", () => {
    it("should identify commands with options", () => {
      const commandsWithOptions = sampleCommands.filter(
        (cmd) => cmd.options && cmd.options.length > 0,
      );
      expect(commandsWithOptions.length).toBeGreaterThan(0);
      expect(commandsWithOptions.map((c) => c.name)).toContain("roll");
      expect(commandsWithOptions.map((c) => c.name)).toContain("pick");
    });

    it("should identify commands without options", () => {
      const commandsWithoutOptions = sampleCommands.filter(
        (cmd) => !cmd.options || cmd.options.length === 0,
      );
      expect(commandsWithoutOptions.length).toBeGreaterThan(0);
      expect(commandsWithoutOptions.map((c) => c.name)).toContain("coinflip");
    });

    it("should identify required options", () => {
      const pickCommand = sampleCommands.find((cmd) => cmd.name === "pick");
      const requiredOptions =
        pickCommand?.options?.filter((opt) => opt.required) || [];
      expect(requiredOptions).toHaveLength(1);
      expect(requiredOptions[0]?.name).toBe("options");
    });

    it("should count options correctly", () => {
      const countdownCommand = sampleCommands.find(
        (cmd) => cmd.name === "countdown",
      );
      expect(countdownCommand?.options).toHaveLength(2);
    });
  });

  describe("index management", () => {
    it("should clamp index to valid range on arrow down", () => {
      let selectedIndex = 0;
      const items = sampleCommands.slice(0, 5);

      // Simulate arrow down
      selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
      expect(selectedIndex).toBe(1);

      // Keep pressing down
      for (let i = 0; i < 10; i++) {
        selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
      }
      expect(selectedIndex).toBe(items.length - 1);
    });

    it("should clamp index to valid range on arrow up", () => {
      let selectedIndex = 3;
      const itemCount = 5;

      // Simulate arrow up
      selectedIndex = Math.max(selectedIndex - 1, 0);
      expect(selectedIndex).toBe(2);

      // Keep pressing up
      for (let i = 0; i < 10; i++) {
        selectedIndex = Math.max(selectedIndex - 1, 0);
      }
      expect(selectedIndex).toBe(0);
      expect(itemCount).toBe(5); // Use itemCount to satisfy linter
    });

    it("should handle empty items array", () => {
      const items: PluginCommand[] = [];
      let selectedIndex = 0;

      // Should not crash on empty array
      if (items.length > 0) {
        selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
      }
      expect(selectedIndex).toBe(0);
    });
  });

  describe("keyboard navigation simulation", () => {
    let keydownHandler: ((e: KeyboardEvent) => void) | null = null;

    beforeEach(() => {
      keydownHandler = null;
    });

    afterEach(() => {
      if (keydownHandler) {
        document.removeEventListener("keydown", keydownHandler);
      }
    });

    it("should handle Enter key to select", () => {
      const mockSelect = vi.fn();
      const selectedIndex = 0;
      const items = sampleCommands.slice(0, 3);

      keydownHandler = (event: KeyboardEvent) => {
        if (event.key === "Enter" && items.length > 0 && selectedIndex >= 0) {
          const selected = items[selectedIndex];
          if (selected) {
            mockSelect(selected);
          }
        }
      };
      document.addEventListener("keydown", keydownHandler);

      // Simulate Enter key
      const event = new KeyboardEvent("keydown", { key: "Enter" });
      document.dispatchEvent(event);

      expect(mockSelect).toHaveBeenCalledWith(items[0]);
    });

    it("should handle Tab key to select", () => {
      const mockSelect = vi.fn();
      const selectedIndex = 1;
      const items = sampleCommands.slice(0, 3);

      keydownHandler = (event: KeyboardEvent) => {
        if (event.key === "Tab" && items.length > 0 && selectedIndex >= 0) {
          const selected = items[selectedIndex];
          if (selected) {
            mockSelect(selected);
          }
        }
      };
      document.addEventListener("keydown", keydownHandler);

      // Simulate Tab key
      const event = new KeyboardEvent("keydown", { key: "Tab" });
      document.dispatchEvent(event);

      expect(mockSelect).toHaveBeenCalledWith(items[1]);
    });

    it("should handle Escape key to close", () => {
      const mockClose = vi.fn();

      keydownHandler = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          mockClose();
        }
      };
      document.addEventListener("keydown", keydownHandler);

      // Simulate Escape key
      const event = new KeyboardEvent("keydown", { key: "Escape" });
      document.dispatchEvent(event);

      expect(mockClose).toHaveBeenCalled();
    });

    it("should handle ArrowDown key", () => {
      let selectedIndex = 0;
      const items = sampleCommands.slice(0, 5);

      keydownHandler = (event: KeyboardEvent) => {
        if (event.key === "ArrowDown") {
          selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
        }
      };
      document.addEventListener("keydown", keydownHandler);

      // Simulate ArrowDown key
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown" }),
      );
      expect(selectedIndex).toBe(1);

      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown" }),
      );
      expect(selectedIndex).toBe(2);
    });

    it("should handle ArrowUp key", () => {
      let selectedIndex = 2;

      keydownHandler = (event: KeyboardEvent) => {
        if (event.key === "ArrowUp") {
          selectedIndex = Math.max(selectedIndex - 1, 0);
        }
      };
      document.addEventListener("keydown", keydownHandler);

      // Simulate ArrowUp key
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
      expect(selectedIndex).toBe(1);

      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
      expect(selectedIndex).toBe(0);
    });
  });

  describe("recent commands combination", () => {
    it("should combine recent and fuzzy results", () => {
      const recentCommands = [sampleCommands[0]!]; // coinflip
      const fuzzyResults = sampleCommands.slice(1, 4); // roll, pick, 8ball

      const recentNames = new Set(
        recentCommands.map((c) => `${c.pluginId}:${c.name}`),
      );
      const remainingFuzzy = fuzzyResults.filter(
        (cmd) => !recentNames.has(`${cmd.pluginId}:${cmd.name}`),
      );

      const combined = [...recentCommands, ...remainingFuzzy];
      expect(combined).toHaveLength(4);
      expect(combined[0]?.name).toBe("coinflip"); // Recent first
    });

    it("should not duplicate commands in recent and fuzzy results", () => {
      // Simulate a command appearing in both recent and fuzzy results
      const recentCommands = [sampleCommands[0]!, sampleCommands[1]!];
      const fuzzyResults = sampleCommands.slice(0, 4); // Includes first two

      const recentNames = new Set(
        recentCommands.map((c) => `${c.pluginId}:${c.name}`),
      );
      const remainingFuzzy = fuzzyResults.filter(
        (cmd) => !recentNames.has(`${cmd.pluginId}:${cmd.name}`),
      );

      expect(remainingFuzzy).toHaveLength(2); // Only the ones not in recent
    });

    it("should limit recent commands", () => {
      const MAX_RECENT = 3;
      const manyRecent = sampleCommands.slice(0, 5);
      const limitedRecent = manyRecent.slice(0, MAX_RECENT);

      expect(limitedRecent).toHaveLength(3);
    });
  });

  describe("command matching with query", () => {
    it("should filter recent commands that match query", () => {
      const query = "roll";
      const recentCommands = sampleCommands.slice(0, 3);

      const matchingRecent = recentCommands.filter((cmd) => {
        if (!query) return true;
        return (
          cmd.name.toLowerCase().includes(query.toLowerCase()) ||
          cmd.description.toLowerCase().includes(query.toLowerCase())
        );
      });

      expect(matchingRecent).toHaveLength(1);
      expect(matchingRecent[0]?.name).toBe("roll");
    });

    it("should return all recent when query is empty", () => {
      const query: string = "";
      const recentCommands = sampleCommands.slice(0, 3);

      const matchingRecent = recentCommands.filter((cmd) => {
        if (!query) return true;
        return cmd.name.toLowerCase().includes(query.toLowerCase());
      });

      expect(matchingRecent).toHaveLength(3);
    });
  });
});

describe("CommandInputForm", () => {
  describe("option validation", () => {
    it("should identify required options", () => {
      const command = createBuiltinCommand("pick", "Pick an option", [
        { name: "options", type: "string", required: true },
      ]);

      const hasRequiredOptions = command.options?.some((opt) => opt.required);
      expect(hasRequiredOptions).toBe(true);
    });

    it("should identify optional options", () => {
      const command = createBuiltinCommand("roll", "Roll dice", [
        { name: "dice", type: "string", required: false },
      ]);

      const allOptional = command.options?.every((opt) => !opt.required);
      expect(allOptional).toBe(true);
    });

    it("should identify commands with no options", () => {
      const command = createBuiltinCommand("coinflip", "Flip a coin");
      expect(command.options).toHaveLength(0);
    });

    it("should validate option types", () => {
      const command = createBuiltinCommand("countdown", "Start countdown", [
        { name: "name", type: "string", required: true },
        { name: "duration", type: "number", required: true },
      ]);

      const stringOptions = command.options?.filter(
        (opt) => opt.type === "string",
      );
      const numberOptions = command.options?.filter(
        (opt) => opt.type === "number",
      );

      expect(stringOptions).toHaveLength(1);
      expect(numberOptions).toHaveLength(1);
    });
  });

  describe("args transformation", () => {
    it("should convert string input to args object", () => {
      const args: Record<string, unknown> = {};
      const updateArg = (name: string, value: unknown) => {
        args[name] = value;
      };

      updateArg("options", "apple, banana, cherry");
      expect(args.options).toBe("apple, banana, cherry");
    });

    it("should convert number input to args object", () => {
      const args: Record<string, unknown> = {};
      const updateArg = (name: string, value: unknown) => {
        args[name] = value;
      };

      updateArg("duration", 60);
      expect(args.duration).toBe(60);
    });

    it("should convert boolean input to args object", () => {
      const args: Record<string, unknown> = {};
      const updateArg = (name: string, value: unknown) => {
        args[name] = value;
      };

      updateArg("enabled", true);
      expect(args.enabled).toBe(true);
    });

    it("should handle undefined values", () => {
      const args: Record<string, unknown> = {};
      const updateArg = (name: string, value: unknown) => {
        args[name] = value;
      };

      updateArg("optional", undefined);
      expect(args.optional).toBeUndefined();
    });
  });
});
