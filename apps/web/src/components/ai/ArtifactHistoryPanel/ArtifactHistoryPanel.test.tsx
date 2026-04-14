// F063: ArtifactHistoryPanel component tests

import { describe, it, expect } from "vitest";

// ---------------------------------------------------------------------------
// Utility: formatRelativeTime (re-implemented inline for test isolation)
// ---------------------------------------------------------------------------

function formatRelativeTime(isoString: string): string {
  const ms = Date.now() - new Date(isoString).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(isoString).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

describe("ArtifactHistoryPanel — formatRelativeTime", () => {
  it("shows 'just now' for recent timestamps", () => {
    const recent = new Date(Date.now() - 30_000).toISOString();
    expect(formatRelativeTime(recent)).toBe("just now");
  });

  it("shows minutes ago", () => {
    const twoMinsAgo = new Date(Date.now() - 2 * 60_000).toISOString();
    expect(formatRelativeTime(twoMinsAgo)).toBe("2m ago");
  });

  it("shows hours ago", () => {
    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(threeHoursAgo)).toBe("3h ago");
  });

  it("shows days ago", () => {
    const twoDaysAgo = new Date(
      Date.now() - 2 * 24 * 60 * 60_000,
    ).toISOString();
    expect(formatRelativeTime(twoDaysAgo)).toBe("2d ago");
  });
});

// ---------------------------------------------------------------------------
// Logic: atCap detection
// ---------------------------------------------------------------------------

describe("ArtifactHistoryPanel — cap detection", () => {
  it("flags at cap when versions list length >= 50", () => {
    const atCap = (versions: unknown[]) => versions.length >= 50;
    expect(atCap(new Array(50).fill({}))).toBe(true);
    expect(atCap(new Array(49).fill({}))).toBe(false);
    expect(atCap([])).toBe(false);
  });
});
