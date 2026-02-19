/**
 * Keyboard Shortcuts Store Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  useShortcutsStore,
  selectHelpModalOpen,
  selectShortcuts,
} from "./shortcuts";

describe("shortcuts store", () => {
  beforeEach(() => {
    // Reset store state before each test
    useShortcutsStore.setState({
      shortcuts: new Map(),
      helpModalOpen: false,
    });
  });

  describe("registerShortcut", () => {
    it("should register a new shortcut", () => {
      const shortcut = {
        key: "test-shortcut",
        combo: "ctrl+k",
        description: "Test shortcut",
        handler: () => {},
      };

      useShortcutsStore.getState().registerShortcut(shortcut);

      const shortcuts = useShortcutsStore.getState().shortcuts;
      expect(shortcuts.has("test-shortcut")).toBe(true);
      expect(shortcuts.get("test-shortcut")?.combo).toBe("ctrl+k");
    });

    it("should set default enabled and preventDefault values", () => {
      const shortcut = {
        key: "test-shortcut",
        combo: "ctrl+k",
        description: "Test shortcut",
        handler: () => {},
      };

      useShortcutsStore.getState().registerShortcut(shortcut);

      const registered = useShortcutsStore
        .getState()
        .shortcuts.get("test-shortcut");
      expect(registered?.enabled).toBe(true);
      expect(registered?.preventDefault).toBe(true);
    });

    it("should override with provided enabled and preventDefault values", () => {
      const shortcut = {
        key: "test-shortcut",
        combo: "ctrl+k",
        description: "Test shortcut",
        handler: () => {},
        enabled: false,
        preventDefault: false,
      };

      useShortcutsStore.getState().registerShortcut(shortcut);

      const registered = useShortcutsStore
        .getState()
        .shortcuts.get("test-shortcut");
      expect(registered?.enabled).toBe(false);
      expect(registered?.preventDefault).toBe(false);
    });

    it("should replace existing shortcut with same key", () => {
      const shortcut1 = {
        key: "test-shortcut",
        combo: "ctrl+k",
        description: "First shortcut",
        handler: () => {},
      };
      const shortcut2 = {
        key: "test-shortcut",
        combo: "ctrl+j",
        description: "Second shortcut",
        handler: () => {},
      };

      useShortcutsStore.getState().registerShortcut(shortcut1);
      useShortcutsStore.getState().registerShortcut(shortcut2);

      const shortcuts = useShortcutsStore.getState().shortcuts;
      expect(shortcuts.size).toBe(1);
      expect(shortcuts.get("test-shortcut")?.combo).toBe("ctrl+j");
    });
  });

  describe("unregisterShortcut", () => {
    it("should remove a registered shortcut", () => {
      const shortcut = {
        key: "test-shortcut",
        combo: "ctrl+k",
        description: "Test shortcut",
        handler: () => {},
      };

      useShortcutsStore.getState().registerShortcut(shortcut);
      expect(useShortcutsStore.getState().shortcuts.has("test-shortcut")).toBe(
        true,
      );

      useShortcutsStore.getState().unregisterShortcut("test-shortcut");
      expect(useShortcutsStore.getState().shortcuts.has("test-shortcut")).toBe(
        false,
      );
    });

    it("should do nothing if shortcut does not exist", () => {
      useShortcutsStore.getState().unregisterShortcut("non-existent");
      expect(useShortcutsStore.getState().shortcuts.size).toBe(0);
    });
  });

  describe("help modal", () => {
    it("should open help modal", () => {
      expect(useShortcutsStore.getState().helpModalOpen).toBe(false);

      useShortcutsStore.getState().openHelpModal();
      expect(useShortcutsStore.getState().helpModalOpen).toBe(true);
    });

    it("should close help modal", () => {
      useShortcutsStore.getState().openHelpModal();
      expect(useShortcutsStore.getState().helpModalOpen).toBe(true);

      useShortcutsStore.getState().closeHelpModal();
      expect(useShortcutsStore.getState().helpModalOpen).toBe(false);
    });

    it("should toggle help modal", () => {
      expect(useShortcutsStore.getState().helpModalOpen).toBe(false);

      useShortcutsStore.getState().toggleHelpModal();
      expect(useShortcutsStore.getState().helpModalOpen).toBe(true);

      useShortcutsStore.getState().toggleHelpModal();
      expect(useShortcutsStore.getState().helpModalOpen).toBe(false);
    });
  });

  describe("getShortcutsByCategory", () => {
    it("should group shortcuts by category", () => {
      const shortcuts = [
        {
          key: "nav-1",
          combo: "g+u",
          description: "Users",
          category: "Navigation",
          handler: () => {},
        },
        {
          key: "nav-2",
          combo: "g+s",
          description: "Servers",
          category: "Navigation",
          handler: () => {},
        },
        {
          key: "action-1",
          combo: "/",
          description: "Search",
          category: "Actions",
          handler: () => {},
        },
      ];

      shortcuts.forEach((s) =>
        useShortcutsStore.getState().registerShortcut(s),
      );

      const categories = useShortcutsStore.getState().getShortcutsByCategory();

      expect(Object.keys(categories)).toContain("Navigation");
      expect(Object.keys(categories)).toContain("Actions");
      expect(categories["Navigation"]!.length).toBe(2);
      expect(categories["Actions"]!.length).toBe(1);
    });

    it("should use General as default category", () => {
      const shortcut = {
        key: "test-shortcut",
        combo: "escape",
        description: "Close",
        handler: () => {},
        // No category specified
      };

      useShortcutsStore.getState().registerShortcut(shortcut);

      const categories = useShortcutsStore.getState().getShortcutsByCategory();
      expect(Object.keys(categories)).toContain("General");
      expect(categories["General"]!.length).toBe(1);
    });
  });

  describe("selectors", () => {
    it("selectHelpModalOpen should return helpModalOpen state", () => {
      const state = { helpModalOpen: true, shortcuts: new Map() } as any;
      expect(selectHelpModalOpen(state)).toBe(true);
    });

    it("selectShortcuts should return shortcuts map", () => {
      const map = new Map();
      const state = { helpModalOpen: false, shortcuts: map } as any;
      expect(selectShortcuts(state)).toBe(map);
    });
  });
});
