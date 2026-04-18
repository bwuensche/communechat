// F066: Agent Avatar Upload
// Displays an agent's avatar with click-to-upload and an optional remove button.
// Only owners or users with MANAGE_AGENTS should see this — the parent decides.

import { useState, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { UserAvatar } from "../../profile/UserAvatar/UserAvatar";
import { useAgentStore } from "../../../stores/agents";
import styles from "./AgentAvatarUpload.module.css";

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB — server resizes to 256×256
const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

interface AgentAvatarUploadProps {
  serverId: string;
  agentId: string;
  name: string;
  avatarUrl?: string | null;
}

export function AgentAvatarUpload({
  serverId,
  agentId,
  name,
  avatarUrl,
}: AgentAvatarUploadProps) {
  const { uploadAgentAvatar, removeAgentAvatar } = useAgentStore(
    useShallow((s) => ({
      uploadAgentAvatar: s.uploadAgentAvatar,
      removeAgentAvatar: s.removeAgentAvatar,
    })),
  );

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
      await uploadAgentAvatar(serverId, agentId, selectedFile);
      setPreview(null);
      setSelectedFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload avatar");
    } finally {
      setLoading(false);
    }
  }, [selectedFile, serverId, agentId, uploadAgentAvatar]);

  const handleRemove = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await removeAgentAvatar(serverId, agentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove avatar");
    } finally {
      setLoading(false);
    }
  }, [serverId, agentId, removeAgentAvatar]);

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
          aria-label="Change agent avatar"
        >
          <UserAvatar
            userId={agentId}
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
          aria-label="Select agent avatar image"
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
          Remove avatar
        </button>
      )}
    </div>
  );
}
