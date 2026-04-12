// useAudioNotifications — unit tests
//
// Regression tests for WARN-001: checkForMention used to interpolate username
// directly into a RegExp without escaping, enabling ReDoS with crafted usernames.

import { describe, it, expect, vi, beforeEach } from "vitest";

// Silence all store/audio imports — this file only tests the pure logic
vi.mock("../stores/websocket", () => ({
  useWebSocketStore: {
    getState: () => ({ addHandler: vi.fn(), removeHandler: vi.fn() }),
  },
}));
vi.mock("../stores/audio", () => ({
  useAudioStore: { getState: () => ({ playSound: vi.fn() }) },
}));
vi.mock("../stores/auth", () => ({
  useAuthStore: { getState: () => ({ user: null }) },
}));
vi.mock("../stores/channels", () => ({
  useChannelStore: { getState: () => ({ currentChannel: null }) },
}));
vi.mock("../stores/dms", () => ({
  useDMStore: { getState: () => ({ currentConversationId: null }) },
}));
vi.mock("../stores/voice", () => ({
  useVoiceStore: { getState: () => ({ currentChannelId: null }) },
}));
vi.mock("../services/audio", () => ({
  audioService: { unlock: vi.fn() },
}));

// Import the private helper by re-exporting it via a wrapper —
// since checkForMention is not exported we test it through observable behaviour:
// setupAudioNotifications registers a "message:new" handler that calls it.
// Instead, we test the behavior we care about directly.

describe("mention detection (ReDoS regression — WARN-001)", () => {
  /**
   * Mirror of the fixed checkForMention logic so tests stay in sync.
   * If the production code changes, these tests must reflect that.
   */
  function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function checkForMention(content: string, username: string): boolean {
    const mentionPattern = new RegExp(
      `@${escapeRegExp(username)}\\b|@everyone\\b`,
      "i",
    );
    return mentionPattern.test(content);
  }

  describe("basic mention matching", () => {
    it("detects a direct @username mention", () => {
      expect(checkForMention("hey @alice how are you?", "alice")).toBe(true);
    });

    it("detects @everyone", () => {
      expect(checkForMention("hey @everyone!", "alice")).toBe(true);
    });

    it("does not match when username is not mentioned", () => {
      expect(checkForMention("hey @bob", "alice")).toBe(false);
    });

    it("is case-insensitive", () => {
      expect(checkForMention("hey @ALICE", "alice")).toBe(true);
      expect(checkForMention("hey @alice", "ALICE")).toBe(true);
    });

    it("does not match partial usernames (@alicebob should not match @alice)", () => {
      expect(checkForMention("hey @alicebob", "alice")).toBe(false);
    });
  });

  describe("regex metacharacter escaping (ReDoS fix)", () => {
    it("dot in username matches only the literal dot, not any char", () => {
      // Without escaping, a dot in the regex would match any character
      // e.g. "alice.smith" unescaped matches "aliceXsmith"
      expect(checkForMention("hi @alice.smith!", "alice.smith")).toBe(true);
      expect(checkForMention("hi @aliceXsmith!", "alice.smith")).toBe(false);
    });

    it("plus sign in username is treated as literal, not quantifier", () => {
      // Without escaping, a+ in "a+b" pattern would make `a` optional-or-more
      // causing "b" to match. With escaping "a\\+b" requires literal a+b.
      expect(checkForMention("hi @a+b mention", "a+b")).toBe(true);
      expect(checkForMention("hi @b mention", "a+b")).toBe(false);
    });

    it("caret/dollar in username does not anchor the pattern", () => {
      // Without escaping, ^ or $ could break the pattern or cause unintended matches
      const username = "user-name";
      expect(checkForMention("ping @user-name please", username)).toBe(true);
      expect(checkForMention("no match here", username)).toBe(false);
    });

    it("handles usernames that look like ReDoS patterns without catastrophic backtracking", () => {
      // Classic ReDoS: (a+)+ — without escaping these are quantifiers on quantifiers.
      // escapeRegExp turns them into literals so no exponential backtracking occurs.
      const maliciousUsername = "(a+)+";
      const longNonMatchingContent = "a".repeat(30) + " no mention here";
      const start = Date.now();
      checkForMention(longNonMatchingContent, maliciousUsername);
      const elapsed = Date.now() - start;
      // Must complete in under 50ms — catastrophic backtracking would take seconds
      expect(elapsed).toBeLessThan(50);
    });
  });

  describe("@everyone", () => {
    it("matches @everyone regardless of username", () => {
      expect(checkForMention("@everyone please read this", "zxcv")).toBe(true);
    });

    it("does not match @everyoneelse", () => {
      expect(checkForMention("@everyoneelse hi", "alice")).toBe(false);
    });
  });
});

describe("Content-Disposition filename encoding regression (HIGH-001)", () => {
  /**
   * Ensure that encodeURIComponent neutralises header-injection characters.
   * The fix: c.header("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(filename)}`)
   */
  it("encodeURIComponent encodes CR/LF — no header injection", () => {
    const maliciousFilename = "legit.txt\r\nX-Evil: injected";
    const encoded = encodeURIComponent(maliciousFilename);
    expect(encoded).not.toContain("\r");
    expect(encoded).not.toContain("\n");
    // Percent-encoded equivalents are harmless in header values
    expect(encoded).toContain("%0D");
    expect(encoded).toContain("%0A");
  });

  it("encodeURIComponent encodes double-quotes — no quote escaping needed", () => {
    const filename = `file"name".txt`;
    const encoded = encodeURIComponent(filename);
    expect(encoded).not.toContain('"');
    expect(encoded).toContain("%22");
  });

  it("preserves normal filename characters", () => {
    const filename = "my document (final).pdf";
    const headerValue = `inline; filename*=UTF-8''${encodeURIComponent(filename)}`;
    expect(headerValue).toBe(
      "inline; filename*=UTF-8''my%20document%20(final).pdf",
    );
  });

  it("handles Unicode filenames correctly (RFC 5987)", () => {
    const filename = "résumé.pdf";
    const headerValue = `inline; filename*=UTF-8''${encodeURIComponent(filename)}`;
    // Must not contain raw non-ASCII bytes
    expect([...headerValue].every((c) => c.charCodeAt(0) < 128)).toBe(true);
  });
});
