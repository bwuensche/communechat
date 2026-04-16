// F063: ArtifactHistoryPanel component
//
// Lists artifact version history. Lazy-loads when the History tab is opened.
// Per-row: version number badge, editor name, timestamp, View + Restore buttons.
// Non-destructive restore with inline feedback.

import { useState, useEffect, useCallback, useId } from "react";
import type {
  Artifact,
  ArtifactVersion,
  ArtifactVersionWithContent,
} from "@commune/types";
import { useShallow } from "zustand/react/shallow";
import { useArtifactStore } from "../../../stores/artifacts";
import styles from "./ArtifactHistoryPanel.module.css";

interface ArtifactHistoryPanelProps {
  artifact: Artifact;
  /** Tab panel aria label id */
  labelledBy: string;
  /** Called after a successful restore, with the updated artifact */
  onRestored?: (updated: Artifact) => void;
  /** Called when the user wants to preview a specific version */
  onViewVersion?: (version: ArtifactVersionWithContent) => void;
}

function formatEditorName(version: ArtifactVersion): string {
  return version.editorDisplayName || version.editorUsername || "Unknown user";
}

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

export function ArtifactHistoryPanel({
  artifact,
  labelledBy,
  onRestored,
  onViewVersion,
}: ArtifactHistoryPanelProps) {
  const panelId = useId();
  const statusId = useId();

  const {
    loadArtifactVersions,
    getArtifactVersionContent,
    restoreArtifactVersion,
    versions,
    retentionCaps,
  } = useArtifactStore(
    useShallow((s) => ({
      loadArtifactVersions: s.loadArtifactVersions,
      getArtifactVersionContent: s.getArtifactVersionContent,
      restoreArtifactVersion: s.restoreArtifactVersion,
      versions: s.versions,
      retentionCaps: s.retentionCaps,
    })),
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoredId, setRestoredId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const cachedVersions: ArtifactVersion[] = versions[artifact.id] ?? [];

  // Load versions on first render of the panel
  useEffect(() => {
    if (cachedVersions.length > 0) return; // Already cached
    setLoading(true);
    loadArtifactVersions(artifact.id)
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load history");
      })
      .finally(() => setLoading(false));
  }, [artifact.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRestore = useCallback(
    async (version: ArtifactVersion) => {
      setRestoringId(version.id);
      setError(null);
      try {
        const updated = await restoreArtifactVersion(artifact.id, version.id);
        setRestoredId(version.id);
        setStatusMessage(
          `Version ${version.versionNumber} restored as version ${updated.versionCount}.`,
        );
        // Reload the version list to reflect the new version
        await loadArtifactVersions(artifact.id);
        onRestored?.(updated);
        setTimeout(() => {
          setRestoredId(null);
          setStatusMessage(null);
        }, 4000);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Restore failed. Please try again.",
        );
      } finally {
        setRestoringId(null);
      }
    },
    [artifact.id, restoreArtifactVersion, loadArtifactVersions, onRestored],
  );

  const handleView = useCallback(
    async (version: ArtifactVersion) => {
      try {
        const withContent = await getArtifactVersionContent(
          artifact.id,
          version.id,
        );
        onViewVersion?.(withContent);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load version");
      }
    },
    [artifact.id, getArtifactVersionContent, onViewVersion],
  );

  const handleRetry = useCallback(() => {
    setError(null);
    setLoading(true);
    loadArtifactVersions(artifact.id)
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load history");
      })
      .finally(() => setLoading(false));
  }, [artifact.id, loadArtifactVersions]);

  // F063 hardening (PR-2): the effective retention cap is returned by
  // `GET /artifacts/:id/versions` and cached per-artifact in the store. Falls
  // back to `undefined` until the first fetch lands — in that case we don't
  // show the "at cap" footer at all (no false positives). Once loaded, the
  // footer only appears when the visible version count equals the real cap.
  const retentionCap: number | undefined = retentionCaps[artifact.id];
  const atCap =
    retentionCap !== undefined && cachedVersions.length >= retentionCap;

  return (
    <div
      role="tabpanel"
      aria-labelledby={labelledBy}
      id={panelId}
      className={styles.panel}
    >
      {/* SR live region for restore status */}
      <div
        id={statusId}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={styles.srOnly}
      >
        {statusMessage}
      </div>

      {/* Panel header */}
      <div className={styles.panelHeader}>
        <span className={styles.panelTitle}>Version history</span>
        {artifact.versionCount !== undefined && (
          <span className={styles.panelSubtitle}>
            {artifact.versionCount} version
            {artifact.versionCount !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {/* Loading skeleton */}
      {loading && (
        <ul
          className={styles.list}
          aria-label="Loading version history"
          aria-busy="true"
        >
          {[...Array(5)].map((_, i) => (
            <li
              key={i}
              className={`${styles.row} ${styles.rowSkeleton}`}
              aria-hidden="true"
            >
              <div className={styles.skeletonPill} />
              <div className={styles.skeletonMeta} />
            </li>
          ))}
        </ul>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className={styles.errorBanner} role="alert">
          <span>{error}</span>
          <button
            type="button"
            className={styles.retryBtn}
            onClick={handleRetry}
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && cachedVersions.length === 0 && (
        <div className={styles.emptyState}>
          <p className={styles.emptyStateText}>
            No edits yet. Save changes to start building history.
          </p>
        </div>
      )}

      {/* Version list */}
      {!loading && cachedVersions.length > 0 && (
        <ul className={styles.list} role="list" aria-label="Version history">
          {cachedVersions.map((version, idx) => {
            const isCurrent = idx === 0;
            const isRestoring = restoringId === version.id;
            const wasRestored = restoredId === version.id;
            return (
              <li
                key={version.id}
                className={`${styles.row} ${isCurrent ? styles.rowCurrent : ""}`}
                role="listitem"
              >
                {/* Version pill */}
                <span
                  className={styles.versionPill}
                  aria-label={`Version ${version.versionNumber}${isCurrent ? ", current" : ""}`}
                >
                  v{version.versionNumber}
                </span>

                {/* Meta */}
                <div className={styles.meta}>
                  <span className={styles.editorName}>
                    {formatEditorName(version)}
                  </span>
                  <span className={styles.timestamp}>
                    {formatRelativeTime(version.createdAt)}
                  </span>
                </div>

                {/* Actions */}
                <div className={styles.actions}>
                  {isCurrent ? (
                    <span
                      className={styles.currentBadge}
                      aria-label="Current version"
                    >
                      Current
                    </span>
                  ) : (
                    <>
                      {wasRestored && (
                        <span className={styles.restoredBadge}>Restored</span>
                      )}
                      {!wasRestored && (
                        <>
                          <button
                            type="button"
                            className={styles.viewBtn}
                            onClick={() => handleView(version)}
                            aria-label={`View version ${version.versionNumber}`}
                          >
                            View
                          </button>
                          <button
                            type="button"
                            className={`${styles.restoreBtn} ${isRestoring ? styles.restoreBtnLoading : ""}`}
                            onClick={() => handleRestore(version)}
                            disabled={isRestoring || restoringId !== null}
                            aria-disabled={isRestoring || restoringId !== null}
                            aria-label={`Restore version ${version.versionNumber}`}
                            aria-busy={isRestoring}
                          >
                            {isRestoring ? (
                              <>
                                <span
                                  className={styles.spinner}
                                  aria-hidden="true"
                                />
                                Restoring…
                              </>
                            ) : (
                              "Restore"
                            )}
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Cap warning footer — shows the REAL server retention cap (F063
          hardening PR-2), not a hardcoded 50. Only renders once the first
          versions-list fetch has populated `retentionCaps[artifact.id]`. */}
      {atCap && retentionCap !== undefined && (
        <div className={styles.capFooter} role="note">
          {cachedVersions.length} of {retentionCap} versions retained — oldest
          are dropped automatically on save.
        </div>
      )}
    </div>
  );
}
