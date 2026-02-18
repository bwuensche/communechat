// F045e: Artifact Browser — card grid with type/author filters and pagination

import { useState, useEffect, useCallback } from "react";
import type { Artifact, ArtifactType } from "@commune/types";
import { useArtifactStore, canDeleteArtifact } from "../../../stores/artifacts";
import { useAgentStore } from "../../../stores/agents";
import { useAuthStore } from "../../../stores/auth";
import { useServerStore } from "../../../stores/servers";
import { ConfirmationModal } from "../../ui/ConfirmationModal/ConfirmationModal";
import styles from "./ArtifactBrowser.module.css";

const ARTIFACT_TYPES: (ArtifactType | null)[] = [
  null,
  "html",
  "markdown",
  "json",
  "image",
  "text",
];

function typeLabel(t: ArtifactType | null): string {
  return t === null ? "All" : t.charAt(0).toUpperCase() + t.slice(1);
}

interface ArtifactBrowserProps {
  serverId: string;
  onClose: () => void;
  onViewArtifact: (artifact: Artifact) => void;
}

export function ArtifactBrowser({
  serverId,
  onClose,
  onViewArtifact,
}: ArtifactBrowserProps) {
  const {
    artifacts,
    hasMore,
    loading,
    filterType,
    filterAuthorId,
    fetchArtifacts,
    setFilters,
    deleteArtifact,
  } = useArtifactStore();
  const { getAgents, fetchAgents } = useAgentStore();
  const agents = getAgents(serverId);
  const { user } = useAuthStore();
  const { currentServer } = useServerStore();

  // Initial fetch
  useEffect(() => {
    fetchAgents(serverId);
  }, [serverId, fetchAgents]);

  useEffect(() => {
    fetchArtifacts(serverId, {
      type: filterType ?? undefined,
      authorId: filterAuthorId ?? undefined,
      limit: 20,
    });
  }, [serverId, filterType, filterAuthorId, fetchArtifacts]);

  // Load more
  const loadMore = useCallback(() => {
    if (!hasMore || loading) return;
    const last = artifacts[artifacts.length - 1];
    if (!last) return;
    fetchArtifacts(serverId, {
      type: filterType ?? undefined,
      authorId: filterAuthorId ?? undefined,
      limit: 20,
      before: last.id,
      append: true,
    });
  }, [
    hasMore,
    loading,
    artifacts,
    serverId,
    filterType,
    filterAuthorId,
    fetchArtifacts,
  ]);

  // Escape to close
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  // Build author lookup
  const authorMap = new Map(agents.map((a) => [a.id, a]));

  return (
    <aside className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h2 className={styles.title}>Artifacts</h2>
          <span className={styles.count}>{artifacts.length}</span>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close artifacts panel"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Filters */}
      <div className={styles.filters}>
        <div className={styles.typePills}>
          {ARTIFACT_TYPES.map((t) => (
            <button
              key={t ?? "all"}
              className={`${styles.pill} ${filterType === t ? styles.pillActive : ""}`}
              onClick={() => setFilters({ type: t })}
              type="button"
            >
              {typeLabel(t)}
            </button>
          ))}
        </div>
        {agents.length > 0 && (
          <select
            className={styles.authorSelect}
            value={filterAuthorId ?? ""}
            onChange={(e) => setFilters({ authorId: e.target.value || null })}
          >
            <option value="">All authors</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.displayName || a.username}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Content */}
      <div className={styles.content}>
        {loading && artifacts.length === 0 ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
            <p>Loading artifacts...</p>
          </div>
        ) : artifacts.length === 0 ? (
          <div className={styles.emptyState}>
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="currentColor"
              opacity="0.3"
            >
              <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
            </svg>
            <p className={styles.emptyText}>No artifacts found</p>
          </div>
        ) : (
          <>
            <div className={styles.grid}>
              {artifacts.map((artifact) => (
                <ArtifactCard
                  key={artifact.id}
                  artifact={artifact}
                  authorName={
                    authorMap.get(artifact.authorId)?.displayName ||
                    authorMap.get(artifact.authorId)?.username
                  }
                  canDelete={
                    user
                      ? canDeleteArtifact(
                          artifact,
                          user.id,
                          agents,
                          currentServer?.ownerId,
                        )
                      : false
                  }
                  onDelete={deleteArtifact}
                  onClick={() => onViewArtifact(artifact)}
                />
              ))}
            </div>
            {hasMore && (
              <button
                className={styles.loadMore}
                onClick={loadMore}
                disabled={loading}
                type="button"
              >
                {loading ? "Loading..." : "Load more"}
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

interface ArtifactCardProps {
  artifact: Artifact;
  authorName?: string;
  canDelete?: boolean;
  onDelete?: (id: string) => void;
  onClick: () => void;
}

function ArtifactCard({
  artifact,
  authorName,
  canDelete,
  onDelete,
  onClick,
}: ArtifactCardProps) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const date = new Date(artifact.createdAt);
  const dateStr = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

  return (
    <>
      <button className={styles.card} onClick={onClick} type="button">
        <div className={styles.cardHeader}>
          <span className={styles.typeTag}>{artifact.type}</span>
          {artifact.pinned && (
            <span className={styles.pinnedBadge}>Pinned</span>
          )}
          {canDelete && (
            <button
              className={styles.cardDeleteBtn}
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteConfirm(true);
              }}
              title="Delete artifact"
              type="button"
              aria-label="Delete artifact"
            >
              <svg
                width="14"
                height="14"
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
        </div>
        <h3 className={styles.cardTitle}>{artifact.title}</h3>
        {artifact.summary && (
          <p className={styles.cardSummary}>{artifact.summary}</p>
        )}
        <div className={styles.cardFooter}>
          {authorName && (
            <span className={styles.cardAuthor}>{authorName}</span>
          )}
          <span className={styles.cardDate}>{dateStr}</span>
        </div>
      </button>
      <ConfirmationModal
        isOpen={showDeleteConfirm}
        title="Delete Artifact"
        message={`Are you sure you want to delete "${artifact.title}"? This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          onDelete?.(artifact.id);
          setShowDeleteConfirm(false);
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </>
  );
}
