// F031: Feedback Attachment Item Component
// Display individual attachment in admin report detail view

import { useState } from "react";
import type { FeedbackAttachment } from "@commune/types/feedback";
import styles from "./ReportDetailSlideOver.module.css";

interface FeedbackAttachmentItemProps {
  attachment: FeedbackAttachment;
}

// Construct URL from S3 key
// Uses environment variables for S3 configuration with local development defaults
function getAttachmentUrl(s3Key: string): string {
  const publicUrl =
    import.meta.env.VITE_S3_PUBLIC_URL || "http://127.0.0.1:9000";
  const bucket = import.meta.env.VITE_S3_BUCKET_FILES || "commune-files";
  return `${publicUrl}/${bucket}/${s3Key}`;
}

// Format file size for display
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Check if file is an image
function isImage(contentType: string): boolean {
  return contentType.startsWith("image/");
}

export function FeedbackAttachmentItem({
  attachment,
}: FeedbackAttachmentItemProps) {
  const [showLightbox, setShowLightbox] = useState(false);
  const url = getAttachmentUrl(attachment.s3Key);
  const isImageFile = isImage(attachment.contentType);

  return (
    <>
      <div className={styles.attachmentItem}>
        {isImageFile ? (
          <button
            type="button"
            className={styles.attachmentThumbnailButton}
            onClick={() => setShowLightbox(true)}
            title="Click to view full size"
          >
            <img
              src={url}
              alt={attachment.filename}
              className={styles.attachmentThumbnail}
            />
          </button>
        ) : (
          <div className={styles.attachmentFileIcon}>
            <FileIcon />
          </div>
        )}
        <div className={styles.attachmentInfo}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.attachmentName}
            download={attachment.filename}
          >
            {attachment.filename}
          </a>
          <span className={styles.attachmentSize}>
            {formatFileSize(attachment.size)}
          </span>
        </div>
      </div>

      {/* Lightbox for images */}
      {showLightbox && isImageFile && (
        <div
          className={styles.lightboxOverlay}
          onClick={() => setShowLightbox(false)}
        >
          <button
            className={styles.lightboxClose}
            onClick={() => setShowLightbox(false)}
            aria-label="Close"
          >
            <CloseIcon />
          </button>
          <img
            src={url}
            alt={attachment.filename}
            className={styles.lightboxImage}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}

// Icon components
function FileIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
