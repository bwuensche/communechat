// Create category modal component

import { useState, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useChannelStore } from "../../../stores/channels";
import styles from "./CreateCategoryModal.module.css";

interface CreateCategoryModalProps {
  isOpen: boolean;
  serverId: string;
  onClose: () => void;
}

export function CreateCategoryModal({
  isOpen,
  serverId,
  onClose,
}: CreateCategoryModalProps) {
  const [name, setName] = useState("");
  const { createCategory, loading, error, clearError } = useChannelStore(
    useShallow((s) => ({
      createCategory: s.createCategory,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCategory(serverId, name);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setName("");
    clearError();
    onClose();
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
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
        <h2 className={styles.title}>Create Category</h2>
        <p className={styles.subtitle}>
          Categories help organize your channels into groups.
        </p>

        <form onSubmit={handleSubmit}>
          <label className={styles.label}>
            <span className={styles.labelText}>Category Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. General, Projects, Voice"
              maxLength={64}
              required
              className={styles.input}
              autoFocus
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
              {loading ? "Creating..." : "Create Category"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
