// F045e: Artifact Viewer component
// Modal for viewing agent-produced artifacts (HTML, markdown, JSON, text, image)

import { useState, useEffect, useRef, useCallback } from "react";
import type { Artifact } from "@commune/types";
import { ConfirmationModal } from "../../ui/ConfirmationModal/ConfirmationModal";
import { ChatMarkdown } from "../../chat/ChatMarkdown/ChatMarkdown";
import styles from "./ArtifactViewer.module.css";

interface ArtifactViewerProps {
  artifact: Artifact;
  onClose: () => void;
  canDelete?: boolean;
  onDelete?: (id: string) => void;
}

const API_BASE = "/api/v1";

export function ArtifactViewer({
  artifact,
  onClose,
  canDelete,
  onDelete,
}: ArtifactViewerProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Escape key handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleCopyLink = useCallback(() => {
    const url = `${window.location.origin}${API_BASE}/artifacts/${artifact.id}/render`;
    navigator.clipboard.writeText(url).catch(() => {
      // Fallback: silently fail
    });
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

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        className={styles.modal}
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Artifact: ${artifact.title}`}
      >
        {/* Header */}
        <header className={styles.header}>
          <div className={styles.headerInfo}>
            <span className={styles.typeTag}>{artifact.type}</span>
            <h2 className={styles.title}>{artifact.title}</h2>
          </div>
          <div className={styles.headerActions}>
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
            <button
              className={styles.closeBtn}
              onClick={onClose}
              type="button"
              aria-label="Close viewer"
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
        {artifact.summary && (
          <div className={styles.summary}>{artifact.summary}</div>
        )}

        {/* Content */}
        <div className={styles.content}>
          {artifact.type === "html" ? (
            <iframe
              className={styles.htmlFrame}
              src={`${API_BASE}/artifacts/${artifact.id}/render`}
              sandbox="allow-same-origin" // TODO create sub domain and use that for better isolation?
              title={artifact.title}
            />
          ) : artifact.type === "image" ? (
            <img
              src={artifact.content}
              alt={artifact.title}
              className={styles.imageContent}
            />
          ) : artifact.type === "json" ? (
            <pre className={styles.codeContent}>
              <code>
                {(() => {
                  try {
                    return JSON.stringify(
                      JSON.parse(artifact.content),
                      null,
                      2,
                    );
                  } catch {
                    return artifact.content;
                  }
                })()}
              </code>
            </pre>
          ) : artifact.type === "markdown" ? (
            <div className={styles.markdownContent}>
              <ChatMarkdown content={artifact.content} />
            </div>
          ) : (
            <pre className={styles.textContent}>{artifact.content}</pre>
          )}
        </div>

        {/* Footer */}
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
      </div>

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
    </div>
  );
}
