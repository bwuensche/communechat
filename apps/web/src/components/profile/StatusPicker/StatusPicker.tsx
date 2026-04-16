// StatusPicker component (F008)
// Dropdown for setting user presence status

import { useState, useRef, useEffect } from "react";
import type { PresenceStatus } from "@commune/types";
import { useShallow } from "zustand/react/shallow";
import { usePresenceStore } from "../../../stores/presence";
import { PresenceIndicator } from "../PresenceIndicator/PresenceIndicator";
import styles from "./StatusPicker.module.css";

interface StatusPickerProps {
  onClose?: () => void;
}

const MAX_CUSTOM_STATUS_LENGTH = 128;
const WARNING_THRESHOLD = 0.8; // 80%

const statusOptions: {
  status: PresenceStatus;
  label: string;
  description: string;
}[] = [
  { status: "online", label: "Online", description: "Show as available" },
  { status: "idle", label: "Idle", description: "Show as away" },
  {
    status: "dnd",
    label: "Do Not Disturb",
    description: "Suppress notifications",
  },
  {
    status: "offline",
    label: "Invisible",
    description: "Appear offline to others",
  },
];

export function StatusPicker({ onClose }: StatusPickerProps) {
  const {
    myStatus,
    myCustomStatus,
    setStatus,
    setCustomStatus,
    loading,
    error,
    clearError,
  } = usePresenceStore(
    useShallow((s) => ({
      myStatus: s.myStatus,
      myCustomStatus: s.myCustomStatus,
      setStatus: s.setStatus,
      setCustomStatus: s.setCustomStatus,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );
  const [customStatusInput, setCustomStatusInput] = useState(
    myCustomStatus || "",
  );
  const [isEditingCustom, setIsEditingCustom] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when editing
  useEffect(() => {
    if (isEditingCustom && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isEditingCustom]);

  // Clear success message after delay
  useEffect(() => {
    if (successMessage) {
      const timer = setTimeout(() => setSuccessMessage(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [successMessage]);

  // Clear error when component unmounts or on close
  useEffect(() => {
    return () => clearError();
  }, [clearError]);

  const handleStatusChange = async (status: PresenceStatus) => {
    clearError();
    setSuccessMessage(null);
    await setStatus(status);
    if (!usePresenceStore.getState().error) {
      setSuccessMessage("Status updated");
      onClose?.();
    }
  };

  const handleCustomStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setSuccessMessage(null);
    const trimmed = customStatusInput.trim();
    await setCustomStatus(trimmed || null);
    if (!usePresenceStore.getState().error) {
      setSuccessMessage(
        trimmed ? "Custom status set" : "Custom status cleared",
      );
      setIsEditingCustom(false);
    }
  };

  const handleClearCustomStatus = async () => {
    clearError();
    setSuccessMessage(null);
    setCustomStatusInput("");
    await setCustomStatus(null);
    if (!usePresenceStore.getState().error) {
      setSuccessMessage("Custom status cleared");
      setIsEditingCustom(false);
    }
  };

  // Character counter helpers
  const charCount = customStatusInput.length;
  const isNearLimit = charCount >= MAX_CUSTOM_STATUS_LENGTH * WARNING_THRESHOLD;
  const isAtLimit = charCount >= MAX_CUSTOM_STATUS_LENGTH;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.title}>Set Status</span>
        {loading && <span className={styles.spinner} aria-label="Loading" />}
      </div>

      {/* Error message */}
      {error && (
        <div className={styles.errorBanner} role="alert">
          <span className={styles.errorIcon}>!</span>
          <span className={styles.errorText}>{error}</span>
          <button
            type="button"
            className={styles.errorDismiss}
            onClick={clearError}
            aria-label="Dismiss error"
          >
            &times;
          </button>
        </div>
      )}

      {/* Success message */}
      {successMessage && !error && (
        <div className={styles.successBanner} role="status">
          <span className={styles.successIcon}>&#10003;</span>
          <span className={styles.successText}>{successMessage}</span>
        </div>
      )}

      {/* Custom status section */}
      <div className={styles.customSection}>
        {isEditingCustom ? (
          <form
            onSubmit={handleCustomStatusSubmit}
            className={styles.customForm}
          >
            <input
              ref={inputRef}
              type="text"
              value={customStatusInput}
              onChange={(e) => setCustomStatusInput(e.target.value)}
              placeholder="What's happening?"
              maxLength={MAX_CUSTOM_STATUS_LENGTH}
              className={styles.customInput}
              disabled={loading}
              aria-describedby="char-counter"
            />
            <div className={styles.formFooter}>
              <span
                id="char-counter"
                className={`${styles.charCounter} ${isNearLimit ? styles.charCounterWarning : ""} ${isAtLimit ? styles.charCounterLimit : ""}`}
              >
                {charCount}/{MAX_CUSTOM_STATUS_LENGTH}
              </span>
              <div className={styles.customActions}>
                <button
                  type="button"
                  onClick={() => setIsEditingCustom(false)}
                  className={styles.cancelButton}
                  disabled={loading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.saveButton}
                  disabled={loading}
                >
                  {loading ? <span className={styles.buttonSpinner} /> : null}
                  Save
                </button>
              </div>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setIsEditingCustom(true)}
            className={styles.customButton}
          >
            {myCustomStatus ? (
              <span className={styles.customText}>{myCustomStatus}</span>
            ) : (
              <span className={styles.customPlaceholder}>
                Set a custom status
              </span>
            )}
          </button>
        )}
        {myCustomStatus && !isEditingCustom && (
          <button
            type="button"
            onClick={handleClearCustomStatus}
            className={styles.clearButton}
            aria-label="Clear custom status"
          >
            &times;
          </button>
        )}
      </div>

      <div className={styles.divider} />

      {/* Status options */}
      <div className={styles.options}>
        {statusOptions.map((option) => (
          <button
            key={option.status}
            type="button"
            onClick={() => handleStatusChange(option.status)}
            className={`${styles.option} ${myStatus === option.status ? styles.active : ""}`}
            disabled={loading}
          >
            <PresenceIndicator
              status={option.status}
              size="md"
              showBorder={false}
            />
            <div className={styles.optionText}>
              <span className={styles.optionLabel}>{option.label}</span>
              <span className={styles.optionDescription}>
                {option.description}
              </span>
            </div>
            {myStatus === option.status && (
              <span className={styles.checkmark}>&#10003;</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
