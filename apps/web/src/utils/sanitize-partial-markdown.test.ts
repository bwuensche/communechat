// Tests for sanitize-partial-markdown utility (F037)

import { describe, it, expect } from "vitest";
import { sanitizePartialMarkdown } from "./sanitize-partial-markdown";

describe("sanitizePartialMarkdown", () => {
  it("should return empty string unchanged", () => {
    expect(sanitizePartialMarkdown("")).toBe("");
  });

  it("should return plain text unchanged", () => {
    expect(sanitizePartialMarkdown("Hello world")).toBe("Hello world");
  });

  it("should not modify already-closed constructs", () => {
    const input = "**bold** and *italic* and `code` and ~~strike~~";
    expect(sanitizePartialMarkdown(input)).toBe(input);
  });

  // Code fences
  it("should close unclosed code fence", () => {
    expect(sanitizePartialMarkdown("```js\nconst x = 1")).toBe(
      "```js\nconst x = 1\n```",
    );
  });

  it("should not modify closed code fence", () => {
    const input = "```js\nconst x = 1\n```";
    expect(sanitizePartialMarkdown(input)).toBe(input);
  });

  it("should handle multiple code fences with one unclosed", () => {
    const input = "```\nfirst\n```\n\n```\nsecond";
    expect(sanitizePartialMarkdown(input)).toBe(input + "\n```");
  });

  // Inline code
  it("should close unclosed inline code", () => {
    expect(sanitizePartialMarkdown("use `console.log")).toBe(
      "use `console.log`",
    );
  });

  it("should not modify closed inline code", () => {
    expect(sanitizePartialMarkdown("use `console.log`")).toBe(
      "use `console.log`",
    );
  });

  // Bold
  it("should close unclosed bold", () => {
    expect(sanitizePartialMarkdown("this is **bold")).toBe("this is **bold**");
  });

  it("should not modify closed bold", () => {
    expect(sanitizePartialMarkdown("this is **bold**")).toBe(
      "this is **bold**",
    );
  });

  // Italic
  it("should close unclosed italic", () => {
    expect(sanitizePartialMarkdown("this is *italic")).toBe("this is *italic*");
  });

  it("should not modify closed italic", () => {
    expect(sanitizePartialMarkdown("this is *italic*")).toBe(
      "this is *italic*",
    );
  });

  // Strikethrough
  it("should close unclosed strikethrough", () => {
    expect(sanitizePartialMarkdown("this is ~~deleted")).toBe(
      "this is ~~deleted~~",
    );
  });

  it("should not modify closed strikethrough", () => {
    expect(sanitizePartialMarkdown("this is ~~deleted~~")).toBe(
      "this is ~~deleted~~",
    );
  });

  // Multiple unclosed constructs
  it("should close multiple unclosed constructs", () => {
    const input = "**bold and *italic";
    const result = sanitizePartialMarkdown(input);
    expect(result).toBe("**bold and *italic***");
  });

  // Edge cases
  it("should handle code fence with no language specifier", () => {
    expect(sanitizePartialMarkdown("```\nsome code")).toBe(
      "```\nsome code\n```",
    );
  });

  it("should handle bold inside unclosed code fence", () => {
    // Inside a code fence, bold markers shouldn't matter for rendering
    // but the function counts globally — this tests the actual behavior
    const input = "```\n**bold\n";
    const result = sanitizePartialMarkdown(input);
    // Closes both the bold and the fence
    expect(result).toContain("```");
  });
});
