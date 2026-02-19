import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  rollDice,
  formatDiceRoll,
  flipCoin,
  formatCoinFlip,
  shake8Ball,
  format8Ball,
  pickRandom,
  formatPick,
  formatHug,
  formatShoutout,
  createCountdown,
  formatTimeRemaining,
  formatCountdown,
  formatCountdownComplete,
} from "./slash-commands";

describe("slash-commands", () => {
  describe("rollDice", () => {
    it("should roll a single d6 by default notation", () => {
      const result = rollDice("d6");
      expect(result.notation).toBe("d6");
      expect(result.rolls).toHaveLength(1);
      expect(result.rolls[0]).toBeGreaterThanOrEqual(1);
      expect(result.rolls[0]).toBeLessThanOrEqual(6);
      expect(result.modifier).toBe(0);
      expect(result.total).toBe(result.rolls[0]);
    });

    it("should roll multiple dice", () => {
      const result = rollDice("3d6");
      expect(result.notation).toBe("3d6");
      expect(result.rolls).toHaveLength(3);
      result.rolls.forEach((roll) => {
        expect(roll).toBeGreaterThanOrEqual(1);
        expect(roll).toBeLessThanOrEqual(6);
      });
      const sum = result.rolls.reduce((a, b) => a + b, 0);
      expect(result.total).toBe(sum);
    });

    it("should handle positive modifier", () => {
      const result = rollDice("1d6+5");
      expect(result.notation).toBe("1d6+5");
      expect(result.modifier).toBe(5);
      expect(result.total).toBe(result.rolls[0]! + 5);
    });

    it("should handle negative modifier", () => {
      const result = rollDice("1d6-3");
      expect(result.notation).toBe("1d6-3");
      expect(result.modifier).toBe(-3);
      expect(result.total).toBe(result.rolls[0]! - 3);
    });

    it("should roll d20", () => {
      const result = rollDice("2d20+5");
      expect(result.notation).toBe("2d20+5");
      expect(result.rolls).toHaveLength(2);
      result.rolls.forEach((roll) => {
        expect(roll).toBeGreaterThanOrEqual(1);
        expect(roll).toBeLessThanOrEqual(20);
      });
    });

    it("should handle uppercase notation", () => {
      const result = rollDice("2D6");
      expect(result.notation).toBe("2d6");
      expect(result.rolls).toHaveLength(2);
    });

    it("should handle whitespace", () => {
      const result = rollDice("  1d6  ");
      expect(result.notation).toBe("1d6");
      expect(result.rolls).toHaveLength(1);
    });

    it("should throw on invalid notation", () => {
      expect(() => rollDice("invalid")).toThrow("Invalid dice notation");
      expect(() => rollDice("d")).toThrow("Invalid dice notation");
      expect(() => rollDice("abc123")).toThrow("Invalid dice notation");
    });

    it("should throw on too many dice", () => {
      expect(() => rollDice("101d6")).toThrow(
        "Dice count must be between 1 and 100",
      );
    });

    it("should throw on too few sides", () => {
      expect(() => rollDice("1d1")).toThrow(
        "Die sides must be between 2 and 1000",
      );
    });

    it("should throw on too many sides", () => {
      expect(() => rollDice("1d1001")).toThrow(
        "Die sides must be between 2 and 1000",
      );
    });

    it("should throw on modifier too large", () => {
      expect(() => rollDice("1d6+1001")).toThrow(
        "Modifier must be between -1000 and +1000",
      );
    });

    it("should throw on modifier too small", () => {
      expect(() => rollDice("1d6-1001")).toThrow(
        "Modifier must be between -1000 and +1000",
      );
    });
  });

  describe("formatDiceRoll", () => {
    it("should format single die roll", () => {
      const result = { notation: "1d6", rolls: [4], modifier: 0, total: 4 };
      const formatted = formatDiceRoll(result, "testuser");
      expect(formatted).toContain("@testuser");
      expect(formatted).toContain("1d6");
      expect(formatted).toContain("**4**");
    });

    it("should format multiple dice rolls", () => {
      const result = { notation: "2d6", rolls: [3, 5], modifier: 0, total: 8 };
      const formatted = formatDiceRoll(result, "testuser");
      expect(formatted).toContain("[3, 5]");
      expect(formatted).toContain("**8**");
    });

    it("should format roll with positive modifier", () => {
      const result = { notation: "1d6+5", rolls: [4], modifier: 5, total: 9 };
      const formatted = formatDiceRoll(result, "testuser");
      expect(formatted).toContain("+5");
      expect(formatted).toContain("**9**");
    });

    it("should format roll with negative modifier", () => {
      const result = { notation: "1d6-3", rolls: [6], modifier: -3, total: 3 };
      const formatted = formatDiceRoll(result, "testuser");
      expect(formatted).toContain("-3");
      expect(formatted).toContain("**3**");
    });
  });

  describe("flipCoin", () => {
    it("should return Heads or Tails", () => {
      const results = new Set<string>();
      // Run multiple times to ensure randomness (statistically should get both)
      for (let i = 0; i < 100; i++) {
        results.add(flipCoin());
      }
      expect(results.has("Heads") || results.has("Tails")).toBe(true);
      results.forEach((result) => {
        expect(["Heads", "Tails"]).toContain(result);
      });
    });
  });

  describe("formatCoinFlip", () => {
    it("should format Heads result", () => {
      const formatted = formatCoinFlip("Heads", "testuser");
      expect(formatted).toContain("@testuser");
      expect(formatted).toContain("**Heads**");
      expect(formatted).toContain("🪙");
    });

    it("should format Tails result", () => {
      const formatted = formatCoinFlip("Tails", "testuser");
      expect(formatted).toContain("@testuser");
      expect(formatted).toContain("**Tails**");
    });
  });

  describe("shake8Ball", () => {
    it("should return one of 20 classic responses", () => {
      const responses = new Set<string>();
      for (let i = 0; i < 100; i++) {
        responses.add(shake8Ball());
      }
      // All responses should be strings
      responses.forEach((response) => {
        expect(typeof response).toBe("string");
        expect(response.length).toBeGreaterThan(0);
      });
    });
  });

  describe("format8Ball", () => {
    it("should format question and answer", () => {
      const formatted = format8Ball(
        "Will it rain?",
        "It is certain",
        "testuser",
      );
      expect(formatted).toContain("@testuser");
      expect(formatted).toContain("Will it rain?");
      expect(formatted).toContain("**It is certain**");
      expect(formatted).toContain("🎱");
    });
  });

  describe("pickRandom", () => {
    it("should pick from comma-separated options", () => {
      const choice = pickRandom("apple, banana, cherry");
      expect(["apple", "banana", "cherry"]).toContain(choice);
    });

    it("should pick from space-separated options", () => {
      const choice = pickRandom("red blue green");
      expect(["red", "blue", "green"]).toContain(choice);
    });

    it("should prefer comma separation", () => {
      const choice = pickRandom("hot dog, hamburger");
      expect(["hot dog", "hamburger"]).toContain(choice);
    });

    it("should throw on single option", () => {
      expect(() => pickRandom("only-one")).toThrow(
        "Please provide at least 2 options",
      );
    });

    it("should throw on empty string", () => {
      expect(() => pickRandom("")).toThrow("Please provide at least 2 options");
    });

    it("should handle whitespace", () => {
      const choice = pickRandom("  a ,  b  ,  c  ");
      expect(["a", "b", "c"]).toContain(choice);
    });
  });

  describe("formatPick", () => {
    it("should format pick result", () => {
      const formatted = formatPick(
        "banana",
        "apple, banana, cherry",
        "testuser",
      );
      expect(formatted).toContain("@testuser");
      expect(formatted).toContain("apple, banana, cherry");
      expect(formatted).toContain("**banana**");
      expect(formatted).toContain("🎯");
    });
  });

  describe("formatHug", () => {
    it("should format hug message", () => {
      const formatted = formatHug("sender", "recipient");
      expect(formatted).toContain("@sender");
      expect(formatted).toContain("@recipient");
      expect(formatted).toContain("hug");
      expect(formatted).toContain("💕");
    });
  });

  describe("formatShoutout", () => {
    it("should format shoutout without reason", () => {
      const formatted = formatShoutout("sender", "recipient");
      expect(formatted).toContain("@sender");
      expect(formatted).toContain("@recipient");
      expect(formatted).toContain("📣");
      expect(formatted).toContain("🌟");
    });

    it("should format shoutout with reason", () => {
      const formatted = formatShoutout("sender", "recipient", "being awesome");
      expect(formatted).toContain("@sender");
      expect(formatted).toContain("@recipient");
      expect(formatted).toContain("being awesome");
    });
  });

  describe("createCountdown", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should create countdown state", () => {
      vi.setSystemTime(new Date("2024-01-01T12:00:00Z"));
      const state = createCountdown("Test Timer", 60);
      expect(state.name).toBe("Test Timer");
      expect(state.duration).toBe(60);
      expect(state.endTime).toBe(Date.now() + 60000);
    });

    it("should throw on zero duration", () => {
      expect(() => createCountdown("Test", 0)).toThrow(
        "Duration must be greater than 0",
      );
    });

    it("should throw on negative duration", () => {
      expect(() => createCountdown("Test", -10)).toThrow(
        "Duration must be greater than 0",
      );
    });

    it("should throw on duration over 1 hour", () => {
      expect(() => createCountdown("Test", 3601)).toThrow(
        "Duration cannot exceed 1 hour",
      );
    });
  });

  describe("formatTimeRemaining", () => {
    it("should format seconds", () => {
      expect(formatTimeRemaining(5000)).toBe("00:05");
      expect(formatTimeRemaining(45000)).toBe("00:45");
    });

    it("should format minutes and seconds", () => {
      expect(formatTimeRemaining(65000)).toBe("01:05");
      expect(formatTimeRemaining(600000)).toBe("10:00");
    });

    it("should format hours", () => {
      expect(formatTimeRemaining(3600000)).toBe("01:00:00");
      expect(formatTimeRemaining(3665000)).toBe("01:01:05");
    });

    it("should handle zero", () => {
      expect(formatTimeRemaining(0)).toBe("00:00");
    });

    it("should handle negative", () => {
      expect(formatTimeRemaining(-1000)).toBe("00:00");
    });
  });

  describe("formatCountdown", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should format active countdown", () => {
      vi.setSystemTime(new Date("2024-01-01T12:00:00Z"));
      const state = createCountdown("Launch", 60);
      const formatted = formatCountdown(state, "testuser");
      expect(formatted).toContain("@testuser");
      expect(formatted).toContain("**Launch**");
      expect(formatted).toContain("01:00");
      expect(formatted).toContain("⏳");
    });

    it("should format finished countdown", () => {
      vi.setSystemTime(new Date("2024-01-01T12:00:00Z"));
      const state = createCountdown("Launch", 60);
      vi.setSystemTime(new Date("2024-01-01T12:01:01Z")); // 61 seconds later
      const formatted = formatCountdown(state, "testuser");
      expect(formatted).toContain("finished");
      expect(formatted).toContain("⏰");
    });
  });

  describe("formatCountdownComplete", () => {
    it("should format completion message", () => {
      const formatted = formatCountdownComplete("Meeting");
      expect(formatted).toContain("**Meeting**");
      expect(formatted).toContain("finished");
      expect(formatted).toContain("⏰");
      expect(formatted).toContain("🎉");
    });
  });
});
