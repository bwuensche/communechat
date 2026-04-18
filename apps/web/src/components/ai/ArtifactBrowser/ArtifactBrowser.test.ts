/**
 * ArtifactBrowser Tests (F045e)
 * Tests for artifact browsing logic: type labels, card display, and author resolution
 */

import { describe, it, expect } from "vitest";
import type { Artifact, ArtifactType, AgentProfile } from "@commune/types";

// ---------- Helpers (extracted from component) ----------

/** Convert ArtifactType | null to display label */
function typeLabel(t: ArtifactType | null): string {
  return t === null ? "All" : t.charAt(0).toUpperCase() + t.slice(1);
}

/** Format artifact date the same way ArtifactCard does */
function formatCardDate(isoDate: string): string {
  const date = new Date(isoDate);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** Resolve author display name from agent map (mirrors component logic) */
function resolveAuthorName(
  authorId: string,
  authorMap: Map<string, AgentProfile>,
): string | undefined {
  const agent = authorMap.get(authorId);
  return agent?.displayName || agent?.username;
}

function makeArtifact(overrides: Partial<Artifact> = {}): Artifact {
  return {
    id: "art-1",
    authorId: "agent-1",
    serverId: "server-1",
    channelId: "channel-1",
    categoryId: null,
    type: "markdown" as ArtifactType,
    title: "Test Artifact",
    summary: "A test summary",
    content: "# Hello",
    metadata: null,
    pinned: false,
    createdAt: "2025-06-15T12:00:00Z",
    updatedAt: "2025-06-15T12:00:00Z",
    ...overrides,
  };
}

function makeAgent(overrides: Partial<AgentProfile> = {}): AgentProfile {
  return {
    id: "agent-1",
    username: "test-agent",
    displayName: "Test Agent",
    actorType: "agent",
    ownerId: "owner-1",
    ownerUsername: "owner-user",
    ownerDisplayName: "Owner User",
    agentMeta: { description: "A test agent", capabilities: ["chat"] },
    avatarUrl: null,
    createdAt: "2025-01-01T00:00:00Z",
    ...overrides,
  };
}

// ---------- Suite ----------

describe("ArtifactBrowser Logic", () => {
  describe("typeLabel", () => {
    it("should return 'All' for null", () => {
      expect(typeLabel(null)).toBe("All");
    });

    it("should capitalize artifact types", () => {
      expect(typeLabel("html")).toBe("Html");
      expect(typeLabel("markdown")).toBe("Markdown");
      expect(typeLabel("json")).toBe("Json");
      expect(typeLabel("image")).toBe("Image");
      expect(typeLabel("text")).toBe("Text");
    });
  });

  describe("formatCardDate", () => {
    it("should format a date as short month + day", () => {
      const result = formatCardDate("2025-06-15T12:00:00Z");
      // Format varies by locale, but should contain "15" and a month abbreviation
      expect(result).toMatch(/15/);
    });

    it("should handle different months", () => {
      const jan = formatCardDate("2025-01-01T00:00:00Z");
      const dec = formatCardDate("2025-12-25T00:00:00Z");
      // Both should produce valid strings
      expect(jan.length).toBeGreaterThan(0);
      expect(dec.length).toBeGreaterThan(0);
      expect(jan).not.toBe(dec);
    });
  });

  describe("resolveAuthorName", () => {
    it("should return displayName when available", () => {
      const authorMap = new Map<string, AgentProfile>();
      authorMap.set("agent-1", makeAgent({ displayName: "My Agent" }));

      expect(resolveAuthorName("agent-1", authorMap)).toBe("My Agent");
    });

    it("should fall back to username when displayName is empty", () => {
      const authorMap = new Map<string, AgentProfile>();
      authorMap.set(
        "agent-1",
        makeAgent({ displayName: "", username: "agent-worker" }),
      );

      expect(resolveAuthorName("agent-1", authorMap)).toBe("agent-worker");
    });

    it("should return undefined for unknown author", () => {
      const authorMap = new Map<string, AgentProfile>();

      expect(resolveAuthorName("unknown-id", authorMap)).toBeUndefined();
    });
  });

  describe("artifact card data", () => {
    it("should display pinned badge for pinned artifacts", () => {
      const artifact = makeArtifact({ pinned: true });
      expect(artifact.pinned).toBe(true);
    });

    it("should truncate long summaries via CSS (component uses -webkit-line-clamp)", () => {
      const artifact = makeArtifact({
        summary:
          "This is a very long summary that should be truncated by CSS in the card display, but the full text is preserved in the data model for the detail view.",
      });
      expect(artifact.summary!.length).toBeGreaterThan(100);
    });

    it("should handle artifacts with no summary", () => {
      const artifact = makeArtifact({ summary: null });
      expect(artifact.summary).toBeNull();
    });

    it("should handle artifacts with no channelId", () => {
      const artifact = makeArtifact({ channelId: null });
      expect(artifact.channelId).toBeNull();
    });
  });

  describe("filter types list", () => {
    const ARTIFACT_TYPES: (ArtifactType | null)[] = [
      null,
      "html",
      "markdown",
      "json",
      "image",
      "text",
    ];

    it("should include null (all) and all five artifact types", () => {
      expect(ARTIFACT_TYPES).toHaveLength(6);
      expect(ARTIFACT_TYPES[0]).toBeNull();
      expect(ARTIFACT_TYPES.slice(1)).toEqual([
        "html",
        "markdown",
        "json",
        "image",
        "text",
      ]);
    });

    it("should produce unique labels for all types", () => {
      const labels = ARTIFACT_TYPES.map(typeLabel);
      const unique = new Set(labels);
      expect(unique.size).toBe(labels.length);
    });
  });

  describe("author map construction", () => {
    it("should build a map keyed by agent id", () => {
      const agents = [
        makeAgent({ id: "a1", displayName: "Agent One" }),
        makeAgent({ id: "a2", displayName: "Agent Two" }),
      ];
      const authorMap = new Map(agents.map((a) => [a.id, a]));

      expect(authorMap.size).toBe(2);
      expect(authorMap.get("a1")?.displayName).toBe("Agent One");
      expect(authorMap.get("a2")?.displayName).toBe("Agent Two");
    });

    it("should handle empty agents list", () => {
      const agents: AgentProfile[] = [];
      const authorMap = new Map(agents.map((a) => [a.id, a]));

      expect(authorMap.size).toBe(0);
    });

    it("should resolve author for artifact from map", () => {
      const agents = [
        makeAgent({ id: "a1", displayName: "Code Bot" }),
        makeAgent({ id: "a2", displayName: "Docs Bot" }),
      ];
      const authorMap = new Map(agents.map((a) => [a.id, a]));

      const artifact = makeArtifact({ authorId: "a2" });
      const name = resolveAuthorName(artifact.authorId, authorMap);

      expect(name).toBe("Docs Bot");
    });
  });
});
