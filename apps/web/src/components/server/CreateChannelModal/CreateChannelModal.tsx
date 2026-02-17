// Create channel modal component

import { useState, useEffect } from "react";
import { useChannelStore } from "../../../stores/channels";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./CreateChannelModal.module.css";

interface CreateChannelModalProps {
  isOpen: boolean;
  serverId: string;
  defaultCategoryId?: string;
  onClose: () => void;
}

export function CreateChannelModal({
  isOpen,
  serverId,
  defaultCategoryId,
  onClose,
}: CreateChannelModalProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<"text" | "voice">("text");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [topic, setTopic] = useState("");

  const { categories, createChannel, loading, error, clearError } =
    useChannelStore();

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    autoFocus: false, // Input has autoFocus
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

  useEffect(() => {
    if (defaultCategoryId) {
      setCategoryId(defaultCategoryId);
    }
  }, [defaultCategoryId]);

  if (!isOpen) return null;

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Convert to lowercase and replace spaces with hyphens
    const value = e.target.value.toLowerCase().replace(/\s+/g, "-");
    setName(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createChannel(serverId, {
        name,
        type,
        categoryId,
        topic: topic || undefined,
      });
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setName("");
    setType("text");
    setCategoryId(defaultCategoryId || null);
    setTopic("");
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
        aria-labelledby="create-channel-title"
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
        <h2 id="create-channel-title" className={styles.title}>
          Create Channel
        </h2>
        <p className={styles.subtitle}>
          Channels are where conversations happen.
        </p>

        <form onSubmit={handleSubmit}>
          {/* Channel Type */}
          <div className={styles.typeSection}>
            <span className={styles.labelText}>Channel Type</span>
            <div className={styles.typeOptions}>
              <label
                className={`${styles.typeOption} ${type === "text" ? styles.selected : ""}`}
              >
                <input
                  type="radio"
                  name="type"
                  value="text"
                  checked={type === "text"}
                  onChange={() => setType("text")}
                  className={styles.radioInput}
                />
                <span className={styles.typeIcon}>#</span>
                <div className={styles.typeInfo}>
                  <span className={styles.typeName}>Text</span>
                  <span className={styles.typeDesc}>
                    Send messages, images, and files
                  </span>
                </div>
              </label>
              <label
                className={`${styles.typeOption} ${type === "voice" ? styles.selected : ""}`}
              >
                <input
                  type="radio"
                  name="type"
                  value="voice"
                  checked={type === "voice"}
                  onChange={() => setType("voice")}
                  className={styles.radioInput}
                />
                <span className={styles.typeIcon}>
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                    <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
                  </svg>
                </span>
                <div className={styles.typeInfo}>
                  <span className={styles.typeName}>Voice</span>
                  <span className={styles.typeDesc}>
                    Talk with voice and video
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* Channel Name */}
          <label className={styles.label}>
            <span className={styles.labelText}>Channel Name</span>
            <div className={styles.nameInput}>
              <span className={styles.namePrefix}>#</span>
              <input
                type="text"
                value={name}
                onChange={handleNameChange}
                placeholder="new-channel"
                maxLength={64}
                pattern="[a-z0-9\-]+"
                required
                className={styles.input}
                autoFocus
              />
            </div>
            <span className={styles.nameHint}>
              Only lowercase letters, numbers, and hyphens
            </span>
          </label>

          {/* Category */}
          <label className={styles.label}>
            <span className={styles.labelText}>Category</span>
            <select
              value={categoryId || ""}
              onChange={(e) => setCategoryId(e.target.value || null)}
              className={styles.select}
            >
              <option value="">No category</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>

          {/* Topic */}
          <label className={styles.label}>
            <span className={styles.labelText}>Topic (Optional)</span>
            <textarea
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="What's this channel about?"
              maxLength={1024}
              className={styles.textarea}
              rows={2}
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
              {loading ? "Creating..." : "Create Channel"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
