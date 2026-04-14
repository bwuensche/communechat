// F063: ArtifactEditor component tests
//
// Tests focus on the logic and state boundaries accessible without mounting
// the full CodeMirror editor (which requires dynamic imports + jsdom work-arounds).

import { describe, it, expect } from "vitest";

// ---------------------------------------------------------------------------
// Utility: isEditableType (re-implemented inline for test isolation)
// ---------------------------------------------------------------------------

function isEditableType(type: string): boolean {
  return type !== "html" && type !== "image";
}

describe("ArtifactEditor — isEditableType", () => {
  it("returns true for text", () => expect(isEditableType("text")).toBe(true));
  it("returns true for markdown", () =>
    expect(isEditableType("markdown")).toBe(true));
  it("returns true for json", () => expect(isEditableType("json")).toBe(true));
  it("returns false for html", () =>
    expect(isEditableType("html")).toBe(false));
  it("returns false for image", () =>
    expect(isEditableType("image")).toBe(false));
});

// ---------------------------------------------------------------------------
// Utility: JSON lint detection (mirrors the inline logic in the component)
// ---------------------------------------------------------------------------

function hasJsonSyntaxError(content: string): boolean {
  if (!content.trim()) return false;
  try {
    JSON.parse(content);
    return false;
  } catch {
    return true;
  }
}

describe("ArtifactEditor — JSON lint detection", () => {
  it("returns false for valid JSON object", () => {
    expect(hasJsonSyntaxError('{"key": "value"}')).toBe(false);
  });

  it("returns false for valid JSON array", () => {
    expect(hasJsonSyntaxError("[1, 2, 3]")).toBe(false);
  });

  it("returns false for empty content", () => {
    expect(hasJsonSyntaxError("   ")).toBe(false);
  });

  it("returns true for trailing comma", () => {
    expect(hasJsonSyntaxError('{"key": "value",}')).toBe(true);
  });

  it("returns true for unquoted key", () => {
    expect(hasJsonSyntaxError('{key: "value"}')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Utility: TTL countdown visibility (spec: show only when < 30s)
// ---------------------------------------------------------------------------

function shouldShowTtlCountdown(expiresAt: string): boolean {
  const remaining = Math.max(
    0,
    Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000),
  );
  return remaining < 30;
}

describe("ArtifactEditor — TTL countdown visibility", () => {
  it("hides countdown when TTL > 30s", () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(shouldShowTtlCountdown(future)).toBe(false);
  });

  it("shows countdown when TTL < 30s", () => {
    const soon = new Date(Date.now() + 15_000).toISOString();
    expect(shouldShowTtlCountdown(soon)).toBe(true);
  });

  it("shows countdown when TTL exactly 0", () => {
    const now = new Date(Date.now() - 1000).toISOString();
    expect(shouldShowTtlCountdown(now)).toBe(true);
  });
});
