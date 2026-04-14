// F063: ArtifactEditor component
//
// CodeMirror 6 editor with per-type language modes (text/markdown/json).
// - Dirty indicator + Cmd/Ctrl+S save
// - Markdown split-preview toggle
// - JSON inline lint warnings (warn-not-block per spec)
// - Lock TTL countdown (visible when TTL < 30s)
// - Below 500px: shows "Edit on desktop" instead of mounting the editor
// - Dirty-close confirmation via ConfirmationModal

import {
  useState,
  useCallback,
  useId,
  useMemo,
  useEffect,
  useRef,
} from "react";
import type { Artifact, ArtifactEditLock } from "@commune/types";
import { useArtifactEditor } from "../../../hooks/useArtifactEditor";
import { ChatMarkdown } from "../../chat/ChatMarkdown/ChatMarkdown";
import { ConfirmationModal } from "../../ui/ConfirmationModal/ConfirmationModal";
import styles from "./ArtifactEditor.module.css";

interface ArtifactEditorProps {
  artifact: Artifact;
  editLock: ArtifactEditLock | null;
  /** Called when the user saves. Receives the new content string. */
  onSave: (content: string) => Promise<void>;
  /** Called when the user cancels (after dirty confirm if needed) */
  onCancel: () => void;
  /**
   * Notified whenever the editor's dirty flag flips. Lets the parent
   * (ArtifactViewer) intercept its own close paths (banner X, Escape, etc.)
   * and show the same dirty-confirmation modal the in-editor Cancel uses.
   */
  onDirtyChange?: (dirty: boolean) => void;
}

