/**
 * useKeyboardShortcuts Hook
 * Register and handle keyboard shortcuts
 */

import { useEffect, useRef } from "react";
import { useShortcutsStore, ShortcutDefinition } from "../stores/shortcuts";

interface UseKeyboardShortcutsOptions {
  shortcuts: ShortcutDefinition[];
  enabled?: boolean;
  scope?: HTMLElement | null;
}

interface ParsedCombo {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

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

function isInputElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") {
    return true;
  }
  return target.isContentEditable;
}

function matchesCombo(event: KeyboardEvent, combo: ParsedCombo): boolean {
  const eventKey = event.key.toLowerCase();
  const eventCode = event.code.toLowerCase();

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

export function useKeyboardShortcuts({
  shortcuts,
  enabled = true,
  scope,
}: UseKeyboardShortcutsOptions) {
  const { openHelpModal } = useShortcutsStore();
  const shortcutsRef = useRef(shortcuts);

  useEffect(() => {
    shortcutsRef.current = shortcuts;
  }, [shortcuts]);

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

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isInputElement(event.target) && event.key !== "Escape") {
        return;
      }

      if (event.key === "?" && event.shiftKey) {
        event.preventDefault();
        openHelpModal();
        return;
      }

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

export const DEFAULT_ADMIN_SHORTCUTS: ShortcutDefinition[] = [
  {
    key: "help",
    combo: "shift+?",
    description: "Show keyboard shortcuts",
    category: "Help",
    handler: () => {},
  },
  {
    key: "escape",
    combo: "escape",
    description: "Close modal/panel",
    category: "General",
    handler: () => {},
  },
];

export default useKeyboardShortcuts;
