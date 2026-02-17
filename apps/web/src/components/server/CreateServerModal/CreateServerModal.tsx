// Create server modal component

import { useState, useRef, useEffect } from "react";
import { useServerStore } from "../../../stores/servers";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./CreateServerModal.module.css";

interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CreateServerModal({ isOpen, onClose }: CreateServerModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { createServer, loading, error, clearError } = useServerStore();

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    restoreFocus: true,
  });

  // Handle Escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleIconChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setIconFile(file);
      const reader = new FileReader();
      reader.onload = () => setIconPreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createServer(name, description || undefined, iconFile || undefined);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setName("");
    setDescription("");
    setIconFile(null);
    setIconPreview(null);
    clearError();
    onClose();
  };

  return (
    <div className={styles.overlay}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-server-title"
      >
        <button
          className={styles.closeButton}
          onClick={handleClose}
          aria-label="Close"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
        <h2 id="create-server-title" className={styles.title}>
          Create a Server
        </h2>
        <p className={styles.subtitle}>
          Your server is where you and your friends hang out.
        </p>

        <form onSubmit={handleSubmit}>
          <div className={styles.iconUpload}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => fileInputRef.current?.click()}
            >
              {iconPreview ? (
                <img
                  src={iconPreview}
                  alt="Server icon"
                  className={styles.iconPreview}
                />
              ) : (
                <div className={styles.iconPlaceholder}>
                  <span className={styles.cameraIcon}>+</span>
                  <span className={styles.uploadText}>Upload</span>
                </div>
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif"
              onChange={handleIconChange}
              className={styles.fileInput}
            />
          </div>

          <label className={styles.label}>
            <span className={styles.labelText}>Server Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My Awesome Server"
              maxLength={100}
              required
              className={styles.input}
            />
          </label>

          <label className={styles.label}>
            <span className={styles.labelText}>Description (Optional)</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What's this server about?"
              maxLength={500}
              className={styles.textarea}
              rows={3}
            />
          </label>

          {error && <p className={styles.error}>{error}</p>}

          <div className={styles.actions}>
            <button
              type="button"
              onClick={handleClose}
              className={styles.cancelButton}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !name.trim()}
              className={styles.submitButton}
            >
              {loading ? "Creating..." : "Create Server"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
