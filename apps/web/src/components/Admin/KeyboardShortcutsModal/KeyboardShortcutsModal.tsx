/**
 * Keyboard Shortcuts Modal Component
 * Help modal showing all available keyboard shortcuts
 *
 * @example
 * <KeyboardShortcutsModal />
 */

import { useEffect, useRef, memo } from "react";
import { createPortal } from "react-dom";
import {
  useShortcutsStore,
  selectHelpModalOpen,
} from "../../../stores/shortcuts";
import styles from "./KeyboardShortcutsModal.module.css";

// ============================================================================
// Icons
// ============================================================================

function KeyboardIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2" y="4" width="20" height="16" rx="2" ry="2" />
      <line x1="6" y1="8" x2="6" y2="8" />
      <line x1="10" y1="8" x2="10" y2="8" />
      <line x1="14" y1="8" x2="14" y2="8" />
      <line x1="18" y1="8" x2="18" y2="8" />
      <line x1="8" y1="12" x2="8" y2="12" />
      <line x1="12" y1="12" x2="12" y2="12" />
      <line x1="16" y1="12" x2="16" y2="12" />
      <line x1="7" y1="16" x2="17" y2="16" />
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

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Format a key combo for display
 */
function formatCombo(combo: string): string[] {
  const parts = combo.split("+");
  return parts.map((part) => {
    const key = part.toLowerCase();
    switch (key) {
      case "ctrl":
      case "control":
        return "Ctrl";
      case "shift":
        return "Shift";
      case "alt":
        return "Alt";
      case "meta":
      case "cmd":
      case "command":
        return "⌘";
      case "escape":
      case "esc":
        return "Esc";
      case "enter":
        return "↵";
      case "space":
        return "Space";
      case "arrowup":
        return "↑";
      case "arrowdown":
        return "↓";
      case "arrowleft":
        return "←";
      case "arrowright":
        return "→";
      default:
        return key.toUpperCase();
    }
  });
}

/**
 * Check if a key is a modifier
 */
function isModifier(key: string): boolean {
  const modifiers = ["ctrl", "shift", "alt", "⌘"];
  return modifiers.includes(key.toLowerCase());
}

// ============================================================================
// Component
// ============================================================================

export const KeyboardShortcutsModal = memo(function KeyboardShortcutsModal() {
  const isOpen = useShortcutsStore(selectHelpModalOpen);
  const closeHelpModal = useShortcutsStore((state) => state.closeHelpModal);
  const getShortcutsByCategory = useShortcutsStore(
    (state) => state.getShortcutsByCategory,
  );
  const modalRef = useRef<HTMLDivElement>(null);

  // Focus trap and escape handling
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeHelpModal();
      }
    };

    // Focus the modal
    modalRef.current?.focus();

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, closeHelpModal]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const categories = getShortcutsByCategory();
  const categoryOrder = ["Navigation", "Actions", "General", "Help"];
  const sortedCategories = Object.entries(categories).sort(([a], [b]) => {
    const aIndex = categoryOrder.indexOf(a);
    const bIndex = categoryOrder.indexOf(b);
    if (aIndex === -1 && bIndex === -1) return a.localeCompare(b);
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  return createPortal(
    <div className={styles.overlay} onClick={closeHelpModal}>
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(e) => e.stopPropagation()}
        tabIndex={-1}
      >
        {/* Header */}
        <div className={styles.header}>
          <h2 id="shortcuts-title" className={styles.title}>
            <span className={styles.titleIcon}>
              <KeyboardIcon />
            </span>
            Keyboard Shortcuts
          </h2>
          <button
            className={styles.closeButton}
            onClick={closeHelpModal}
            aria-label="Close shortcuts help"
            type="button"
          >
            <CloseIcon />
          </button>
        </div>

        {/* Content */}
        <div className={styles.content}>
          {sortedCategories.map(([category, shortcuts]) => (
            <div key={category} className={styles.category}>
              <h3 className={styles.categoryTitle}>{category}</h3>
              <div className={styles.shortcutList}>
                {shortcuts.map((shortcut) => {
                  const keys = formatCombo(shortcut.combo);
                  return (
                    <div key={shortcut.key} className={styles.shortcutItem}>
                      <span className={styles.shortcutDescription}>
                        {shortcut.description}
                      </span>
                      <div className={styles.shortcutKeys}>
                        {keys.map((key, index) => (
                          <span key={index}>
                            <span
                              className={`${styles.key} ${isModifier(key) ? styles.keySpecial : ""}`}
                            >
                              {key}
                            </span>
                            {index < keys.length - 1 && (
                              <span className={styles.keySeparator}>+</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {sortedCategories.length === 0 && (
            <div className={styles.category}>
              <p
                style={{
                  color: "var(--color-text-secondary)",
                  textAlign: "center",
                }}
              >
                No shortcuts configured
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className={styles.footer}>
          <p className={styles.footerText}>
            Press <span className={styles.footerKey}>?</span> to toggle this
            help
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
});

export default KeyboardShortcutsModal;
