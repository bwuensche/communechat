/**
 * Toast Item Component
 * Individual toast notification with icon, content, and progress bar
 */

import { useState, useEffect, useCallback, memo } from "react";
import type { Toast, ToastType } from "../../../stores/toast";
import styles from "./Toast.module.css";

// ============================================================================
// Types
// ============================================================================

interface ToastItemProps {
  toast: Toast;
  onDismiss: () => void;
}

// ============================================================================
// Icons
// ============================================================================

function CheckIcon() {
  return (
    <svg
      className={styles.iconSvg}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function XCircleIcon() {
  return (
    <svg
      className={styles.iconSvg}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="15" y1="9" x2="9" y2="15" />
      <line x1="9" y1="9" x2="15" y2="15" />
    </svg>
  );
}

function AlertTriangleIcon() {
  return (
    <svg
      className={styles.iconSvg}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg
      className={styles.iconSvg}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      className={styles.closeSvg}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

const ICONS: Record<ToastType, () => React.JSX.Element> = {
  success: CheckIcon,
  error: XCircleIcon,
  warning: AlertTriangleIcon,
  info: InfoIcon,
};

// ============================================================================
// Helper Functions
// ============================================================================

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// ============================================================================
// Component
// ============================================================================

export const ToastItem = memo(function ToastItem({
  toast,
  onDismiss,
}: ToastItemProps) {
  const [isExiting, setIsExiting] = useState(false);

  const handleDismiss = useCallback(() => {
    setIsExiting(true);
    // Wait for exit animation
    setTimeout(onDismiss, 200);
  }, [onDismiss]);

  // Handle action click
  const handleActionClick = useCallback(() => {
    toast.action?.onClick();
    handleDismiss();
  }, [toast.action, handleDismiss]);

  // Auto-dismiss is handled by the store, but we need to trigger exit animation
  useEffect(() => {
    if (toast.duration && toast.duration > 0) {
      const timer = setTimeout(() => {
        setIsExiting(true);
      }, toast.duration - 200); // Start animation 200ms before removal
      return () => clearTimeout(timer);
    }
  }, [toast.duration]);

  const Icon = ICONS[toast.type];
  const typeClass = styles[`toast${capitalize(toast.type)}`];
  const iconClass = styles[`icon${capitalize(toast.type)}`];
  const progressClass = styles[`progress${capitalize(toast.type)}`];

  return (
    <div
      className={`${styles.toast} ${typeClass} ${isExiting ? styles.toastExiting : ""}`}
      role="alert"
      aria-live={toast.type === "error" ? "assertive" : "polite"}
      style={
        toast.duration && toast.duration > 0
          ? ({
              "--_toast-duration": `${toast.duration}ms`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <div className={styles.content}>
        {/* Icon */}
        <div className={`${styles.icon} ${iconClass}`}>
          <Icon />
        </div>

        {/* Text Content */}
        <div className={styles.textContent}>
          <p className={styles.title}>{toast.title}</p>
          {toast.message && <p className={styles.message}>{toast.message}</p>}
        </div>

        {/* Close Button */}
        <button
          className={styles.closeButton}
          onClick={handleDismiss}
          aria-label="Dismiss notification"
          type="button"
        >
          <CloseIcon />
        </button>
      </div>

      {/* Action Button */}
      {toast.action && (
        <div className={styles.action}>
          <button
            className={styles.actionButton}
            onClick={handleActionClick}
            type="button"
          >
            {toast.action.label}
          </button>
        </div>
      )}

      {/* Progress Bar */}
      {toast.duration && toast.duration > 0 && (
        <div className={styles.progressBar}>
          <div className={`${styles.progressFill} ${progressClass}`} />
        </div>
      )}
    </div>
  );
});

export default ToastItem;
