/**
 * Keyboard Shortcuts Store
 * Zustand store for managing global keyboard shortcuts
 */

import { create } from "zustand";

// ============================================================================
// Types
// ============================================================================

export interface ShortcutDefinition {
  /** Unique key for the shortcut */
  key: string;
  /** Key combination (e.g., 'ctrl+k', 'shift+?', 'escape') */
  combo: string;
  /** Human-readable description */
  description: string;
  /** Category for grouping in help modal */
  category?: string;
  /** Callback when shortcut is triggered */
  handler: () => void;
  /** Whether shortcut is enabled */
  enabled?: boolean;
  /** Whether to prevent default browser behavior */
  preventDefault?: boolean;
}

interface ShortcutsState {
  shortcuts: Map<string, ShortcutDefinition>;
  helpModalOpen: boolean;
  registerShortcut: (shortcut: ShortcutDefinition) => void;
  unregisterShortcut: (key: string) => void;
  openHelpModal: () => void;
  closeHelpModal: () => void;
  toggleHelpModal: () => void;
  getShortcutsByCategory: () => Record<string, ShortcutDefinition[]>;
}

// ============================================================================
// Store
// ============================================================================

export const useShortcutsStore = create<ShortcutsState>((set, get) => ({
  shortcuts: new Map(),
  helpModalOpen: false,

  registerShortcut: (shortcut) => {
    set((state) => {
      const newShortcuts = new Map(state.shortcuts);
      newShortcuts.set(shortcut.key, {
        enabled: true,
        preventDefault: true,
        ...shortcut,
      });
      return { shortcuts: newShortcuts };
    });
  },

  unregisterShortcut: (key) => {
    set((state) => {
      const newShortcuts = new Map(state.shortcuts);
      newShortcuts.delete(key);
      return { shortcuts: newShortcuts };
    });
  },

  openHelpModal: () => set({ helpModalOpen: true }),
  closeHelpModal: () => set({ helpModalOpen: false }),
  toggleHelpModal: () =>
    set((state) => ({ helpModalOpen: !state.helpModalOpen })),

  getShortcutsByCategory: () => {
    const shortcuts = get().shortcuts;
    const categories: Record<string, ShortcutDefinition[]> = {};

    shortcuts.forEach((shortcut) => {
      const category = shortcut.category || "General";
      if (!categories[category]) {
        categories[category] = [];
      }
      categories[category].push(shortcut);
    });

    return categories;
  },
}));

// ============================================================================
// Selectors
// ============================================================================

export const selectHelpModalOpen = (state: ShortcutsState) =>
  state.helpModalOpen;
export const selectShortcuts = (state: ShortcutsState) => state.shortcuts;
