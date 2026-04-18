import { useState, useRef, useEffect, useActionState } from "react";
import { useServerStore } from "../../../stores/servers";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./CreateServerModal.module.css";

interface CreateServerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FormState = { error: string | null; success: boolean };

const ALLOWED_ICON_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];
// Server resizes icons to 512×512, so the client-side ceiling is a sanity cap.
const MAX_ICON_BYTES = 15 * 1024 * 1024;

function CameraIcon({
  size,
  strokeWidth,
}: {
  size: number;
  strokeWidth: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

export function CreateServerModal({ isOpen, onClose }: CreateServerModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [iconError, setIconError] = useState<string | null>(null);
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

  useEffect(() => {
    if (!iconFile) {
      setIconPreview(null);
      return;
    }
    const url = URL.createObjectURL(iconFile);
    setIconPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [iconFile]);

  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    restoreFocus: true,
  });

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (formState.success) {
      handleClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formState.success]);

  if (!isOpen) return null;

  const handleIconChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_ICON_TYPES.includes(file.type)) {
      setIconError("Must be a PNG, JPG, GIF, or WebP.");
      return;
    }
    if (file.size > MAX_ICON_BYTES) {
      setIconError("File must be under 15 MB.");
      return;
    }

    setIconError(null);
    setIconFile(file);
  };

  const handleRemoveIcon = () => {
    setIconFile(null);
    setIconError(null);
  };

  const handleClose = () => {
    setName("");
    setDescription("");
    setIconFile(null);
    setIconError(null);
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
          <div className={styles.iconSection}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => fileInputRef.current?.click()}
              disabled={isPending}
              aria-label={
                iconPreview ? "Change server logo" : "Upload server logo"
              }
            >
              {iconPreview ? (
                <>
                  <img
                    src={iconPreview}
                    alt="Server icon preview"
                    className={styles.iconPreview}
                  />
                  <div className={styles.iconOverlay} aria-hidden="true">
                    <CameraIcon size={18} strokeWidth={2} />
                    <span className={styles.overlayLabel}>Change</span>
                  </div>
                </>
              ) : (
                <div className={styles.iconPlaceholder} aria-hidden="true">
                  <CameraIcon size={22} strokeWidth={1.5} />
                  <span className={styles.placeholderLabel}>Upload logo</span>
                </div>
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,.png,.jpg,.jpeg,.gif,.webp"
              onChange={handleIconChange}
              className={styles.fileInput}
              tabIndex={-1}
              aria-hidden="true"
            />
            {iconPreview && !isPending && (
              <button
                type="button"
                className={styles.removeButton}
                onClick={handleRemoveIcon}
              >
                Remove
              </button>
            )}
            {iconError && (
              <p className={styles.iconError} role="alert">
                {iconError}
              </p>
            )}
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
