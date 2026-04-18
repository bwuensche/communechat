// AvatarUpload component (F034)
// Allows users to upload, preview, and remove their profile picture

import { useState, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { UserAvatar } from "../UserAvatar/UserAvatar";
import { useAuthStore } from "../../../stores/auth";
import styles from "./AvatarUpload.module.css";

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB — server resizes to 256x256
const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

interface AvatarUploadProps {
  /** User ID for avatar color generation */
  userId: string;
  /** User display name for initials fallback */
  name: string;
  /** Current avatar URL */
  avatarUrl?: string | null;
}

export function AvatarUpload({ userId, name, avatarUrl }: AvatarUploadProps) {
  const {
    uploadAvatar,
    removeAvatar,
    avatarUploadLoading,
    avatarUploadError,
    clearAvatarUploadError,
  } = useAuthStore(
    useShallow((s) => ({
      uploadAvatar: s.uploadAvatar,
      removeAvatar: s.removeAvatar,
      avatarUploadLoading: s.avatarUploadLoading,
      avatarUploadError: s.avatarUploadError,
      clearAvatarUploadError: s.clearAvatarUploadError,
    })),
  );

  const [preview, setPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      // Clear previous errors
      setValidationError(null);
      clearAvatarUploadError();

      // Validate file type
      if (!ALLOWED_TYPES.includes(file.type)) {
        setValidationError("Please select a PNG, JPG, GIF, or WebP image");
        return;
      }

      // Validate file size
      if (file.size > MAX_FILE_SIZE) {
        setValidationError("Image must be under 15MB");
        return;
      }

      // Set preview
      setSelectedFile(file);
      const reader = new FileReader();
      reader.onload = () => setPreview(reader.result as string);
      reader.readAsDataURL(file);
    },
    [clearAvatarUploadError],
  );

  const handleUpload = useCallback(async () => {
    if (!selectedFile) return;

    try {
      await uploadAvatar(selectedFile);
      // Clear preview after successful upload
      setPreview(null);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch {
      // Error is handled by store
    }
  }, [selectedFile, uploadAvatar]);

  const handleRemove = useCallback(async () => {
    try {
      await removeAvatar();
    } catch {
      // Error is handled by store
    }
  }, [removeAvatar]);

  const handleCancel = useCallback(() => {
    setPreview(null);
    setSelectedFile(null);
    setValidationError(null);
    clearAvatarUploadError();
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [clearAvatarUploadError]);

  const triggerFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const displayError = validationError || avatarUploadError;
  const showPreview = preview !== null;
  const hasAvatar = avatarUrl !== null && avatarUrl !== undefined;

  return (
    <div className={styles.container}>
      <div className={styles.avatarWrapper}>
        <button
          type="button"
          className={styles.avatarButton}
          onClick={triggerFileSelect}
          disabled={avatarUploadLoading}
          aria-label="Change avatar"
        >
          <UserAvatar
            userId={userId}
            name={name}
            src={showPreview ? preview : avatarUrl}
            size="xl"
          />
          <div className={styles.overlay}>
            {avatarUploadLoading ? (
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
          aria-label="Select avatar image"
        />
      </div>

      {displayError && (
        <div className={styles.error} role="alert">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{displayError}</span>
        </div>
      )}

      {showPreview && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.uploadButton}
            onClick={handleUpload}
            disabled={avatarUploadLoading}
          >
            {avatarUploadLoading ? "Uploading..." : "Upload"}
          </button>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={handleCancel}
            disabled={avatarUploadLoading}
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
          disabled={avatarUploadLoading}
        >
          Remove Avatar
        </button>
      )}
    </div>
  );
}
