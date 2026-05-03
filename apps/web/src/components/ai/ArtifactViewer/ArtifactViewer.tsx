// F045e: Artifact Viewer component
// F063: Adds Edit button (EDIT_ARTIFACTS gated), tab bar (Content/History),
//        live lock presence badge, UpdatedByChip on artifact:updated events,
//        and in-place editor swap via ArtifactEditor.

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useId,
  lazy,
  Suspense,
} from "react";
import type {
  Artifact,
  ArtifactEditLock,
  ArtifactVersionWithContent,
} from "@commune/types";
import { Permissions } from "@commune/types";
import { useShallow } from "zustand/react/shallow";
import { ConfirmationModal } from "../../ui/ConfirmationModal/ConfirmationModal";
import { ChatMarkdown } from "../../chat/ChatMarkdown/ChatMarkdown";
import { ArtifactEditor } from "../ArtifactEditor/ArtifactEditor";

// F066: WhiteboardEditor is lazy-loaded to keep tldraw + yjs (~300 KB gzipped
// combined) out of the main bundle. Users opening text/markdown/json
// artifacts pay zero cost.
const LazyWhiteboardEditor = lazy(() =>
  import("../WhiteboardEditor").then((mod) => ({
    default: mod.WhiteboardEditor,
  })),
);
import { ArtifactHistoryPanel } from "../ArtifactHistoryPanel/ArtifactHistoryPanel";
import {
  useArtifactStore,
  ArtifactVersionConflictError,
  ArtifactLockLostError,
} from "../../../stores/artifacts";
import { useToast } from "../../../hooks/useToast";
import styles from "./ArtifactViewer.module.css";

interface ArtifactViewerProps {
  artifact: Artifact;
  onClose: () => void;
  canDelete?: boolean;
  onDelete?: (id: string) => void;
  /** Current user's server-level permissions bigint (used to gate Edit) */
  userPermissions?: bigint;
  /** Current user ID (to distinguish lock holder from viewer) */
  currentUserId?: string;
}

type TabId = "content" | "history";

const API_BASE = "/api/v1";

/** Whether this artifact type supports text editing (html + image are read-only). */
function isEditableType(type: Artifact["type"]): boolean {
  return type !== "html" && type !== "image";
}

/** Prefer display name → username → editorId UUID (last-resort fallback). */
function formatLockHolderLabel(lock: ArtifactEditLock): string {
  return lock.editorDisplayName || lock.editorUsername || lock.editorId;
}

