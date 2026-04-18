// Shared avatar-upload shell used by user + agent wrappers.
// Owns: preview, selected-file, error state, loading state.
// Callers inject the store-specific upload/remove actions.

import { useState, useRef, useCallback } from "react";
import { UserAvatar } from "../UserAvatar/UserAvatar";
import styles from "./ActorAvatarUpload.module.css";

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export interface ActorAvatarUploadProps {
  actorId: string;
  name: string;
  avatarUrl?: string | null;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => Promise<void>;
  changeAriaLabel?: string;
  removeLabel?: string;
  selectAriaLabel?: string;
}

export function ActorAvatarUpload({
  actorId,
  name,
  avatarUrl,
  onUpload,
  onRemove,
  changeAriaLabel = "Change avatar",
  removeLabel = "Remove avatar",
  selectAriaLabel = "Select avatar image",
}: ActorAvatarUploadProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;

      setError(null);

      if (!ALLOWED_TYPES.includes(file.type)) {
        setError("Please select a PNG, JPG, GIF, or WebP image");
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        setError("Image must be under 15MB");
        return;
      }

      setSelectedFile(file);
      const reader = new FileReader();
      reader.onload = () => setPreview(reader.result as string);
      reader.readAsDataURL(file);
    },
    [],
  );

  const handleUpload = useCallback(async () => {
    if (!selectedFile) return;
    setLoading(true);
    setError(null);
    try {
      await onUpload(selectedFile);
      setPreview(null);
      setSelectedFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload avatar");
    } finally {
      setLoading(false);
    }
  }, [selectedFile, onUpload]);

  const handleRemove = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await onRemove();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove avatar");
    } finally {
      setLoading(false);
    }
  }, [onRemove]);

  const handleCancel = useCallback(() => {
    setPreview(null);
    setSelectedFile(null);
    setError(null);
  }, []);

  const triggerFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const showPreview = preview !== null;
  const hasAvatar = avatarUrl != null;

  return (
    <div className={styles.container}>
      <div className={styles.avatarWrapper}>
        <button
          type="button"
          className={styles.avatarButton}
          onClick={triggerFileSelect}
          disabled={loading}
          aria-label={changeAriaLabel}
        >
          <UserAvatar
            userId={actorId}
            name={name}
            src={showPreview ? preview : avatarUrl}
            size="xl"
          />
          <div className={styles.overlay}>
            {loading ? (
              <div className={styles.spinner} aria-label="Uploading" />
            ) : (
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={styles.cameraIcon}
              >
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            )}
          </div>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={handleFileSelect}
          className={styles.fileInput}
          aria-label={selectAriaLabel}
        />
      </div>

      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}

      {showPreview && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.uploadButton}
            onClick={handleUpload}
            disabled={loading}
          >
            {loading ? "Uploading..." : "Upload"}
          </button>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={handleCancel}
            disabled={loading}
          >
            Cancel
          </button>
        </div>
      )}

      {!showPreview && hasAvatar && (
        <button
          type="button"
          className={styles.removeButton}
          onClick={handleRemove}
          disabled={loading}
        >
          {removeLabel}
        </button>
      )}
    </div>
  );
}
