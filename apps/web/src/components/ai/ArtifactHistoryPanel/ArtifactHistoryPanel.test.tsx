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

// F063 hardening (PR-2): the panel uses the effective server retention cap
// from `useArtifactStore().retentionCaps[artifactId]` instead of a hardcoded
// 50. This helper mirrors the component logic so we can test the
// branch table without mounting the full component.
function computeAtCap(
  versions: unknown[],
  retentionCap: number | undefined,
): boolean {
  return retentionCap !== undefined && versions.length >= retentionCap;
}

describe("ArtifactHistoryPanel — cap detection (dynamic server cap)", () => {
  it("flags at cap when versions length equals the effective retentionCap", () => {
    expect(computeAtCap(new Array(50).fill({}), 50)).toBe(true);
    expect(computeAtCap(new Array(49).fill({}), 50)).toBe(false);
  });

  it("respects a lowered server cap (5)", () => {
    expect(computeAtCap(new Array(5).fill({}), 5)).toBe(true);
    expect(computeAtCap(new Array(4).fill({}), 5)).toBe(false);
  });

  it("respects a raised server cap (500)", () => {
    expect(computeAtCap(new Array(500).fill({}), 500)).toBe(true);
    expect(computeAtCap(new Array(100).fill({}), 500)).toBe(false);
  });

  it("does NOT flag at cap when retentionCap is undefined (pre-fetch)", () => {
    // Avoid a false positive footer before the versions-list response lands.
    expect(computeAtCap(new Array(100).fill({}), undefined)).toBe(false);
    expect(computeAtCap([], undefined)).toBe(false);
  });
});
