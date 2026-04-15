/**
 * Tests for the F063 artifact event bus and the WS event normalizer.
 *
 * Covers:
 *   - `tryNormalizeArtifactEvent` recognizes the three F063 event types and
 *     returns null for everything else (including message:new).
 *   - Subscribers receive dispatched events for their artifactId only.
 *   - `getCachedLock` reflects lock_acquired / lock_released state.
 *   - Unsubscribe removes a handler without affecting siblings.
 *   - Subscriber errors do NOT break the dispatch loop.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { tryNormalizeArtifactEvent } from "../src/inbound.js";
import {
  subscribeToArtifact,
  dispatchArtifactEvent,
  getCachedLock,
  _resetArtifactEvents,
} from "../src/artifact-events.js";
import type {
  ArtifactLockAcquiredEvent,
  ArtifactLockReleasedEvent,
  ArtifactUpdatedEvent,
} from "../src/types/plugin-sdk.js";

describe("tryNormalizeArtifactEvent", () => {
  it("normalizes artifact:lock_acquired with all fields", () => {
    const raw = {
      type: "artifact:lock_acquired",
      artifactId: "art-1",
      serverId: "srv-1",
      channelId: "chan-1",
      editorId: "user-2",
      acquiredAt: "2026-04-15T12:00:00.000Z",
      pttl: 60000,
    };
    const evt = tryNormalizeArtifactEvent(raw) as ArtifactLockAcquiredEvent;
    expect(evt).not.toBeNull();
    expect(evt.type).toBe("artifact:lock_acquired");
    expect(evt.artifactId).toBe("art-1");
    expect(evt.editorId).toBe("user-2");
    expect(evt.pttl).toBe(60000);
  });

  it("normalizes artifact:lock_released", () => {
    const raw = {
      type: "artifact:lock_released",
      artifactId: "art-1",
      editorId: "user-2",
    };
    const evt = tryNormalizeArtifactEvent(raw) as ArtifactLockReleasedEvent;
    expect(evt).not.toBeNull();
    expect(evt.type).toBe("artifact:lock_released");
    expect(evt.artifactId).toBe("art-1");
  });

  it("normalizes artifact:updated with versionNumber + contentChanged", () => {
    const raw = {
      type: "artifact:updated",
      artifactId: "art-1",
      updatedAt: "2026-04-15T12:05:00.000Z",
      editorId: "user-2",
      versionNumber: 3,
      contentChanged: true,
    };
    const evt = tryNormalizeArtifactEvent(raw) as ArtifactUpdatedEvent;
    expect(evt).not.toBeNull();
    expect(evt.type).toBe("artifact:updated");
    expect(evt.versionNumber).toBe(3);
    expect(evt.contentChanged).toBe(true);
  });

  it("returns null for message events", () => {
    expect(
      tryNormalizeArtifactEvent({ type: "message:new", id: "m1" }),
    ).toBeNull();
    expect(tryNormalizeArtifactEvent({ type: "reaction:added" })).toBeNull();
  });

  it("returns null when artifactId is missing", () => {
    expect(
      tryNormalizeArtifactEvent({
        type: "artifact:lock_acquired",
        editorId: "user-2",
        acquiredAt: "2026-04-15T12:00:00.000Z",
        pttl: 60000,
      }),
    ).toBeNull();
  });
});

describe("artifact-events bus", () => {
  beforeEach(() => {
    _resetArtifactEvents();
  });

  it("fans out dispatched events to subscribers of the target artifact only", () => {
    const handlerA = vi.fn();
    const handlerB = vi.fn();
    subscribeToArtifact("art-1", handlerA);
    subscribeToArtifact("art-2", handlerB);

    const evt: ArtifactUpdatedEvent = {
      type: "artifact:updated",
      artifactId: "art-1",
      updatedAt: "2026-04-15T12:00:00.000Z",
      editorId: "user-2",
      versionNumber: 2,
      contentChanged: true,
    };
    dispatchArtifactEvent(evt);

    expect(handlerA).toHaveBeenCalledWith(evt);
    expect(handlerB).not.toHaveBeenCalled();
  });

  it("unsubscribe removes one handler without affecting siblings", () => {
    const handlerA = vi.fn();
    const handlerB = vi.fn();
    const unsubA = subscribeToArtifact("art-1", handlerA);
    subscribeToArtifact("art-1", handlerB);

    unsubA();
    dispatchArtifactEvent({
      type: "artifact:updated",
      artifactId: "art-1",
      updatedAt: "2026-04-15T12:00:00.000Z",
      editorId: "user-2",
      versionNumber: 2,
      contentChanged: false,
    });

    expect(handlerA).not.toHaveBeenCalled();
    expect(handlerB).toHaveBeenCalledTimes(1);
  });

  it("swallows subscriber errors so dispatch continues to other subscribers", () => {
    const bad = vi.fn(() => {
      throw new Error("handler exploded");
    });
    const good = vi.fn();
    subscribeToArtifact("art-1", bad);
    subscribeToArtifact("art-1", good);

    expect(() =>
      dispatchArtifactEvent({
        type: "artifact:updated",
        artifactId: "art-1",
        updatedAt: "2026-04-15T12:00:00.000Z",
        editorId: "user-2",
        versionNumber: 2,
        contentChanged: false,
      }),
    ).not.toThrow();
    expect(bad).toHaveBeenCalled();
    expect(good).toHaveBeenCalled();
  });
});

describe("artifact lock cache", () => {
  beforeEach(() => {
    _resetArtifactEvents();
  });

  it("populates on lock_acquired and evicts on lock_released", () => {
    expect(getCachedLock("art-1")).toBeUndefined();

    dispatchArtifactEvent({
      type: "artifact:lock_acquired",
      artifactId: "art-1",
      editorId: "user-2",
      acquiredAt: "2026-04-15T12:00:00.000Z",
      pttl: 60000,
    });

    const cached = getCachedLock("art-1");
    expect(cached).toBeDefined();
    expect(cached?.editorId).toBe("user-2");
    expect(cached?.pttl).toBe(60000);

    dispatchArtifactEvent({
      type: "artifact:lock_released",
      artifactId: "art-1",
      editorId: "user-2",
    });

    expect(getCachedLock("art-1")).toBeUndefined();
  });

  it("updated events do NOT clear the cache (lock can survive a save)", () => {
    dispatchArtifactEvent({
      type: "artifact:lock_acquired",
      artifactId: "art-1",
      editorId: "user-2",
      acquiredAt: "2026-04-15T12:00:00.000Z",
      pttl: 60000,
    });
    dispatchArtifactEvent({
      type: "artifact:updated",
      artifactId: "art-1",
      updatedAt: "2026-04-15T12:05:00.000Z",
      editorId: "user-2",
      versionNumber: 2,
      contentChanged: true,
    });
    expect(getCachedLock("art-1")).toBeDefined();
  });
});
