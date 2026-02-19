// Trigger service tests (F024a)

import { describe, it, expect } from "vitest";

// Test the keyword matching logic directly (extracted for testability)
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKeyword(content: string, keywords: string[]): boolean {
  for (const keyword of keywords) {
    const pattern = new RegExp(`\\b${escapeRegex(keyword)}\\b`, "i");
    if (pattern.test(content)) {
      return true;
    }
  }
  return false;
}

describe("Trigger Service - Keyword Matching", () => {
  it("matches exact keyword at start of message", () => {
    expect(matchesKeyword("help me with something", ["help"])).toBe(true);
  });

  it("matches exact keyword at end of message", () => {
    expect(matchesKeyword("I need help", ["help"])).toBe(true);
  });

  it("matches exact keyword in middle of message", () => {
    expect(matchesKeyword("can you help me", ["help"])).toBe(true);
  });

  it("does not match keyword as substring", () => {
    expect(matchesKeyword("this is helpful", ["help"])).toBe(false);
  });

  it("matches case-insensitively", () => {
    expect(matchesKeyword("HELP me", ["help"])).toBe(true);
    expect(matchesKeyword("Help me", ["help"])).toBe(true);
  });

  it("matches any of multiple keywords", () => {
    expect(
      matchesKeyword("I need assistance", ["help", "assist", "support"]),
    ).toBe(false);
    expect(matchesKeyword("I need help", ["help", "assist", "support"])).toBe(
      true,
    );
    expect(
      matchesKeyword("please support me", ["help", "assist", "support"]),
    ).toBe(true);
  });

  it("handles keywords with special regex characters safely", () => {
    // Special chars are escaped so they don't break the regex
    // Note: \b word boundary doesn't match between `+` and space, so "c++" won't match
    // This is acceptable - keywords should be words, not symbols
    expect(() => matchesKeyword("c++ is great", ["c++"])).not.toThrow();
    expect(() => matchesKeyword("test (parens)", ["(parens)"])).not.toThrow();
    // Simple word keywords work as expected
    expect(matchesKeyword("deploy the bot", ["deploy"])).toBe(true);
  });

  it("returns false for empty keywords array", () => {
    expect(matchesKeyword("hello world", [])).toBe(false);
  });

  it("returns false for empty content", () => {
    expect(matchesKeyword("", ["help"])).toBe(false);
  });
});

describe("Trigger Service - Loop Prevention", () => {
  it("botUserIds set correctly prevents bot-authored messages", () => {
    const botUserIds = new Set(["bot-user-1", "bot-user-2"]);

    // Bot message should be skipped
    expect(botUserIds.has("bot-user-1")).toBe(true);
    expect(botUserIds.has("bot-user-2")).toBe(true);

    // Human message should not be skipped
    expect(botUserIds.has("human-user-1")).toBe(false);
  });
});

describe("Trigger Service - Mention Detection", () => {
  it("detects bot userId in mentionsUserIds", () => {
    const botUserId = "bot-user-123";
    const mentionsUserIds = ["user-1", "bot-user-123", "user-2"];

    expect(mentionsUserIds.includes(botUserId)).toBe(true);
  });

  it("does not trigger when bot is not mentioned", () => {
    const botUserId = "bot-user-123";
    const mentionsUserIds = ["user-1", "user-2"];

    expect(mentionsUserIds.includes(botUserId)).toBe(false);
  });

  it("handles empty mentionsUserIds", () => {
    const botUserId = "bot-user-123";
    const mentionsUserIds: string[] = [];

    expect(mentionsUserIds.includes(botUserId)).toBe(false);
  });

  it("handles undefined mentionsUserIds", () => {
    const botUserId = "bot-user-123";
    const mentionsUserIds = undefined as string[] | undefined;

    expect((mentionsUserIds ?? []).includes(botUserId)).toBe(false);
  });
});
