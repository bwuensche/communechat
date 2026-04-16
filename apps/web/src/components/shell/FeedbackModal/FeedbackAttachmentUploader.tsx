// F031: Feedback Attachment Uploader Component
// Drag-drop file uploader for feedback attachments

import { useRef, useState, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useFeedbackStore } from "../../../stores/feedback";
import {
  MAX_ATTACHMENTS_PER_REPORT,
  MAX_ATTACHMENT_SIZE,
  ALLOWED_ATTACHMENT_TYPES,
} from "@commune/types/feedback";
import styles from "./FeedbackAttachmentUploader.module.css";

// Format file size for display
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Check if file is an image
function isImage(file: File): boolean {
  return file.type.startsWith("image/");
}

export function FeedbackAttachmentUploader() {
  const {
    stagedFiles,
    uploadErrors,
    uploadingFiles,
    addStagedFiles,
    removeStagedFile,
  } = useFeedbackStore(
    useShallow((s) => ({
      stagedFiles: s.stagedFiles,
      uploadErrors: s.uploadErrors,
      uploadingFiles: s.uploadingFiles,
      addStagedFiles: s.addStagedFiles,
      removeStagedFile: s.removeStagedFile,
    })),
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localErrors, setLocalErrors] = useState<string[]>([]);

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      setLocalErrors([]);
      const result = addStagedFiles(Array.from(files));
      if (result.errors.length > 0) {
        setLocalErrors(result.errors);
      }
    },
    [addStagedFiles],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const files = e.dataTransfer.files;
      if (files.length > 0) {
        handleFiles(files);
      }
    },
    [handleFiles],
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        handleFiles(files);
      }
      // Reset input so same file can be selected again
      e.target.value = "";
    },
    [handleFiles],
  );

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const canAddMore = stagedFiles.length < MAX_ATTACHMENTS_PER_REPORT;
  const allErrors = [...localErrors, ...uploadErrors];

  return (
    <div className={styles.container}>
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALLOWED_ATTACHMENT_TYPES.join(",")}
        onChange={handleFileInputChange}
        className={styles.hiddenInput}
        disabled={!canAddMore || uploadingFiles}
      />

      {/* Drop zone */}
      <div
        className={`${styles.dropZone} ${isDragging ? styles.dragging : ""} ${!canAddMore ? styles.disabled : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={canAddMore ? openFilePicker : undefined}
      >
        <div className={styles.dropContent}>
          <UploadIcon />
          <span className={styles.dropText}>
            {canAddMore
              ? "Drop files here or click to upload"
              : `Maximum ${MAX_ATTACHMENTS_PER_REPORT} files reached`}
          </span>
          <span className={styles.dropHint}>
            PNG, JPG, GIF, WebP, PDF, TXT (max 5MB each)
          </span>
        </div>
      </div>

      {/* Staged files preview */}
      {stagedFiles.length > 0 && (
        <div className={styles.stagedFiles}>
          {stagedFiles.map((file, index) => (
            <div key={`${file.name}-${index}`} className={styles.stagedFile}>
              {isImage(file) ? (
                <img
                  src={URL.createObjectURL(file)}
                  alt={file.name}
                  className={styles.thumbnail}
                />
              ) : (
                <div className={styles.fileIcon}>
                  <FileIcon />
                </div>
              )}
              <div className={styles.fileInfo}>
                <span className={styles.fileName}>{file.name}</span>
                <span className={styles.fileSize}>
                  {formatFileSize(file.size)}
                </span>
              </div>
              <button
                type="button"
                className={styles.removeButton}
                onClick={(e) => {
                  e.stopPropagation();
                  removeStagedFile(index);
                  setLocalErrors([]);
                }}
                disabled={uploadingFiles}
                title="Remove file"
              >
                <CloseIcon />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Errors */}
      {allErrors.length > 0 && (
        <div className={styles.errors}>
          {allErrors.map((error, index) => (
            <div key={index} className={styles.error}>
              {error}
            </div>
          ))}
        </div>
      )}

      {/* Uploading indicator */}
      {uploadingFiles && (
        <div className={styles.uploading}>Uploading files...</div>
      )}
    </div>
  );
}

// Icon components
function UploadIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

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
      width="14"
      height="14"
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