export function ArtifactEditor({
  artifact,
  editLock,
  onSave,
  onCancel,
  onDirtyChange,
}: ArtifactEditorProps) {
  const titleId = useId();
  const statusId = useId();

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showDirtyConfirm, setShowDirtyConfirm] = useState(false);
  const [savedJustNow, setSavedJustNow] = useState(false);
  const [hasJsonWarning, setHasJsonWarning] = useState(false);
  const [viewportTooSmall, setViewportTooSmall] = useState(false);

  // Forward ref to the editor controls object so stable callbacks can reach
  // the latest dirty flag / markSaved without widening their dep arrays into
  // the full object identity (which would re-run the CodeMirror mount effect).
  const editorControlsRef = useRef<ReturnType<typeof useArtifactEditor> | null>(
    null,
  );

  // Check viewport width (below 500px → show desktop-only prompt)
  useEffect(() => {
    const check = () => setViewportTooSmall(window.innerWidth < 500);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // Lock TTL countdown
  const [ttlSeconds, setTtlSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!editLock) return;
    const update = () => {
      const remaining = Math.max(
        0,
        Math.floor(
          (new Date(editLock.expiresAt).getTime() - Date.now()) / 1000,
        ),
      );
      setTtlSeconds(remaining);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [editLock]);

  const handleSave = useCallback(
    async (content: string) => {
      setSaving(true);
      setSaveError(null);
      try {
        await onSave(content);
        editorControlsRef.current?.markSaved(content);
        setSavedJustNow(true);
        setTimeout(() => setSavedJustNow(false), 3000);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : "Save failed");
      } finally {
        setSaving(false);
      }
    },
    [onSave],
  );

  const handleCancel = useCallback(() => {
    if (editorControlsRef.current?.dirty) {
      setShowDirtyConfirm(true);
    } else {
      onCancel();
    }
  }, [onCancel]);

  const editorControls = useArtifactEditor({
    initialContent: artifact.content,
    type: artifact.type as "text" | "markdown" | "json",
    artifactId: artifact.id,
    onSave: handleSave,
    onCancel: handleCancel,
    isActive: !viewportTooSmall,
  });
  editorControlsRef.current = editorControls;

  // Propagate dirty flips so the parent (ArtifactViewer) can gate its own
  // close paths (banner X, navigation) behind the same confirmation modal.
  useEffect(() => {
    onDirtyChange?.(editorControls.dirty);
  }, [editorControls.dirty, onDirtyChange]);

  // Detect JSON lint warnings by attempting parse on current content
  useEffect(() => {
    if (artifact.type !== "json") return;
    try {
      JSON.parse(editorControls.currentContent);
      setHasJsonWarning(false);
    } catch {
      setHasJsonWarning(true);
    }
  }, [artifact.type, editorControls.currentContent]);

  // Footer status text
  const footerStatus = useMemo(() => {
    if (saving) return "Saving…";
    if (saveError) return `Save failed — ${saveError}`;
    if (savedJustNow) return "Saved · just now";
    if (editorControls.dirty) return "Unsaved changes";
    return "Saved · just now";
  }, [saving, saveError, savedJustNow, editorControls.dirty]);

  const showTtlCountdown = ttlSeconds !== null && ttlSeconds < 30;

  // Desktop-only gate
  if (viewportTooSmall) {
    return (
      <div className={styles.desktopOnly} role="status">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <path d="M8 21h8M12 17v4" />
        </svg>
        <p>Edit on desktop</p>
        <span className={styles.desktopOnlyNote}>
          The editor requires a wider screen to prevent accidental lock holds.
        </span>
      </div>
    );
  }

  return (
    <>
      <div
        className={styles.editorShell}
        role="textbox"
        aria-multiline="true"
        aria-label="Edit artifact content"
        aria-describedby={statusId}
        id={titleId}
      >
        {/* Toolbar strip */}
        <div className={styles.toolbar}>
          <span className={styles.editingChip} aria-hidden="true">
            Editing
          </span>
          <div className={styles.toolbarRight}>
            {showTtlCountdown && (
              <span
                className={`${styles.ttlChip} ${ttlSeconds !== null && ttlSeconds < 15 ? styles.ttlWarning : ""} ${ttlSeconds !== null && ttlSeconds < 5 ? styles.ttlDanger : ""}`}
                role="status"
                aria-live="polite"
                aria-label={`Lock expires in ${ttlSeconds} seconds`}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                  className={
                    ttlSeconds !== null && ttlSeconds < 15
                      ? styles.lockPulse
                      : undefined
                  }
                >
                  <path d="M18 11V6a6 6 0 0 0-12 0v5" />
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                </svg>
                {ttlSeconds}s remaining
              </span>
            )}
            {artifact.type === "markdown" && (
              <button
                type="button"
                className={`${styles.toolbarBtn} ${editorControls.previewVisible ? styles.toolbarBtnActive : ""}`}
                onClick={editorControls.togglePreview}
                aria-label="Toggle markdown preview"
                aria-pressed={editorControls.previewVisible}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                Preview
              </button>
            )}
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={handleCancel}
              aria-label="Cancel editing"
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`${styles.saveBtn} ${editorControls.dirty && !saving ? styles.saveBtnActive : ""} ${savedJustNow ? styles.saveBtnSuccess : ""} ${saving ? styles.saveBtnSaving : ""}`}
              onClick={() => editorControls.save()}
              disabled={!editorControls.dirty || saving}
              aria-disabled={!editorControls.dirty || saving}
              aria-busy={saving}
              aria-describedby={!editorControls.dirty ? statusId : undefined}
            >
              {saving ? (
                <>
                  <span className={styles.spinner} aria-hidden="true" />
                  Saving…
                </>
              ) : savedJustNow ? (
                <>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    aria-hidden="true"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  Saved
                </>
              ) : (
                <>
                  {hasJsonWarning && (
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                      className={styles.warnIcon}
                    >
                      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      <line x1="12" y1="9" x2="12" y2="13" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                  )}
                  Save
                  <kbd className={styles.shortcutHint} aria-hidden="true">
                    ⌘S
                  </kbd>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Editor body */}
        <div
          className={`${styles.editorBody} ${editorControls.previewVisible && artifact.type === "markdown" ? styles.splitView : ""}`}
        >
          {/* Loading shimmer */}
          {editorControls.editorLoading && (
            <div className={styles.shimmer} aria-hidden="true">
              <div className={styles.shimmerLine} />
              <div className={styles.shimmerLine} style={{ width: "75%" }} />
              <div className={styles.shimmerLine} style={{ width: "55%" }} />
            </div>
          )}

          {/* CodeMirror container */}
          <div
            ref={editorControls.editorContainerRef}
            className={`${styles.codeMirrorContainer} ${editorControls.editorLoading ? styles.hidden : ""}`}
          />

          {/* Markdown preview pane */}
          {artifact.type === "markdown" && editorControls.previewVisible && (
            <div
              className={styles.previewPane}
              aria-live="polite"
              aria-label="Markdown preview"
            >
              <ChatMarkdown content={editorControls.currentContent} />
            </div>
          )}
        </div>

        {/* JSON error banner (warn-not-block per spec) */}
        {artifact.type === "json" && hasJsonWarning && (
          <div className={styles.jsonWarningBanner} role="alert">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            JSON has syntax errors — save will proceed, but content may be
            invalid.
          </div>
        )}

        {/* Footer status */}
        <footer className={styles.footer}>
          <div className={styles.footerLeft}>
            {editorControls.dirty && !saving && !savedJustNow && (
              <span
                className={styles.dirtyDot}
                aria-hidden="true"
                title="Unsaved changes"
              />
            )}
            <span
              id={statusId}
              className={`${styles.footerStatus} ${saveError ? styles.footerStatusError : ""}`}
              aria-live="polite"
            >
              {footerStatus}
            </span>
          </div>
          <div className={styles.footerRight}>
            {artifact.versionCount !== undefined && (
              <span
                className={styles.versionCounter}
                aria-label={`Version ${artifact.versionCount}`}
              >
                v{artifact.versionCount}
              </span>
            )}
            {!editorControls.dirty && (
              <span className={styles.footerHint} aria-hidden="true">
                ⌘S to save
              </span>
            )}
          </div>
        </footer>
      </div>

      {/* Save error accessible alert region */}
      {saveError && (
        <div role="alert" className={styles.srOnly}>
          Save failed. {saveError}
        </div>
      )}

      {/* Dirty-close confirmation */}
      <ConfirmationModal
        isOpen={showDirtyConfirm}
        title="Discard unsaved changes?"
        message={`You've made changes to "${artifact.title}" that haven't been saved. If you close now, your edits will be lost.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onConfirm={() => {
          setShowDirtyConfirm(false);
          onCancel();
        }}
        onCancel={() => setShowDirtyConfirm(false)}
      />
    </>
  );
}
