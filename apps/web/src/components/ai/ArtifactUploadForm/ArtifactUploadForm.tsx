// F051: Artifact Upload Form — modal for creating new artifacts
// F064: Adds drop-zone file-upload mode alongside the existing paste flow.

import { useState, useCallback, useEffect, useRef } from "react";
import type { ArtifactType } from "@commune/types";
import {
  SUPPORTED_UPLOAD_MIME_TYPES,
  inferArtifactTypeFromMime,
} from "@commune/types";
import { useArtifactStore } from "../../../stores/artifacts";
import styles from "./ArtifactUploadForm.module.css";

const USER_ARTIFACT_TYPES: { value: ArtifactType; label: string }[] = [
  { value: "html", label: "HTML" },
  { value: "markdown", label: "Markdown" },
  { value: "json", label: "JSON" },
  { value: "text", label: "Text" },
];

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // mirrors gateway

// Accept list for the <input type="file"> picker — mirrors the server-side
// allowlist in `packages/types/src/agent.ts`.
const ACCEPT_ATTR = [
  ...SUPPORTED_UPLOAD_MIME_TYPES,
  ".md",
  ".markdown",
  ".html",
  ".htm",
  ".json",
  ".txt",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
].join(",");

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function filenameWithoutExtension(filename: string): string {
  const base = filename.split("/").pop() ?? filename;
  const lastDot = base.lastIndexOf(".");
  if (lastDot <= 0) return base;
  return base.slice(0, lastDot);
}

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
  const { createArtifact, uploadArtifactFile } = useArtifactStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<ArtifactType>("markdown");
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const isMonospace = type === "html" || type === "json" || type === "text";
  const uploadMode = file !== null;
  const canSubmit = uploadMode
    ? title.trim().length > 0 && !submitting
    : title.trim().length > 0 && content.trim().length > 0 && !submitting;

  const acceptFile = useCallback((next: File | null) => {
    setError(null);
    if (!next) {
      setFile(null);
      return;
    }
    if (next.size > MAX_UPLOAD_BYTES) {
      setError(
        `File is ${formatBytes(next.size)} — the limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`,
      );
      return;
    }
    const inferred = inferArtifactTypeFromMime(next.type, next.name);
    if (!inferred) {
      setError(
        "Unsupported file type. Use .md, .html, .json, .txt, or an image file.",
      );
      return;
    }
    setFile(next);
    setType(inferred);
    // Only overwrite the title field if the user hasn't typed one yet.
    setTitle((prev) =>
      prev.trim().length === 0 ? filenameWithoutExtension(next.name) : prev,
    );
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const picked = e.target.files?.[0] ?? null;
      acceptFile(picked);
      // Reset so picking the same file twice still fires change.
      e.target.value = "";
    },
    [acceptFile],
  );

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(true);
  }, []);
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  }, []);
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);
      const dropped = e.dataTransfer.files?.[0] ?? null;
      acceptFile(dropped);
    },
    [acceptFile],
  );

  const clearFile = useCallback(() => {
    setFile(null);
    setError(null);
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);

    try {
      if (uploadMode && file) {
        await uploadArtifactFile(file, {
          serverId,
          ...(channelId ? { channelId } : {}),
          title: title.trim(),
          ...(summary.trim() ? { summary: summary.trim() } : {}),
        });
      } else {
        await createArtifact({
          serverId,
          channelId,
          type,
          title: title.trim(),
          summary: summary.trim() || undefined,
          content,
        });
      }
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
    uploadMode,
    file,
    uploadArtifactFile,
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
            <label className={styles.label}>Source</label>
            {file ? (
              <div className={styles.stagedFileRow}>
                <div className={styles.stagedFileIcon} aria-hidden="true">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
                  </svg>
                </div>
                <div className={styles.stagedFileMeta}>
                  <span className={styles.stagedFileName}>{file.name}</span>
                  <span className={styles.stagedFileSub}>
                    {type.toUpperCase()} · {formatBytes(file.size)}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.stagedFileClear}
                  onClick={clearFile}
                  aria-label="Remove file"
                  title="Remove file"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                  </svg>
                </button>
              </div>
            ) : (
              <div
                className={`${styles.dropzone} ${dragActive ? styles.dropzoneActive : ""}`}
                onClick={openFilePicker}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") openFilePicker();
                }}
              >
                <span className={styles.dropzoneTitle}>
                  Drop a file or click to browse
                </span>
                <span className={styles.dropzoneHint}>
                  .md, .html, .json, .txt, or an image (max 5 MB) — or paste
                  content below
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT_ATTR}
                  className={styles.hiddenFileInput}
                  onChange={handleFileInputChange}
                />
              </div>
            )}
          </div>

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

          {!uploadMode && (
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
          )}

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

          {!uploadMode && (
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
          )}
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
            {submitting
              ? "Creating..."
              : uploadMode
                ? "Upload Artifact"
                : "Create Artifact"}
          </button>
        </footer>
      </div>
    </div>
  );
}
