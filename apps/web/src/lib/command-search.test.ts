// Command search tests (F030)

import { describe, it, expect } from "vitest";
import {
  fuzzySearchCommands,
  highlightMatches,
  type FuzzyMatch,
} from "./command-search";
import type { SlashCommand as PluginCommand } from "./command-types";

// Test data
const createCommand = (
  name: string,
  description: string,
  options?: string[],
): PluginCommand => ({
  name,
  description,
  options: options
    ? options.map((opt) => ({
        name: opt,
        description: `${opt} option`,
        type: "string" as const,
        required: false,
      }))
    : [],
  pluginId: "test-plugin",
  installedPluginId: "test-installed",
});

const testCommands: PluginCommand[] = [
  createCommand("soundboard", "Play a soundboard clip"),
  createCommand("poll", "Create a poll", ["question", "options"]),
  createCommand("roll", "Roll dice", ["sides"]),
  createCommand("remind", "Set a reminder", ["time", "message"]),
  createCommand("translate", "Translate text", ["language", "text"]),
  createCommand("weather", "Get weather info", ["location"]),
  createCommand("help", "Show help"),
  createCommand("calculate", "Calculate an expression", ["expression"]),
];

describe("fuzzySearchCommands", () => {
  describe("exact prefix matching", () => {
    it("should return score of 1.0 for exact prefix match", () => {
      const results = fuzzySearchCommands(testCommands, "sound");
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]?.command.name).toBe("soundboard");
      expect(results[0]?.score).toBe(1.0);
    });

    it("should match case-insensitively", () => {
      const results = fuzzySearchCommands(testCommands, "SOUND");
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]?.command.name).toBe("soundboard");
      expect(results[0]?.score).toBe(1.0);
    });

    it("should return correct matched character indices", () => {
      const results = fuzzySearchCommands(testCommands, "poll");
      expect(results[0]?.matchedChars).toEqual([0, 1, 2, 3]);
    });

    it("should match full command name", () => {
      const results = fuzzySearchCommands(testCommands, "soundboard");
      expect(results[0]?.command.name).toBe("soundboard");
      expect(results[0]?.score).toBe(1.0);
    });
  });

  describe("contains matching", () => {
    it("should return score of 0.7 for substring match", () => {
      const results = fuzzySearchCommands(testCommands, "late");
      const translateResult = results.find(
        (r) => r.command.name === "translate",
      );
      expect(translateResult).toBeDefined();
      expect(translateResult?.score).toBe(0.7);
    });

    it("should prefer prefix over contains", () => {
      // "roll" is prefix match, should come before contains matches
      const results = fuzzySearchCommands(testCommands, "roll");
      expect(results[0]?.command.name).toBe("roll");
      expect(results[0]?.score).toBe(1.0);
    });
  });

  describe("fuzzy matching", () => {
    it("should match characters in order with gaps", () => {
      // "sndb" should match "soundboard" (s-o-u-n-d-b-o-a-r-d)
      const results = fuzzySearchCommands(testCommands, "sndb");
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]?.command.name).toBe("soundboard");
      expect(results[0]?.score).toBeGreaterThan(0);
      expect(results[0]?.score).toBeLessThan(0.7);
    });

    it("should give bonus for consecutive matches", () => {
      // "sound" has all consecutive matches, should score higher than "sndb"
      const consecutiveResults = fuzzySearchCommands(testCommands, "sound");
      const fuzzyResults = fuzzySearchCommands(testCommands, "sndb");
      expect(consecutiveResults[0]?.score).toBeGreaterThan(
        fuzzyResults[0]?.score || 0,
      );
    });

    it("should return 0 if not all characters found", () => {
      const results = fuzzySearchCommands(testCommands, "xyz");
      expect(results.length).toBe(0);
    });

    it("should handle single character queries", () => {
      const results = fuzzySearchCommands(testCommands, "s");
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]?.command.name).toBe("soundboard");
    });
  });

  describe("description matching", () => {
    it("should match against description with lower weight", () => {
      // "dice" is in "Roll dice" description
      const results = fuzzySearchCommands(testCommands, "dice");
      const rollResult = results.find((r) => r.command.name === "roll");
      expect(rollResult).toBeDefined();
      expect(rollResult?.score).toBeLessThan(0.7); // 0.7 * 0.5 = 0.35
    });
  });

  describe("sorting and limiting", () => {
    it("should sort results by score descending", () => {
      const results = fuzzySearchCommands(testCommands, "r");
      for (let i = 0; i < results.length - 1; i++) {
        const current = results[i];
        const next = results[i + 1];
        if (current && next) {
          expect(current.score).toBeGreaterThanOrEqual(next.score);
        }
      }
    });

    it("should respect limit option", () => {
      const results = fuzzySearchCommands(testCommands, "", { limit: 3 });
      expect(results.length).toBe(3);
    });

    it("should respect threshold option", () => {
      const results = fuzzySearchCommands(testCommands, "sndb", {
        threshold: 0.5,
      });
      // Fuzzy match for "sndb" should be below 0.5, so no results
      for (const result of results) {
        expect(result.score).toBeGreaterThanOrEqual(0.5);
      }
    });
  });

  describe("empty query handling", () => {
    it("should return all commands with low score for empty query", () => {
      const results = fuzzySearchCommands(testCommands, "");
      expect(results.length).toBeLessThanOrEqual(8); // Default limit
      for (const result of results) {
        expect(result.score).toBe(0.1);
      }
    });

    it("should sort alphabetically for empty query", () => {
      const results = fuzzySearchCommands(testCommands, "", { limit: 100 });
      const names = results.map((r) => r.command.name);
      const sortedNames = [...names].sort();
      expect(names).toEqual(sortedNames);
    });
  });

  describe("performance", () => {
    it("should handle 100+ commands efficiently", () => {
      const manyCommands = Array.from({ length: 100 }, (_, i) =>
        createCommand(`command${i}`, `Description for command ${i}`),
      );

      const start = performance.now();
      const results = fuzzySearchCommands(manyCommands, "command5");
      const duration = performance.now() - start;

      expect(results.length).toBeGreaterThan(0);
      expect(duration).toBeLessThan(50); // Should be very fast
    });
  });
});

describe("highlightMatches", () => {
  it("should return single non-match segment when no matches", () => {
    const segments = highlightMatches("hello", []);
    expect(segments).toEqual([{ text: "hello", isMatch: false }]);
  });

  it("should highlight consecutive matched characters", () => {
    const segments = highlightMatches("hello", [0, 1, 2]);
    expect(segments).toEqual([
      { text: "hel", isMatch: true },
      { text: "lo", isMatch: false },
    ]);
  });

  it("should handle non-consecutive matches", () => {
    const segments = highlightMatches("hello", [0, 2, 4]);
    expect(segments).toEqual([
      { text: "h", isMatch: true },
      { text: "e", isMatch: false },
      { text: "l", isMatch: true },
      { text: "l", isMatch: false },
      { text: "o", isMatch: true },
    ]);
  });

  it("should handle all characters matched", () => {
    const segments = highlightMatches("hi", [0, 1]);
    expect(segments).toEqual([{ text: "hi", isMatch: true }]);
  });

  it("should handle match at end", () => {
    const segments = highlightMatches("hello", [4]);
    expect(segments).toEqual([
      { text: "hell", isMatch: false },
      { text: "o", isMatch: true },
    ]);
  });
});
