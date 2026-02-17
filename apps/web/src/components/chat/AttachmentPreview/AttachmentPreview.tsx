// Attachment preview component for messages (F009)

import { useState } from "react";
import type { Attachment } from "../../../stores/messages";
import styles from "./AttachmentPreview.module.css";

interface AttachmentPreviewProps {
  attachments: Attachment[];
}

// Format file size for display
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Check if attachment is an image
function isImage(contentType: string): boolean {
  return contentType.startsWith("image/");
}

// Get icon for file type
function getFileIcon(contentType: string): string {
  if (contentType === "application/pdf") return "pdf";
  if (contentType === "text/plain") return "txt";
  if (contentType === "text/markdown") return "md";
  if (contentType === "application/json") return "json";
  if (contentType === "application/x-ndjson") return "jsonl";
  if (contentType === "text/yaml") return "yaml";
  if (contentType === "application/xml" || contentType === "text/xml")
    return "xml";
  if (contentType.startsWith("application/zip") || contentType.includes("zip"))
    return "zip";
  return "file";
}

export function AttachmentPreview({ attachments }: AttachmentPreviewProps) {
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  if (!attachments || attachments.length === 0) return null;

  return (
    <>
      <div className={styles.container}>
        {attachments.map((attachment) =>
          isImage(attachment.contentType) ? (
            <div key={attachment.id} className={styles.imageWrapper}>
              <img
                src={attachment.thumbnailUrl || attachment.url}
                alt={attachment.filename}
                className={styles.image}
                onClick={() => setLightboxImage(attachment.url)}
                loading="lazy"
              />
            </div>
          ) : (
            <a
              key={attachment.id}
              href={attachment.url}
              download={attachment.filename}
              className={styles.file}
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className={styles.fileIcon}>
                <FileIcon type={getFileIcon(attachment.contentType)} />
              </div>
              <div className={styles.fileInfo}>
                <span className={styles.fileName}>{attachment.filename}</span>
                <span className={styles.fileSize}>
                  {formatFileSize(attachment.size)}
                </span>
              </div>
              <div className={styles.downloadIcon}>
                <DownloadIcon />
              </div>
            </a>
          ),
        )}
      </div>

      {/* Lightbox for full-size images */}
      {lightboxImage && (
        <div className={styles.lightbox} onClick={() => setLightboxImage(null)}>
          <button
            className={styles.lightboxClose}
            onClick={() => setLightboxImage(null)}
          >
            <CloseIcon />
          </button>
          <img
            src={lightboxImage}
            alt="Full size"
            className={styles.lightboxImage}
          />
        </div>
      )}
    </>
  );
}

// Icon components
function FileIcon({ type }: { type: string }) {
  const colors: Record<string, string> = {
    pdf: "var(--color-error-500)",
    txt: "var(--color-text-muted)",
    md: "var(--color-text-muted)",
    json: "var(--color-primary-500)",
    jsonl: "var(--color-primary-500)",
    yaml: "var(--color-primary-500)",
    xml: "var(--color-primary-500)",
    zip: "var(--color-warning-500)",
    file: "var(--color-text-muted)",
  };

  const labels: Record<string, string> = {
    pdf: "PDF",
    txt: "TXT",
    md: "MD",
    json: "JSON",
    jsonl: "JSONL",
    yaml: "YAML",
    xml: "XML",
    zip: "ZIP",
  };

  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 24 24"
      fill={colors[type] || colors.file}
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
      {labels[type] && (
        <text x="7" y="17" fontSize="6" fill="var(--color-text-inverse)">
          {labels[type]}
        </text>
      )}
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </svg>
  );
}
