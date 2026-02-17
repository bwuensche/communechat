// Edit category modal component

import { useState, useEffect } from "react";
import type { Category } from "@commune/types";
import { useChannelStore } from "../../../stores/channels";
import styles from "./EditCategoryModal.module.css";

interface EditCategoryModalProps {
  isOpen: boolean;
  category: Category | null;
  onClose: () => void;
}

export function EditCategoryModal({
  isOpen,
  category,
  onClose,
}: EditCategoryModalProps) {
  const [name, setName] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const { updateCategory, deleteCategory, loading, error, clearError } =
    useChannelStore();

  useEffect(() => {
    if (category) {
      setName(category.name);
    }
  }, [category]);

  // Reset delete confirmation when modal opens
  useEffect(() => {
    if (isOpen) {
      setShowDeleteConfirm(false);
    }
  }, [isOpen]);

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

  if (!isOpen || !category) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateCategory(category.id, { name });
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleDelete = async () => {
    if (!showDeleteConfirm) {
      setShowDeleteConfirm(true);
      return;
    }

    try {
      await deleteCategory(category.id);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setShowDeleteConfirm(false);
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

        <h2 className={styles.title}>Edit Category</h2>

        <form onSubmit={handleSubmit}>
          {/* Category Name */}
          <label className={styles.label}>
            <span className={styles.labelText}>Category Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Category name"
              maxLength={64}
              required
              className={styles.input}
            />
          </label>

          {error && <p className={styles.error}>{error}</p>}

          <div className={styles.actionsRow}>
            <button
              type="button"
              onClick={handleDelete}
              className={
                showDeleteConfirm
                  ? styles.deleteButtonConfirm
                  : styles.deleteTextButton
              }
            >
              {showDeleteConfirm
                ? loading
                  ? "Deleting..."
                  : "Click again to confirm"
                : "Delete Category"}
            </button>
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
                {loading && !showDeleteConfirm ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