export function ArtifactViewer({
  artifact: initialArtifact,
  onClose,
  canDelete,
  onDelete,
  userPermissions = 0n,
  currentUserId,
}: ArtifactViewerProps) {
  const titleId = useId();
  const contentTabId = useId();
  const historyTabId = useId();
  const contentPanelId = useId();
  const historyPanelId = useId();
  const lockBadgeId = useId();
  const chipId = useId();

  const modalRef = useRef<HTMLDivElement>(null);
  const editBtnRef = useRef<HTMLButtonElement>(null);

  const toast = useToast();
  const {
    acquireEditLock,
    releaseEditLock,
    saveArtifactEdit,
    editLocks,
    getArtifact,
  } = useArtifactStore(
    useShallow((s) => ({
      acquireEditLock: s.acquireEditLock,
      releaseEditLock: s.releaseEditLock,
      saveArtifactEdit: s.saveArtifactEdit,
      editLocks: s.editLocks,
      getArtifact: s.getArtifact,
    })),
  );

  // Live-refreshed artifact — starts with prop, updates via WS
  const [artifact, setArtifact] = useState<Artifact>(initialArtifact);
  // Sync prop changes (e.g. parent re-renders with new artifact)
  useEffect(() => {
    setArtifact(initialArtifact);
  }, [initialArtifact]);

  const [activeTab, setActiveTab] = useState<TabId>("content");
  const [editMode, setEditMode] = useState(false);
  const [acquiringLock, setAcquiringLock] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // Mirror of ArtifactEditor's dirty flag so the banner close button can
  // show the discard-confirmation modal instead of silently dropping edits.
  const [editorDirty, setEditorDirty] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  // UpdatedByChip state
  const [updatedByUsername, setUpdatedByUsername] = useState<string | null>(
    null,
  );
  const updatedByTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Version preview state
  const [previewVersion, setPreviewVersion] =
    useState<ArtifactVersionWithContent | null>(null);

  // F063 hardening: VERSION_CONFLICT banner state. Set when another editor
  // has persisted a newer version since we opened the artifact. Non-destructive:
  // the user's dirty buffer stays visible in the editor; clicking "Reload"
  // fetches the latest and clears the banner so the user can re-apply.
  const [versionConflict, setVersionConflict] = useState<{
    message: string;
  } | null>(null);

  // F066: realtime artifacts (whiteboards) skip the F063 solo-edit lock entirely;
  // multiple users may enter edit mode concurrently and converge via Yjs.
  const isRealtime = artifact.collaborationMode === "realtime";

  // Derived: does another user hold the lock? Always false in realtime mode.
  const lockEntry = isRealtime
    ? null
    : (editLocks[artifact.id] ?? artifact.currentEditLock ?? null);
  const lockHeldByOther =
    lockEntry !== null && lockEntry.editorId !== currentUserId;
  const lockHeldByMe =
    lockEntry !== null && lockEntry.editorId === currentUserId;

  // Can the user edit?
  const canEdit =
    isEditableType(artifact.type) &&
    ((userPermissions & Permissions.EDIT_ARTIFACTS) !== 0n ||
      artifact.authorId === currentUserId);

  // -------------------------------------------------------------------------
  // Live WS refresh for artifact:updated
  // -------------------------------------------------------------------------
  // We subscribe to the store's artifacts list and detect our artifact changing.
  // This is "passive" — if the user is the editor (lock holder) we skip the chip.

  const storeArtifacts = useArtifactStore((s) => s.artifacts);
  const lastUpdatedBy = useArtifactStore(
    (s) => s.lastUpdatedBy[artifact.id] ?? null,
  );
  useEffect(() => {
    const updated = storeArtifacts.find((a) => a.id === artifact.id);
    if (!updated) return;
    if (updated.updatedAt === artifact.updatedAt) return;

    // Skip chip if WE are the editor (we triggered this broadcast)
    if (!editMode && !lockHeldByMe) {
      setArtifact(updated);
      // Show the UpdatedByChip — prefer the human label captured from the WS
      // event; fall back to the current lock holder's id, then "someone".
      if (updatedByTimerRef.current) clearTimeout(updatedByTimerRef.current);
      setUpdatedByUsername(
        lastUpdatedBy ?? updated.currentEditLock?.editorId ?? "someone",
      );
      updatedByTimerRef.current = setTimeout(() => {
        setUpdatedByUsername(null);
      }, 4000);
    }
  }, [
    storeArtifacts,
    artifact.id,
    artifact.updatedAt,
    editMode,
    lockHeldByMe,
    lastUpdatedBy,
  ]);

  // Cleanup chip timer on unmount
  useEffect(
    () => () => {
      if (updatedByTimerRef.current) clearTimeout(updatedByTimerRef.current);
    },
    [],
  );

  // -------------------------------------------------------------------------
  // Keyboard: Escape
  // -------------------------------------------------------------------------

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!editMode) onClose();
        // In edit mode, ArtifactEditor handles its own Escape
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, editMode]);

  // -------------------------------------------------------------------------
  // Edit mode
  // -------------------------------------------------------------------------

  const handleEditClick = useCallback(async () => {
    if (acquiringLock || lockHeldByOther) return;
    // F066: realtime artifacts bypass the lock — drop straight into edit mode.
    if (isRealtime) {
      setEditMode(true);
      setActiveTab("content");
      return;
    }
    setAcquiringLock(true);
    try {
      await acquireEditLock(artifact.id);
      setEditMode(true);
      setActiveTab("content");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not acquire lock";
      toast.error("Could not enter edit mode", msg);
    } finally {
      setAcquiringLock(false);
    }
  }, [
    acquiringLock,
    lockHeldByOther,
    isRealtime,
    artifact.id,
    acquireEditLock,
    toast,
  ]);

  const finalizeCancelEdit = useCallback(() => {
    setEditorDirty(false);
    setShowDiscardConfirm(false);
    setEditMode(false);
    // F066: realtime artifacts never held a lock; nothing to release.
    if (!isRealtime) {
      // Release lock — fire and forget
      releaseEditLock(artifact.id).catch(() => undefined);
    }
    // Restore focus to Edit button
    setTimeout(() => editBtnRef.current?.focus(), 0);
  }, [artifact.id, releaseEditLock, isRealtime]);

  const handleCancelEdit = useCallback(() => {
    if (editorDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    finalizeCancelEdit();
  }, [editorDirty, finalizeCancelEdit]);

  const handleSave = useCallback(
    async (content: string) => {
      try {
        const updated = await saveArtifactEdit(artifact.id, { content });
        setArtifact(updated);
        // Clear any stale version-conflict banner on a clean save.
        setVersionConflict(null);
        // Stay in edit mode after save (user must explicitly cancel)
      } catch (error) {
        if (error instanceof ArtifactVersionConflictError) {
          // Non-destructive surfacing: keep dirty buffer intact, show banner.
          // The editor stays in edit mode so the user can copy their work
          // before reloading.
          setVersionConflict({ message: error.message });
          // Rethrow so the editor knows the save failed and stays dirty.
          throw error;
        }
        if (error instanceof ArtifactLockLostError) {
          toast.error(
            "Edit lock lost",
            "Your edit session ended. Reload to continue.",
          );
          throw error;
        }
        // Generic save error — surface via toast and let editor handle it.
        toast.error(
          "Save failed",
          error instanceof Error ? error.message : "Unknown error",
        );
        throw error;
      }
    },
    [artifact.id, saveArtifactEdit, toast],
  );

  // F063 hardening: "Reload" action from the version-conflict banner. Pulls
  // the latest artifact server-state into the viewer without destroying the
  // user's dirty buffer — the editor shows the new baseline, the user can
  // compare and reapply their changes manually.
  const handleReloadConflict = useCallback(async () => {
    try {
      const fresh = await getArtifact(artifact.id);
      setArtifact(fresh);
      setVersionConflict(null);
      toast.info(
        "Reloaded",
        "The latest version is now visible. Re-apply your edits and save again.",
      );
    } catch (error) {
      toast.error(
        "Reload failed",
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  }, [artifact.id, getArtifact, toast]);

  // -------------------------------------------------------------------------
  // Copy link + download
  // -------------------------------------------------------------------------

  const handleCopyLink = useCallback(() => {
    const url = `${window.location.origin}${API_BASE}/artifacts/${artifact.id}/render`;
    navigator.clipboard.writeText(url).catch(() => undefined);
  }, [artifact.id]);

  const handleDownload = useCallback(() => {
    const ext =
      artifact.type === "html"
        ? "html"
        : artifact.type === "markdown"
          ? "md"
          : artifact.type === "json"
            ? "json"
            : "txt";
    const blob = new Blob([artifact.content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${artifact.title}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }, [artifact]);

  // -------------------------------------------------------------------------
  // Backdrop click
  // -------------------------------------------------------------------------

  const handleBackdropClick = useCallback(() => {
    if (!editMode) {
      onClose();
    }
    // In edit mode, ArtifactEditor handles the dirty confirmation
  }, [editMode, onClose]);

  // -------------------------------------------------------------------------
  // Render content based on type
  // -------------------------------------------------------------------------

  function renderArtifactContent(a: Artifact) {
    if (a.type === "html") {
      return (
        <iframe
          className={styles.htmlFrame}
          src={`${API_BASE}/artifacts/${a.id}/render`}
          sandbox="allow-same-origin"
          title={a.title}
        />
      );
    }
    if (a.type === "image") {
      return (
        <img src={a.content} alt={a.title} className={styles.imageContent} />
      );
    }
    if (a.type === "json") {
      return (
        <pre className={styles.codeContent}>
          <code>
            {(() => {
              try {
                return JSON.stringify(JSON.parse(a.content), null, 2);
              } catch {
                return a.content;
              }
            })()}
          </code>
        </pre>
      );
    }
    if (a.type === "markdown") {
      return (
        <div className={styles.markdownContent}>
          <ChatMarkdown content={a.content} />
        </div>
      );
    }
    // F066: whiteboards have a JSON envelope as `content`. Showing the raw
    // envelope is useless to a viewer (and leaks Yjs base64). Until the
    // tldraw viewer-only mode is wired, show a friendly placeholder; the
    // Edit button mounts the full editor.
    if (a.type === "whiteboard") {
      return (
        <div className={styles.whiteboardPreview} role="status">
          <strong>Whiteboard</strong>
          <span>Click Edit to open the collaborative drawing surface.</span>
        </div>
      );
    }
    return <pre className={styles.textContent}>{a.content}</pre>;
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const historyTabLabel =
    artifact.versionCount !== undefined
      ? `History (${artifact.versionCount})`
      : "History";

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick}>
      <div
        className={styles.modal}
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {/* Header */}
        <header className={styles.header}>
          <div className={styles.headerInfo}>
            <span className={styles.typeTag}>{artifact.type}</span>
            <h2 className={styles.title} id={titleId}>
              {artifact.title}
            </h2>

            {/* UpdatedByChip — transient live-update indicator */}
            {updatedByUsername && (
              <span
                className={styles.updatedByChip}
                role="status"
                aria-live="polite"
                id={chipId}
                aria-label={`Artifact updated by ${updatedByUsername} just now`}
              >
                <span className={styles.updatedDot} aria-hidden="true" />
                Updated by {updatedByUsername} · just now
              </span>
            )}

            {/* Lock presence badge — shown when another user holds the lock */}
            {lockHeldByOther && lockEntry && (
              <span
                className={styles.lockBadge}
                role="status"
                aria-live="polite"
                id={lockBadgeId}
                aria-label={`${formatLockHolderLabel(lockEntry)} is editing this artifact`}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="M18 11V6a6 6 0 0 0-12 0v5" />
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                </svg>
                {formatLockHolderLabel(lockEntry)} is editing
              </span>
            )}
          </div>

          <div className={styles.headerActions}>
            {/* Edit button (only for editable types with EDIT_ARTIFACTS) */}
            {canEdit && !editMode && (
              <button
                ref={editBtnRef}
                className={`${styles.editBtn} ${lockHeldByOther ? styles.editBtnDisabled : ""}`}
                onClick={handleEditClick}
                disabled={lockHeldByOther || acquiringLock}
                aria-disabled={lockHeldByOther || acquiringLock}
                aria-label="Edit artifact"
                aria-describedby={lockHeldByOther ? lockBadgeId : undefined}
                type="button"
                title={
                  lockHeldByOther
                    ? `${lockEntry ? formatLockHolderLabel(lockEntry) : "Someone"} is editing`
                    : "Edit"
                }
              >
                {acquiringLock ? (
                  <span className={styles.spinner} aria-hidden="true" />
                ) : (
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                  </svg>
                )}
                Edit
              </button>
            )}

            {!editMode && (
              <>
                <button
                  className={styles.actionBtn}
                  onClick={handleCopyLink}
                  title="Copy link"
                  type="button"
                  aria-label="Copy link"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                </button>
                <button
                  className={styles.actionBtn}
                  onClick={handleDownload}
                  title="Download"
                  type="button"
                  aria-label="Download artifact"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                </button>
                {canDelete && (
                  <button
                    className={styles.deleteBtn}
                    onClick={() => setShowDeleteConfirm(true)}
                    title="Delete artifact"
                    type="button"
                    aria-label="Delete artifact"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                )}
              </>
            )}

            <button
              className={styles.closeBtn}
              onClick={editMode ? handleCancelEdit : onClose}
              type="button"
              aria-label={editMode ? "Cancel editing" : "Close viewer"}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
              </svg>
            </button>
          </div>
        </header>

        {/* Summary */}
        {artifact.summary && !editMode && (
          <div className={styles.summary}>{artifact.summary}</div>
        )}

        {/* Tab bar (only in view mode) */}
        {!editMode && (
          <div
            className={styles.tabBar}
            role="tablist"
            aria-label="Artifact tabs"
          >
            <button
              role="tab"
              id={contentTabId}
              aria-selected={activeTab === "content"}
              aria-controls={contentPanelId}
              className={`${styles.tab} ${activeTab === "content" ? styles.tabActive : ""}`}
              onClick={() => setActiveTab("content")}
              type="button"
            >
              Content
            </button>
            <button
              role="tab"
              id={historyTabId}
              aria-selected={activeTab === "history"}
              aria-controls={historyPanelId}
              className={`${styles.tab} ${activeTab === "history" ? styles.tabActive : ""}`}
              onClick={() => setActiveTab("history")}
              type="button"
            >
              {historyTabLabel}
            </button>
          </div>
        )}

        {/* Content panels */}
        {editMode ? (
          /* Edit mode — ArtifactEditor replaces the content area */
          <div className={styles.editorWrapper}>
            {versionConflict && (
              <div
                className={styles.versionConflictBanner}
                role="alert"
                aria-live="assertive"
              >
                <div className={styles.versionConflictText}>
                  <strong>This artifact was updated by another editor.</strong>
                  <span>{versionConflict.message}</span>
                  <span className={styles.versionConflictHint}>
                    Your edits are still visible below — copy them before
                    reloading if needed.
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.versionConflictReload}
                  onClick={handleReloadConflict}
                >
                  Reload latest
                </button>
              </div>
            )}
            {artifact.type === "whiteboard" ? (
              <Suspense
                fallback={
                  <div className={styles.editorLoading}>
                    Loading whiteboard…
                  </div>
                }
              >
                <LazyWhiteboardEditor
                  artifact={artifact}
                  onSave={async (envelope) => {
                    // Reuse the existing save flow; the route accepts the
                    // serialized envelope as `content`. baseVersion is
                    // bypassed for realtime artifacts at the service layer.
                    await handleSave(JSON.stringify(envelope));
                  }}
                />
              </Suspense>
            ) : (
              <ArtifactEditor
                artifact={artifact}
                editLock={lockHeldByMe ? lockEntry : null}
                onSave={handleSave}
                onCancel={handleCancelEdit}
                onDirtyChange={setEditorDirty}
              />
            )}
          </div>
        ) : activeTab === "content" ? (
          /* Content tab */
          <div
            className={styles.content}
            role="tabpanel"
            id={contentPanelId}
            aria-labelledby={contentTabId}
          >
            {/* Version preview banner */}
            {previewVersion && (
              <div className={styles.versionPreviewBanner}>
                <span>
                  Previewing v{previewVersion.versionNumber} ·{" "}
                  {new Date(previewVersion.createdAt).toLocaleDateString()}
                </span>
                <button
                  type="button"
                  className={styles.versionPreviewDismiss}
                  onClick={() => setPreviewVersion(null)}
                  aria-label="Return to current version"
                >
                  Return to current
                </button>
              </div>
            )}
            {renderArtifactContent(
              previewVersion
                ? ({ ...artifact, content: previewVersion.content } as Artifact)
                : artifact,
            )}
          </div>
        ) : (
          /* History tab */
          <div
            role="tabpanel"
            id={historyPanelId}
            aria-labelledby={historyTabId}
            className={styles.historyWrapper}
          >
            <ArtifactHistoryPanel
              artifact={artifact}
              labelledBy={historyTabId}
              onRestored={(updated) => setArtifact(updated)}
              onViewVersion={(version) => {
                setPreviewVersion(version);
                setActiveTab("content");
              }}
            />
          </div>
        )}

        {/* Footer (only in view mode, on content tab) */}
        {!editMode && activeTab === "content" && (
          <footer className={styles.footer}>
            <span className={styles.meta}>
              Created{" "}
              {new Date(artifact.createdAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
            {artifact.pinned && (
              <span className={styles.pinnedBadge}>Pinned</span>
            )}
          </footer>
        )}
      </div>

      {/* Delete confirmation */}
      <ConfirmationModal
        isOpen={showDeleteConfirm}
        title="Delete Artifact"
        message={`Are you sure you want to delete "${artifact.title}"? This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          onDelete?.(artifact.id);
          onClose();
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Dirty-close confirmation (banner X / external close paths) */}
      <ConfirmationModal
        isOpen={showDiscardConfirm}
        title="Discard unsaved changes?"
        message="You have unsaved edits. Closing will lose them."
        confirmLabel="Discard"
        variant="danger"
        onConfirm={finalizeCancelEdit}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </div>
  );
}
