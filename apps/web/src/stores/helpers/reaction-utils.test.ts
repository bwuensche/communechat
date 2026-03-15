import { describe, it, expect } from "vitest";
import type { ReactionSummary } from "@commune/types";
import {
  applyReactionAdd,
  applyReactionRemove,
  applyWSReactionAdded,
  applyWSReactionRemoved,
} from "./reaction-utils";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReaction(
  emoji: string,
  userIds: string[],
  hasReacted: boolean,
): ReactionSummary {
  return { emoji, count: userIds.length, userIds, hasReacted };
}

// ---------------------------------------------------------------------------
// applyReactionAdd
// ---------------------------------------------------------------------------

describe("applyReactionAdd", () => {
  it("adds a brand-new reaction when no reactions exist", () => {
    const result = applyReactionAdd([], "👍", "user-1");
    expect(result).toEqual([
      { emoji: "👍", count: 1, userIds: ["user-1"], hasReacted: true },
    ]);
  });

  it("adds a user to an existing emoji that others already reacted to", () => {
    const initial = [makeReaction("👍", ["user-2"], false)];
    const result = applyReactionAdd(initial, "👍", "user-1");
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      emoji: "👍",
      count: 2,
      userIds: ["user-2", "user-1"],
      hasReacted: true,
    });
  });

  it("is a no-op (returns same reference) when user already has the same emoji", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    const result = applyReactionAdd(initial, "👍", "user-1");
    expect(result).toBe(initial);
  });

  it("switches user from one emoji to another (remove old, add new)", () => {
    const initial = [
      makeReaction("👍", ["user-1"], true),
      makeReaction("❤️", ["user-2"], false),
    ];
    const result = applyReactionAdd(initial, "❤️", "user-1");

    // Old emoji should be gone (user-1 was the only one)
    expect(result.find((r) => r.emoji === "👍")).toBeUndefined();

    // New emoji should include user-1
    const heart = result.find((r) => r.emoji === "❤️")!;
    expect(heart.count).toBe(2);
    expect(heart.userIds).toContain("user-1");
    expect(heart.hasReacted).toBe(true);
  });

  it("decrements old emoji count when switching (other users remain)", () => {
    const initial = [makeReaction("👍", ["user-1", "user-2"], true)];
    const result = applyReactionAdd(initial, "❤️", "user-1");

    const thumbs = result.find((r) => r.emoji === "👍")!;
    expect(thumbs.count).toBe(1);
    expect(thumbs.userIds).toEqual(["user-2"]);
    expect(thumbs.hasReacted).toBe(false);

    const heart = result.find((r) => r.emoji === "❤️")!;
    expect(heart.count).toBe(1);
    expect(heart.hasReacted).toBe(true);
  });

  it("does not mutate the original reactions array", () => {
    const initial: ReactionSummary[] = [];
    applyReactionAdd(initial, "👍", "user-1");
    expect(initial).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// applyReactionRemove
// ---------------------------------------------------------------------------

describe("applyReactionRemove", () => {
  it("removes the entry entirely when user is the only reactor", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    const result = applyReactionRemove(initial, "👍", "user-1");
    expect(result).toHaveLength(0);
  });

  it("decrements count and removes userId when multiple users reacted", () => {
    const initial = [makeReaction("👍", ["user-1", "user-2"], true)];
    const result = applyReactionRemove(initial, "👍", "user-1");
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      emoji: "👍",
      count: 1,
      userIds: ["user-2"],
      hasReacted: false,
    });
  });

  it("is a no-op (returns same reference) when emoji not found", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    const result = applyReactionRemove(initial, "❤️", "user-1");
    expect(result).toBe(initial);
  });

  it("is a no-op (returns same reference) when hasReacted is false", () => {
    const initial = [makeReaction("👍", ["user-2"], false)];
    const result = applyReactionRemove(initial, "👍", "user-1");
    expect(result).toBe(initial);
  });

  it("does not mutate the original reactions array", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    applyReactionRemove(initial, "👍", "user-1");
    expect(initial).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// applyWSReactionAdded
// ---------------------------------------------------------------------------

describe("applyWSReactionAdded", () => {
  it("adds a new emoji entry when none exists", () => {
    const result = applyWSReactionAdded([], "👍", "user-1", "user-1");
    expect(result).toEqual([
      { emoji: "👍", count: 1, userIds: ["user-1"], hasReacted: true },
    ]);
  });

  it("sets hasReacted false when userId !== currentUserId", () => {
    const result = applyWSReactionAdded([], "👍", "user-2", "user-1");
    expect(result[0]!.hasReacted).toBe(false);
  });

  it("increments count when emoji already exists and user is new", () => {
    const initial = [makeReaction("👍", ["user-2"], false)];
    const result = applyWSReactionAdded(initial, "👍", "user-1", "user-1");
    expect(result[0]!.count).toBe(2);
    expect(result[0]!.hasReacted).toBe(true);
  });

  it("is a no-op (returns same reference) when user is already in userIds", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    const result = applyWSReactionAdded(initial, "👍", "user-1", "user-1");
    expect(result).toBe(initial);
  });

  it("handles undefined currentUserId without throwing", () => {
    const result = applyWSReactionAdded([], "👍", "user-1", undefined);
    expect(result[0]!.hasReacted).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// applyWSReactionRemoved
// ---------------------------------------------------------------------------

describe("applyWSReactionRemoved", () => {
  it("removes entry entirely when count reaches 0", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    const result = applyWSReactionRemoved(initial, "👍", "user-1", "user-1");
    expect(result).toHaveLength(0);
  });

  it("decrements count and filters userId", () => {
    const initial = [makeReaction("👍", ["user-1", "user-2"], true)];
    const result = applyWSReactionRemoved(initial, "👍", "user-1", "user-1");
    expect(result[0]!.count).toBe(1);
    expect(result[0]!.userIds).toEqual(["user-2"]);
    expect(result[0]!.hasReacted).toBe(false);
  });

  it("keeps hasReacted true when a different user is removed and current user still reacted", () => {
    const initial = [makeReaction("👍", ["user-1", "user-2"], true)];
    const result = applyWSReactionRemoved(initial, "👍", "user-2", "user-1");
    expect(result[0]!.hasReacted).toBe(true);
  });

  it("is a no-op (returns same reference) when emoji not found", () => {
    const initial = [makeReaction("👍", ["user-1"], true)];
    const result = applyWSReactionRemoved(initial, "❤️", "user-1", "user-1");
    expect(result).toBe(initial);
  });

  it("handles undefined currentUserId without throwing", () => {
    const initial = [makeReaction("👍", ["user-1", "user-2"], false)];
    const result = applyWSReactionRemoved(initial, "👍", "user-1", undefined);
    expect(result[0]!.count).toBe(1);
  });
});
