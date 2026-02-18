// File uploader component with drag-drop and paste support (F009)

import {
  useRef,
  useState,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import styles from "./FileUploader.module.css";

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB
const MAX_FILES = 10;
const ALLOWED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
  "application/x-ndjson",
  "application/zip",
  "application/x-zip-compressed",
  "text/yaml",
  "application/xml",
  "text/xml",
];

const ACCEPTED_EXTENSIONS = [".md", ".json", ".jsonl", ".yaml", ".yml", ".xml"];
const ACCEPT_INPUT_VALUE = [...ALLOWED_TYPES, ...ACCEPTED_EXTENSIONS].join(",");

const EXTENSION_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".md": "text/markdown",
  ".json": "application/json",
  ".jsonl": "application/x-ndjson",
  ".yaml": "text/yaml",
  ".yml": "text/yaml",
  ".xml": "text/xml",
  ".txt": "text/plain",
  ".zip": "application/zip",
};

function getEffectiveMimeType(file: File): string {
  const rawType = file.type?.trim().toLowerCase();
  const normalizedType = rawType ? (rawType.split(";")[0] ?? "") : "";
  const hasAllowedReportedType = ALLOWED_TYPES.includes(normalizedType);

  if (hasAllowedReportedType) return normalizedType;
  const ext = "." + file.name.split(".").pop()?.toLowerCase();
  return EXTENSION_TO_MIME[ext] || normalizedType;
}

export interface FileUploaderHandle {
  openFilePicker: () => void;
}

interface FileUploaderProps {
  onFilesSelected: (files: File[]) => void;
  stagedFiles: File[];
  onRemoveFile: (index: number) => void;
  disabled?: boolean;
  hideButton?: boolean;
}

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

// Validate files
function validateFiles(files: File[]): { valid: File[]; errors: string[] } {
  const valid: File[] = [];
  const errors: string[] = [];

  for (const file of files) {
    if (file.size > MAX_FILE_SIZE) {
      errors.push(`${file.name}: File too large (max 25MB)`);
    } else if (!ALLOWED_TYPES.includes(getEffectiveMimeType(file))) {
      errors.push(`${file.name}: Unsupported file type`);
    } else {
      valid.push(file);
    }
  }

  return { valid, errors };
}

export const FileUploader = forwardRef<FileUploaderHandle, FileUploaderProps>(
  function FileUploader(
    {
      onFilesSelected,
      stagedFiles,
      onRemoveFile,
      disabled = false,
      hideButton = false,
    },
    ref,
  ) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [errors, setErrors] = useState<string[]>([]);

    const handleFiles = useCallback(
      (files: FileList | File[]) => {
        const fileArray = Array.from(files);
        const remainingSlots = MAX_FILES - stagedFiles.length;

        if (fileArray.length > remainingSlots) {
          setErrors([
            `Can only add ${remainingSlots} more files (max ${MAX_FILES})`,
          ]);
          return;
        }

        const { valid, errors: validationErrors } = validateFiles(fileArray);
        setErrors(validationErrors);

        if (valid.length > 0) {
          onFilesSelected(valid);
        }
      },
      [stagedFiles.length, onFilesSelected],
    );

    const handleDragOver = useCallback(
      (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!disabled) {
          setIsDragging(true);
        }
      },
      [disabled],
    );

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

        if (disabled) return;

        const files = e.dataTransfer.files;
        if (files.length > 0) {
          handleFiles(files);
        }
      },
      [disabled, handleFiles],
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

    useImperativeHandle(ref, () => ({ openFilePicker }), [openFilePicker]);

    return (
      <div className={styles.container}>
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPT_INPUT_VALUE}
          onChange={handleFileInputChange}
          className={styles.hiddenInput}
          disabled={disabled}
        />

        {/* Attach button (hidden when rendered externally) */}
        {!hideButton && (
          <button
            type="button"
            className={styles.attachButton}
            onClick={openFilePicker}
            disabled={disabled || stagedFiles.length >= MAX_FILES}
            title="Attach files"
          >
            <AttachIcon />
          </button>
        )}

        {/* Drag overlay */}
        {isDragging && (
          <div
            className={styles.dragOverlay}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <div className={styles.dragContent}>
              <UploadIcon />
              <span>Drop files to upload</span>
            </div>
          </div>
        )}

        {/* Staged files preview */}
        {stagedFiles.length > 0 && (
          <div className={styles.stagedFiles}>
            {stagedFiles.map((file, index) => (
              <div key={`${file.name}-${index}`} className={styles.stagedFile}>
                {isImage(file) ? (
                  <img
                    src={URL.createObjectURL(file)}
                    alt={file.name}
                    className={styles.stagedImage}
                  />
                ) : (
                  <div className={styles.stagedFileIcon}>
                    <FileIcon />
                  </div>
                )}
                <span className={styles.stagedFileName}>{file.name}</span>
                <span className={styles.stagedFileSize}>
                  {formatFileSize(file.size)}
                </span>
                <button
                  type="button"
                  className={styles.removeButton}
                  onClick={() => onRemoveFile(index)}
                  title="Remove file"
                >
                  <CloseIcon />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Errors */}
        {errors.length > 0 && (
          <div className={styles.errors}>
            {errors.map((error, index) => (
              <div key={index} className={styles.error}>
                {error}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  },
);

// Export for use in MessageComposer drag/drop wrapper
export { MAX_FILE_SIZE, MAX_FILES, ALLOWED_TYPES, validateFiles };

// Icon components
export function AttachIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5a2.5 2.5 0 0 1 5 0v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5a2.5 2.5 0 0 0 5 0V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
      <path d="M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5v-2z" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </svg>
  );
}
