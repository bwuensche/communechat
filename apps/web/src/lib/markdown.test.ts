import { describe, it, expect } from "vitest";
import {
  stripMarkdown,
  hasMentions,
  mentionsEveryone,
  extractMentions,
} from "./markdown";

describe("stripMarkdown", () => {
  it("removes bold", () => {
    expect(stripMarkdown("**bold** text")).toBe("bold text");
  });

  it("removes italic", () => {
    expect(stripMarkdown("*italic* text")).toBe("italic text");
  });

  it("removes strikethrough", () => {
    expect(stripMarkdown("~~struck~~ text")).toBe("struck text");
  });

  it("removes inline code", () => {
    expect(stripMarkdown("`code` text")).toBe("text");
  });

  it("removes code blocks", () => {
    expect(stripMarkdown("```\ncode\n```\ntext")).toBe("text");
  });

  it("removes links, keeps text", () => {
    expect(stripMarkdown("[click here](https://example.com)")).toBe(
      "click here",
    );
  });

  it("removes heading markers", () => {
    expect(stripMarkdown("# Hello\n## World")).toBe("Hello World");
  });

  it("removes images, keeps alt text", () => {
    expect(stripMarkdown("![alt text](https://example.com/img.png)")).toBe(
      "alt text",
    );
  });

  it("collapses whitespace", () => {
    expect(stripMarkdown("  lots   of   spaces  ")).toBe("lots of spaces");
  });
});

describe("hasMentions", () => {
  it("returns true for @username", () => {
    expect(hasMentions("hey @alice")).toBe(true);
  });

  it("returns true for @everyone", () => {
    expect(hasMentions("hey @everyone")).toBe(true);
  });

  it("returns false for no mentions", () => {
    expect(hasMentions("hey there")).toBe(false);
  });

  it("returns false for email-like text", () => {
    expect(hasMentions("email@")).toBe(false);
  });
});

describe("mentionsEveryone", () => {
  it("returns true for @everyone", () => {
    expect(mentionsEveryone("hey @everyone")).toBe(true);
  });

  it("returns true for @all (alias)", () => {
    expect(mentionsEveryone("hey @all")).toBe(true);
  });

  it("returns true for @ALL (case-insensitive)", () => {
    expect(mentionsEveryone("hey @ALL")).toBe(true);
  });

  it("returns false for @allen (word-boundary)", () => {
    expect(mentionsEveryone("hey @allen")).toBe(false);
  });

  it("returns false for other mentions", () => {
    expect(mentionsEveryone("hey @alice")).toBe(false);
  });
});

describe("extractMentions", () => {
  it("extracts usernames", () => {
    expect(extractMentions("hey @alice and @bob")).toEqual(["alice", "bob"]);
  });

  it("excludes @everyone", () => {
    expect(extractMentions("@everyone @alice")).toEqual(["alice"]);
  });

  it("excludes @all (alias)", () => {
    expect(extractMentions("@all @alice")).toEqual(["alice"]);
  });

  it("returns empty for no mentions", () => {
    expect(extractMentions("hello world")).toEqual([]);
  });
});
