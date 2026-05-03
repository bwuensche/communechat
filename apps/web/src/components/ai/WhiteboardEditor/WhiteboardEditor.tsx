// F066: WhiteboardEditor — realtime CRDT-backed drawing surface.
//
// Mounts tldraw inside a sealed Y.Doc replica wired to the gateway via
// `whiteboard-sync.ts`. Outbound drawing produces Yjs updates that are
// fanned out to peer clients; inbound updates apply to the local Y.Doc and
// drive tldraw through a thin Y.Map ↔ tldraw store binding.
//
// Versioning: F063's snapshot model is reused. The "Save snapshot" button
// posts the encoded `Y.encodeStateAsUpdate` + the rendered tldraw scene as
// the artifact's content envelope, and the gateway's idle scheduler does
// the same on 60s of inactivity.
//
// Layout: full-bleed canvas inside the artifact panel, with a thin top bar
// for status and the snapshot button.

import {
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
  useId,
} from "react";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { Tldraw, createTLStore, defaultShapeUtils } from "tldraw";
import "tldraw/tldraw.css";
import type { Editor } from "tldraw";
import type { Artifact, WhiteboardContentEnvelope } from "@commune/types";
import {
  openWhiteboardSync,
  type WhiteboardSyncSession,
} from "../../../lib/whiteboard-sync";
import { bindTldrawToYjs } from "./y-tldraw-binding";
import styles from "./WhiteboardEditor.module.css";

interface WhiteboardEditorProps {
  artifact: Artifact;
  /** Save the current scene as a new version snapshot (called on the toolbar Save button). */
  onSave: (envelope: WhiteboardContentEnvelope) => Promise<void>;
}

/** Random origin id per editor mount, used for echo suppression on inbound ops. */
function makeOriginClientId(): string {
  return `wb-${Math.random().toString(36).slice(2, 10)}`;
}

export function WhiteboardEditor({ artifact, onSave }: WhiteboardEditorProps) {
  const titleId = useId();
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const editorRef = useRef<Editor | null>(null);

  // One Y.Doc per artifact mount. Recreating per mount keeps reset semantics
  // simple (close the editor → drop the doc); reconnect cycles share the
  // doc inside a single mount.
  const doc = useMemo(() => {
    const d = new Y.Doc();
    if (artifact.content) {
      try {
        const envelope = JSON.parse(
          artifact.content,
        ) as Partial<WhiteboardContentEnvelope>;
        if (envelope.yjsState) {
          const bytes = Uint8Array.from(atob(envelope.yjsState), (c) =>
            c.charCodeAt(0),
          );
          Y.applyUpdate(d, bytes);
        }
      } catch {
        // Empty / malformed envelope — start with an empty doc.
      }
    }
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifact.id]);

  const awareness = useMemo(() => new Awareness(doc), [doc]);
  const originClientId = useMemo(makeOriginClientId, []);

  // tldraw store — created once per mount.
  const store = useMemo(
    () => createTLStore({ shapeUtils: defaultShapeUtils }),
    [],
  );

  // Bind Yjs ↔ tldraw store, then open the WS sync session.
  const sessionRef = useRef<WhiteboardSyncSession | null>(null);
  useEffect(() => {
    const unbindBinding = bindTldrawToYjs(store, doc);

    const session = openWhiteboardSync({
      artifactId: artifact.id,
      doc,
      awareness,
      originClientId,
      onSnapshotSaved: (versionNumber, snapshotAt) => {
        setSavedAt(snapshotAt);
        // versionNumber surfaces in history panel via store updates; no-op here.
        void versionNumber;
      },
    });
    sessionRef.current = session;

    return () => {
      unbindBinding();
      session.destroy();
      sessionRef.current = null;
    };
  }, [artifact.id, doc, awareness, originClientId, store]);

  const handleSaveSnapshot = useCallback(async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const update = Y.encodeStateAsUpdate(doc);
      let yjsState = "";
      // Browser-friendly base64 of the Yjs binary update.
      let binary = "";
      for (let i = 0; i < update.length; i++) {
        binary += String.fromCharCode(update[i]!);
      }
      yjsState = btoa(binary);

      // tldraw store snapshot — serialize() returns a flat record map.
      const scene = editorRef.current
        ? (editorRef.current.store.getStoreSnapshot() as unknown as Record<
            string,
            unknown
          >)
        : undefined;

      const envelope: WhiteboardContentEnvelope = {
        v: 1,
        yjsState,
        scene,
        snapshotAt: new Date().toISOString(),
      };
      await onSave(envelope);
      setSavedAt(envelope.snapshotAt);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [doc, onSave]);

  return (
    <div
      className={styles.root}
      role="region"
      aria-labelledby={titleId}
      aria-busy={saving}
    >
      <div className={styles.toolbar}>
        <span id={titleId} className={styles.title}>
          {artifact.title}
        </span>
        <div className={styles.toolbarActions}>
          {savedAt && (
            <span className={styles.savedHint} aria-live="polite">
              Saved {new Date(savedAt).toLocaleTimeString()}
            </span>
          )}
          {saveError && (
            <span className={styles.errorHint} role="alert">
              {saveError}
            </span>
          )}
          <button
            type="button"
            className={styles.saveButton}
            onClick={handleSaveSnapshot}
            disabled={saving}
            aria-label="Save whiteboard snapshot"
          >
            {saving ? "Saving…" : "Save snapshot"}
          </button>
        </div>
      </div>
      <div className={styles.canvasHost}>
        <Tldraw
          store={store}
          onMount={(editor) => {
            editorRef.current = editor;
          }}
        />
      </div>
    </div>
  );
}
