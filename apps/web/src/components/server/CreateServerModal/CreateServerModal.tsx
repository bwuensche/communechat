// Create server modal component

import { useState, useRef, useEffect, useActionState } from "react";
import { useServerStore } from "../../../stores/servers";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./CreateServerModal.module.css";

interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FormState = { error: string | null; success: boolean };

export function CreateServerModal({ isOpen, onClose }: CreateServerModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { createServer } = useServerStore();

  const [formState, submitAction, isPending] = useActionState(
    async (_prev: FormState, formData: FormData): Promise<FormState> => {
      const serverName = formData.get("name") as string;
      const serverDescription = formData.get("description") as string;
      try {
        await createServer(
          serverName,
          serverDescription || undefined,
          iconFile || undefined,
        );
        return { error: null, success: true };
      } catch (err: unknown) {
        return {
          error: (err as Error).message || "Failed to create server",
          success: false,
        };
      }
    },
    { error: null, success: false },
  );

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

  // Close on success
  useEffect(() => {
    if (formState.success) {
      handleClose();
    }
  }, [formState.success]);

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

  const handleClose = () => {
    setName("");
    setDescription("");
    setIconFile(null);
    setIconPreview(null);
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

        <form action={submitAction}>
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
              name="name"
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
              name="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What's this server about?"
              maxLength={500}
              className={styles.textarea}
              rows={3}
            />
          </label>

          {formState.error && <p className={styles.error}>{formState.error}</p>}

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
              disabled={isPending || !name.trim()}
              className={styles.submitButton}
            >
              {isPending ? "Creating..." : "Create Server"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
