/**
 * useKeyboardShortcuts Hook
 * Register and handle keyboard shortcuts
 *
 * @example
 * useKeyboardShortcuts({
 *   shortcuts: [
 *     { key: 'search', combo: 'ctrl+k', description: 'Open search', handler: openSearch },
 *   ],
 * });
 */

import { useEffect, useRef } from "react";
import { useShortcutsStore, ShortcutDefinition } from "../stores/shortcuts";

// ============================================================================
// Types
// ============================================================================

interface UseKeyboardShortcutsOptions {
  /** Shortcuts to register */
  shortcuts: ShortcutDefinition[];
  /** Whether shortcuts are globally enabled */
  enabled?: boolean;
  /** Scoped element (defaults to document) */
  scope?: HTMLElement | null;
}

interface ParsedCombo {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Parse a key combo string into its parts
 */
function parseCombo(combo: string): ParsedCombo {
  const parts = combo.toLowerCase().split("+");
  const key = parts[parts.length - 1] ?? "";

  return {
    key,
    ctrl: parts.includes("ctrl") || parts.includes("control"),
    shift: parts.includes("shift"),
    alt: parts.includes("alt"),
    meta:
      parts.includes("meta") ||
      parts.includes("cmd") ||
      parts.includes("command"),
  };
}

/**
 * Check if the event target is an input element
 */
function isInputElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;

  const tagName = target.tagName.toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") {
    return true;
  }

  // Check for contenteditable
  if (target.isContentEditable) {
    return true;
  }

  return false;
}

/**
 * Check if event matches a shortcut combo
 */
function matchesCombo(event: KeyboardEvent, combo: ParsedCombo): boolean {
  // Handle special key names
  const eventKey = event.key.toLowerCase();
  const eventCode = event.code.toLowerCase();

  // Map common key names
  let keyMatch: boolean;

  if (combo.key === "?") {
    keyMatch = event.key === "?" || (event.shiftKey && event.key === "/");
  } else if (combo.key === "/") {
    keyMatch = eventKey === "/" || eventCode === "slash";
  } else if (combo.key === "escape" || combo.key === "esc") {
    keyMatch = eventKey === "escape";
  } else if (combo.key === "enter") {
    keyMatch = eventKey === "enter";
  } else if (combo.key === "space") {
    keyMatch = eventKey === " " || eventCode === "space";
  } else {
    keyMatch =
      eventKey === combo.key || eventCode.replace("key", "") === combo.key;
  }

  return (
    keyMatch &&
    event.ctrlKey === combo.ctrl &&
    event.shiftKey === combo.shift &&
    event.altKey === combo.alt &&
    event.metaKey === combo.meta
  );
}

// ============================================================================
// Hook
// ============================================================================

export function useKeyboardShortcuts({
  shortcuts,
  enabled = true,
  scope,
}: UseKeyboardShortcutsOptions) {
  const { openHelpModal } = useShortcutsStore();
  const shortcutsRef = useRef(shortcuts);

  // Update ref when shortcuts change
  useEffect(() => {
    shortcutsRef.current = shortcuts;
  }, [shortcuts]);

  // Register shortcuts on mount
  // NOTE: We use getState() instead of destructuring to avoid infinite loops
  // when the store functions are included in the dependency array
  useEffect(() => {
    if (!enabled) return;

    const { registerShortcut, unregisterShortcut } =
      useShortcutsStore.getState();

    shortcuts.forEach((shortcut) => {
      registerShortcut(shortcut);
    });

    return () => {
      shortcuts.forEach((shortcut) => {
        unregisterShortcut(shortcut.key);
      });
    };
  }, [shortcuts, enabled]);

  // Global keyboard listener
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      // Skip if typing in an input (except for Escape)
      if (isInputElement(event.target) && event.key !== "Escape") {
        return;
      }

      // Check for help modal shortcut (? key)
      if (event.key === "?" && event.shiftKey) {
        event.preventDefault();
        openHelpModal();
        return;
      }

      // Check registered shortcuts
      for (const shortcut of shortcutsRef.current) {
        if (shortcut.enabled === false) continue;

        const combo = parseCombo(shortcut.combo);

        if (matchesCombo(event, combo)) {
          if (shortcut.preventDefault !== false) {
            event.preventDefault();
          }
          shortcut.handler();
          return;
        }
      }
    };

    const target = scope || document;
    target.addEventListener("keydown", handleKeyDown as EventListener);

    return () => {
      target.removeEventListener("keydown", handleKeyDown as EventListener);
    };
  }, [enabled, scope, openHelpModal]);
}

// ============================================================================
// Default Shortcuts
// ============================================================================

export const DEFAULT_ADMIN_SHORTCUTS: ShortcutDefinition[] = [
  {
    key: "help",
    combo: "shift+?",
    description: "Show keyboard shortcuts",
    category: "Help",
    handler: () => {}, // Will be replaced by store
  },
  {
    key: "escape",
    combo: "escape",
    description: "Close modal/panel",
    category: "General",
    handler: () => {}, // Will be replaced contextually
  },
];

export default useKeyboardShortcuts;
