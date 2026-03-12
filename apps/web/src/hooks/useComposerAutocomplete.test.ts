/**
 * useComposerAutocomplete Hook Tests
 *
 * Tests the autocomplete pattern detection and text replacement logic.
 * Since @testing-library/react is not available, we test the regex patterns
 * and replacement logic directly.
 */

import { describe, it, expect } from "vitest";

// Regex patterns extracted from the hook for direct testing
const EMOJI_PATTERN = /(?:^|[\s\n])(:([a-z0-9_+-]*))$/i;
const MENTION_PATTERN = /(?:^|[\s\n])@([a-zA-Z0-9_]{0,32})$/;

function detectEmoji(text: string, cursorPos: number) {
  const beforeCursor = text.substring(0, cursorPos);
  const match = beforeCursor.match(EMOJI_PATTERN);
  if (match && match[2] !== undefined && match[2].length >= 2) {
    return {
      query: match[2],
      colonPosition: beforeCursor.lastIndexOf(":"),
    };
  }
  return null;
}

function detectMention(text: string, cursorPos: number) {
  const beforeCursor = text.substring(0, cursorPos);
  const match = beforeCursor.match(MENTION_PATTERN);
  if (match && match[1] !== undefined) {
    return {
      query: match[1],
      atPosition: beforeCursor.lastIndexOf("@"),
    };
  }
  return null;
}

function replaceEmoji(
  content: string,
  colonPosition: number,
  queryLength: number,
  emoji: string,
) {
  const before = content.substring(0, colonPosition);
  const after = content.substring(colonPosition + queryLength + 1); // +1 for colon
  return before + emoji + after;
}

function replaceMention(
  content: string,
  atPosition: number,
  queryLength: number,
  username: string,
) {
  const before = content.substring(0, atPosition);
  const after = content.substring(atPosition + queryLength + 1); // +1 for @
  return `${before}@${username} ${after}`;
}

describe("useComposerAutocomplete", () => {
  describe("emoji pattern detection", () => {
    it("detects emoji pattern with 2+ characters after colon", () => {
      const result = detectEmoji("hello :sm", 9);
      expect(result).toEqual({ query: "sm", colonPosition: 6 });
    });

    it("detects emoji pattern at start of text", () => {
      const result = detectEmoji(":smile", 6);
      expect(result).toEqual({ query: "smile", colonPosition: 0 });
    });

    it("does not trigger with less than 2 characters", () => {
      expect(detectEmoji("hello :s", 8)).toBeNull();
    });

    it("does not trigger with no colon", () => {
      expect(detectEmoji("hello world", 11)).toBeNull();
    });

    it("detects pattern after newline", () => {
      const result = detectEmoji("hello\n:th", 9);
      expect(result).toEqual({ query: "th", colonPosition: 6 });
    });

    it("supports + and - in emoji names", () => {
      const result = detectEmoji(":+1", 3);
      expect(result).toEqual({ query: "+1", colonPosition: 0 });
    });

    it("does not trigger mid-word", () => {
      expect(detectEmoji("hello:smile", 11)).toBeNull();
    });

    it("uses cursor position correctly", () => {
      const result = detectEmoji("hello :smile world", 12);
      expect(result).toEqual({ query: "smile", colonPosition: 6 });
    });
  });

  describe("mention pattern detection", () => {
    it("detects @mention at start of text", () => {
      const result = detectMention("@user", 5);
      expect(result).toEqual({ query: "user", atPosition: 0 });
    });

    it("detects @mention after space", () => {
      const result = detectMention("hello @us", 9);
      expect(result).toEqual({ query: "us", atPosition: 6 });
    });

    it("detects empty query (just @)", () => {
      const result = detectMention("hello @", 7);
      expect(result).toEqual({ query: "", atPosition: 6 });
    });

    it("detects @mention after newline", () => {
      const result = detectMention("hello\n@bob", 10);
      expect(result).toEqual({ query: "bob", atPosition: 6 });
    });

    it("does not trigger mid-word", () => {
      expect(detectMention("email@user", 10)).toBeNull();
    });

    it("supports underscores in usernames", () => {
      const result = detectMention("@user_name", 10);
      expect(result).toEqual({ query: "user_name", atPosition: 0 });
    });
  });

  describe("emoji replacement", () => {
    it("replaces :query with emoji text", () => {
      const result = replaceEmoji("hello :smile world", 6, 5, "😊");
      expect(result).toBe("hello 😊 world");
    });

    it("replaces at start of text", () => {
      const result = replaceEmoji(":th", 0, 2, "👍");
      expect(result).toBe("👍");
    });

    it("handles replacement at end of text", () => {
      const result = replaceEmoji("test :joy", 5, 3, "😂");
      expect(result).toBe("test 😂");
    });
  });

  describe("mention replacement", () => {
    it("replaces @query with @username and trailing space", () => {
      const result = replaceMention("hello @us world", 6, 2, "username");
      expect(result).toBe("hello @username  world");
    });

    it("replaces at start of text", () => {
      const result = replaceMention("@bo", 0, 2, "bob");
      expect(result).toBe("@bob ");
    });

    it("replaces empty query (just @)", () => {
      const result = replaceMention("hello @", 6, 0, "alice");
      expect(result).toBe("hello @alice ");
    });
  });
});
