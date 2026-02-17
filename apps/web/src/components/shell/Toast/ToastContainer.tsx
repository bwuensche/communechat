/**
 * Toast Container Component
 * Portal-based container for toast notifications
 *
 * @example
 * // Add to app root (e.g., App.tsx)
 * <ToastContainer position="top-right" maxVisible={5} />
 */

import { createPortal } from "react-dom";
import { useToastStore, selectToasts } from "../../../stores/toast";
import { ToastItem } from "./ToastItem";
import styles from "./Toast.module.css";

// ============================================================================
// Types
// ============================================================================

type ToastPosition =
  | "top-right"
  | "top-left"
  | "bottom-right"
  | "bottom-left"
  | "top-center"
  | "bottom-center";

interface ToastContainerProps {
  /** Position on screen */
  position?: ToastPosition;
  /** Maximum visible toasts */
  maxVisible?: number;
}

// ============================================================================
// Helper Functions
// ============================================================================

function getPositionClass(position: ToastPosition): string {
  const positionMap: Record<ToastPosition, string | undefined> = {
    "top-right": styles.topRight,
    "top-left": styles.topLeft,
    "bottom-right": styles.bottomRight,
    "bottom-left": styles.bottomLeft,
    "top-center": styles.topCenter,
    "bottom-center": styles.bottomCenter,
  };
  return positionMap[position] ?? styles.topRight ?? "";
}

// ============================================================================
// Component
// ============================================================================

export function ToastContainer({
  position = "top-right",
  maxVisible = 5,
}: ToastContainerProps) {
  const toasts = useToastStore(selectToasts);
  const removeToast = useToastStore((state) => state.removeToast);

  // Limit visible toasts
  const visibleToasts = toasts.slice(-maxVisible);

  // Don't render if no toasts
  if (visibleToasts.length === 0) {
    return null;
  }

  const positionClass = getPositionClass(position);

  return createPortal(
    <div
      className={`${styles.container} ${positionClass}`}
      role="region"
      aria-label="Notifications"
      aria-live="polite"
    >
      {visibleToasts.map((toast) => (
        <ToastItem
          key={toast.id}
          toast={toast}
          onDismiss={() => removeToast(toast.id)}
        />
      ))}
    </div>,
    document.body,
  );
}

export default ToastContainer;
