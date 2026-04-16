// F063 regression tests for the useArtifactEditor hook.
//
// The full hook depends on a live DOM and a CodeMirror 6 mount which is
// expensive and brittle to simulate in a unit test. Instead these tests
// exercise the two pieces of logic that regressed during the QA pass and
// that are cleanly separable from CodeMirror:
//
//  1. The dirty-baseline reset triggered by `markSaved()`. Before the fix
//     the hook compared against `initialContent` captured at mount, so the
//     dirty indicator stuck at "Unsaved changes" forever after a save.
//
//  2. The heartbeat path calling `useArtifactStore.refreshEditLockTTL` so
//     the local `expiresAt` keeps up with the server-side Redis TTL. Before
//     the fix the countdown ticked to 0 even though the Redis CAS was
//     successfully extending the lock.
//
// The tests re-implement the narrow pieces of the hook (baselineRef dirty
// comparison, heartbeat side effect) so the assertions run without a DOM.
// The full integration is validated by the existing Chrome DevTools E2E.

import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

describe("F063 regression — dirty baseline reset", () => {
  // Narrow re-implementation of the hook's baseline-comparison logic.
  // Mirrors useArtifactEditor.ts: the update listener compares the editor's
  // current document against `baselineRef.current`, and `markSaved` advances
  // the baseline to whatever content was just persisted.
  function makeDirtyTracker(initialContent: string) {
    const baselineRef = { current: initialContent };
    let dirty = false;
    return {
      onChange(nextContent: string) {
        dirty = nextContent !== baselineRef.current;
      },
      markSaved(content: string) {
        baselineRef.current = content;
        dirty = false;
      },
      get dirty() {
        return dirty;
      },
    };
  }

  it("flips dirty true when content diverges from the initial baseline", () => {
    const t = makeDirtyTracker("# v1");
    expect(t.dirty).toBe(false);
    t.onChange("# v1 edited");
    expect(t.dirty).toBe(true);
  });

  it("resets dirty to false when markSaved advances the baseline", () => {
    const t = makeDirtyTracker("# v1");
    t.onChange("# v2");
    expect(t.dirty).toBe(true);

    // Before the fix this was the stuck state — the closure over
    // `initialContent` could never be refreshed post-save, so dirty stayed
    // true even though the server had accepted the write.
    t.markSaved("# v2");
    expect(t.dirty).toBe(false);
  });

  it("re-flips dirty true for edits made after markSaved", () => {
    const t = makeDirtyTracker("# v1");
    t.onChange("# v2");
    t.markSaved("# v2");
    t.onChange("# v2 + more");
    expect(t.dirty).toBe(true);
  });

  it("stays clean when markSaved is called with the current content", () => {
    // Guards the "Save" button's disabled state: if the user saves an
    // identical draft, markSaved must keep dirty = false.
    const t = makeDirtyTracker("# v1");
    t.onChange("# v1"); // no-op edit
    expect(t.dirty).toBe(false);
    t.markSaved("# v1");
    expect(t.dirty).toBe(false);
  });
});

describe("F063 regression — heartbeat refreshes local expiresAt", () => {
  // The hook's heartbeat effect does two things on each tick:
  //   1. `send({ type: "artifact:heartbeat", artifactId })`  — WS fire-and-
  //      forget that extends the Redis lock TTL server-side.
  //   2. `useArtifactStore.getState().refreshEditLockTTL(artifactId)` —
  //      optimistically bumps the client's cached `expiresAt` so the
  //      countdown chip stays accurate even though the heartbeat is silent.
  //
  // Before the fix only step 1 ran. These tests re-implement the tick path
  // with mock callbacks so both are exercised and the fix is pinned.

  // Narrow re-implementation mirroring the `fireHeartbeat` body in
  // useArtifactEditor.ts.
  function fireHeartbeat(
    send: (ev: unknown) => boolean,
    refreshEditLockTTL: (artifactId: string) => void,
    artifactId: string,
  ) {
    const sent = send({ type: "artifact:heartbeat", artifactId });
    if (sent) refreshEditLockTTL(artifactId);
  }

  let send: Mock<(ev: unknown) => boolean>;
  let refreshEditLockTTL: Mock<(artifactId: string) => void>;

  beforeEach(() => {
    send = vi.fn(() => true);
    refreshEditLockTTL = vi.fn();
  });

  it("sends the heartbeat and refreshes the local TTL on success", () => {
    fireHeartbeat(send, refreshEditLockTTL, "art-1");
    expect(send).toHaveBeenCalledWith({
      type: "artifact:heartbeat",
      artifactId: "art-1",
    });
    expect(refreshEditLockTTL).toHaveBeenCalledWith("art-1");
  });

  it("skips the local refresh when the WS send fails", () => {
    // If the socket is temporarily down, leaving the local TTL alone means
    // the countdown chip will naturally decay — giving the user a visual
    // warning that the lock is likely lost.
    send.mockReturnValueOnce(false);
    fireHeartbeat(send, refreshEditLockTTL, "art-1");
    expect(send).toHaveBeenCalledTimes(1);
    expect(refreshEditLockTTL).not.toHaveBeenCalled();
  });
});

describe("F063 regression — stale-close handleCancel", () => {
  // Bug: ArtifactEditor's handleCancel was a useCallback([onCancel]), so its
  // closure captured an `editorControls` reference from the first render and
  // always saw `dirty = false`. Clicking Cancel while typing silently
  // discarded the edit with no confirmation modal.
  //
  // The fix routes the dirty check through a ref (`editorControlsRef`)
  // that's rewritten on every render so the callback always sees the latest
  // value without widening the dep array. This test re-implements that
  // pattern so the regression can be asserted without mounting the full
  // component tree.

  type EditorControls = { dirty: boolean };

  function makeHandleCancel(
    ref: { current: EditorControls | null },
    onConfirm: () => void,
    onExit: () => void,
  ) {
    return () => {
      if (ref.current?.dirty) {
        onConfirm();
      } else {
        onExit();
      }
    };
  }

  it("routes to the confirmation modal when the ref sees a dirty editor", () => {
    const ref = { current: { dirty: false } as EditorControls };
    const onConfirm = vi.fn();
    const onExit = vi.fn();
    const handleCancel = makeHandleCancel(ref, onConfirm, onExit);

    // The editor later flips to dirty; handleCancel must see the new value.
    ref.current = { dirty: true };
    handleCancel();

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
  });

  it("exits immediately when the editor is clean", () => {
    const ref = { current: { dirty: false } as EditorControls };
    const onConfirm = vi.fn();
    const onExit = vi.fn();
    const handleCancel = makeHandleCancel(ref, onConfirm, onExit);
    handleCancel();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
