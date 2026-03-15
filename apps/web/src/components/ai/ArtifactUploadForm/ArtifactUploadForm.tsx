// F051: Artifact Upload Form — modal for creating new artifacts

import { useState, useCallback, useEffect } from "react";
import type { ArtifactType } from "@commune/types";
import { useArtifactStore } from "../../../stores/artifacts";
import styles from "./ArtifactUploadForm.module.css";

const USER_ARTIFACT_TYPES: { value: ArtifactType; label: string }[] = [
  { value: "html", label: "HTML" },
  { value: "markdown", label: "Markdown" },
  { value: "json", label: "JSON" },
  { value: "text", label: "Text" },
];

interface ArtifactUploadFormProps {
  serverId: string;
  channelId?: string;
  onClose: () => void;
  onCreated?: () => void;
}

export function ArtifactUploadForm({
  serverId,
  channelId,
  onClose,
  onCreated,
}: ArtifactUploadFormProps) {
  const { createArtifact } = useArtifactStore();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<ArtifactType>("markdown");
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isMonospace = type === "html" || type === "json" || type === "text";
  const canSubmit =
    title.trim().length > 0 && content.trim().length > 0 && !submitting;

  const handleSubmit = useCallback(async () => {
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);

    try {
      await createArtifact({
        serverId,
        channelId,
        type,
        title: title.trim(),
        summary: summary.trim() || undefined,
        content,
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create artifact",
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    canSubmit,
    createArtifact,
    serverId,
    channelId,
    type,
    title,
    summary,
    content,
    onCreated,
    onClose,
  ]);

  // Escape to close
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  // Close on overlay click
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  return (
    <div className={styles.overlay} onClick={handleOverlayClick}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="artifact-upload-title"
      >
        <header className={styles.header}>
          <h2 className={styles.headerTitle} id="artifact-upload-title">
            New Artifact
          </h2>
          <button
            className={styles.closeButton}
            onClick={onClose}
            type="button"
            aria-label="Close"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </header>

        <div className={styles.body}>
          {error && <div className={styles.errorBanner}>{error}</div>}

          <div className={styles.field}>
            <label className={styles.label}>
              Title <span className={styles.required}>*</span>
            </label>
            <input
              className={styles.input}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Artifact title"
              maxLength={255}
              autoFocus
            />
            <span
              className={`${styles.charCount} ${title.length > 240 ? styles.charCountWarn : ""} ${title.length >= 255 ? styles.charCountError : ""}`}
            >
              {title.length}/255
            </span>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Type</label>
            <select
              className={styles.select}
              value={type}
              onChange={(e) => setType(e.target.value as ArtifactType)}
            >
              {USER_ARTIFACT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Summary</label>
            <textarea
              className={styles.textarea}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Brief description (optional)"
              maxLength={500}
              rows={2}
            />
            <span
              className={`${styles.charCount} ${summary.length > 450 ? styles.charCountWarn : ""} ${summary.length >= 500 ? styles.charCountError : ""}`}
            >
              {summary.length}/500
            </span>
          </div>

          <div className={styles.field}>
            <label className={styles.label}>
              Content <span className={styles.required}>*</span>
            </label>
            <textarea
              className={`${styles.textarea} ${styles.textareaLarge} ${isMonospace ? styles.textareaMono : ""}`}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                type === "html"
                  ? "<div>Your HTML content...</div>"
                  : type === "json"
                    ? '{ "key": "value" }'
                    : type === "markdown"
                      ? "# Your markdown content..."
                      : "Your text content..."
              }
            />
          </div>
        </div>

        <footer className={styles.footer}>
          <button
            className={styles.cancelButton}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className={styles.submitButton}
            onClick={handleSubmit}
            disabled={!canSubmit}
            type="button"
          >
            {submitting ? "Creating..." : "Create Artifact"}
          </button>
        </footer>
      </div>
    </div>
  );
}
