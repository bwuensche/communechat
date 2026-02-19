/**
 * useKeyboardShortcuts Hook Tests
 * Tests for keyboard shortcuts hook including regression tests for infinite loop fix
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useShortcutsStore } from "../stores/shortcuts";

// Note: Since we can't use React Testing Library, we test the underlying store behavior
// and the logic that was causing the infinite loop issue

describe("useKeyboardShortcuts hook behavior", () => {
  beforeEach(() => {
    // Reset store state before each test
    useShortcutsStore.setState({
      shortcuts: new Map(),
      helpModalOpen: false,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("getState() pattern for stable references", () => {
    it("should allow registering shortcuts without triggering re-renders", () => {
      // Simulate what the hook does with getState()
      const { registerShortcut, unregisterShortcut } =
        useShortcutsStore.getState();

      // These should be stable references
      expect(typeof registerShortcut).toBe("function");
      expect(typeof unregisterShortcut).toBe("function");

      // Register a shortcut
      registerShortcut({
        key: "test-shortcut",
        combo: "ctrl+k",
        description: "Test",
        handler: () => {},
      });

      // The shortcut should be registered
      expect(useShortcutsStore.getState().shortcuts.has("test-shortcut")).toBe(
        true,
      );

      // Getting state again should return same functions
      const { registerShortcut: reg2, unregisterShortcut: unreg2 } =
        useShortcutsStore.getState();

      // Functions should still work
      unreg2("test-shortcut");
      expect(useShortcutsStore.getState().shortcuts.has("test-shortcut")).toBe(
        false,
      );
    });

    it("should handle rapid register/unregister cycles without issue", () => {
      // This simulates what could happen during rapid component mount/unmount
      const shortcuts = [
        { key: "nav-1", combo: "g+u", description: "Users", handler: () => {} },
        {
          key: "nav-2",
          combo: "g+s",
          description: "Servers",
          handler: () => {},
        },
        {
          key: "nav-3",
          combo: "g+a",
          description: "Activity",
          handler: () => {},
        },
      ];

      // Simulate 100 rapid mount/unmount cycles
      for (let i = 0; i < 100; i++) {
        const { registerShortcut, unregisterShortcut } =
          useShortcutsStore.getState();

        // Register all shortcuts (mount)
        shortcuts.forEach((s) => registerShortcut(s));

        // Verify they're registered
        expect(useShortcutsStore.getState().shortcuts.size).toBe(3);

        // Unregister all shortcuts (unmount)
        shortcuts.forEach((s) => unregisterShortcut(s.key));

        // Verify they're unregistered
        expect(useShortcutsStore.getState().shortcuts.size).toBe(0);
      }

      // If we got here without hanging, the test passes
      // The old implementation with deps array would have caused infinite loops
    });

    it("should maintain shortcut state correctly after multiple operations", () => {
      const { registerShortcut, unregisterShortcut } =
        useShortcutsStore.getState();

      // Register shortcuts
      registerShortcut({
        key: "shortcut-a",
        combo: "a",
        description: "Shortcut A",
        handler: () => {},
      });
      registerShortcut({
        key: "shortcut-b",
        combo: "b",
        description: "Shortcut B",
        handler: () => {},
      });

      expect(useShortcutsStore.getState().shortcuts.size).toBe(2);

      // Unregister one
      unregisterShortcut("shortcut-a");
      expect(useShortcutsStore.getState().shortcuts.size).toBe(1);
      expect(useShortcutsStore.getState().shortcuts.has("shortcut-a")).toBe(
        false,
      );
      expect(useShortcutsStore.getState().shortcuts.has("shortcut-b")).toBe(
        true,
      );

      // Re-register with different combo
      registerShortcut({
        key: "shortcut-a",
        combo: "shift+a",
        description: "Updated Shortcut A",
        handler: () => {},
      });

      expect(useShortcutsStore.getState().shortcuts.size).toBe(2);
      expect(
        useShortcutsStore.getState().shortcuts.get("shortcut-a")?.combo,
      ).toBe("shift+a");
    });
  });

  describe("shortcut registration behavior", () => {
    it("should set default values for enabled and preventDefault", () => {
      const { registerShortcut } = useShortcutsStore.getState();

      registerShortcut({
        key: "test",
        combo: "ctrl+k",
        description: "Test",
        handler: () => {},
      });

      const shortcut = useShortcutsStore.getState().shortcuts.get("test");
      expect(shortcut?.enabled).toBe(true);
      expect(shortcut?.preventDefault).toBe(true);
    });

    it("should respect explicit enabled and preventDefault values", () => {
      const { registerShortcut } = useShortcutsStore.getState();

      registerShortcut({
        key: "test",
        combo: "ctrl+k",
        description: "Test",
        handler: () => {},
        enabled: false,
        preventDefault: false,
      });

      const shortcut = useShortcutsStore.getState().shortcuts.get("test");
      expect(shortcut?.enabled).toBe(false);
      expect(shortcut?.preventDefault).toBe(false);
    });

    it("should categorize shortcuts correctly", () => {
      const { registerShortcut } = useShortcutsStore.getState();

      registerShortcut({
        key: "nav-1",
        combo: "g+u",
        description: "Users",
        category: "Navigation",
        handler: () => {},
      });
      registerShortcut({
        key: "action-1",
        combo: "/",
        description: "Search",
        category: "Actions",
        handler: () => {},
      });
      registerShortcut({
        key: "other",
        combo: "escape",
        description: "Close",
        handler: () => {}, // No category - should default to General
      });

      const categories = useShortcutsStore.getState().getShortcutsByCategory();

      expect(categories["Navigation"]).toHaveLength(1);
      expect(categories["Actions"]).toHaveLength(1);
      expect(categories["General"]).toHaveLength(1);
    });
  });

  describe("regression: infinite loop prevention", () => {
    it("should not cause store updates when accessing functions via getState()", () => {
      // Track how many times the store is updated
      let updateCount = 0;
      const unsubscribe = useShortcutsStore.subscribe(() => {
        updateCount++;
      });

      // Simply accessing getState() should NOT trigger any updates
      const initialUpdateCount = updateCount;
      for (let i = 0; i < 100; i++) {
        useShortcutsStore.getState();
      }

      // No updates should have occurred
      expect(updateCount).toBe(initialUpdateCount);

      unsubscribe();
    });

    it("should only update store when actually registering/unregistering", () => {
      let updateCount = 0;
      const unsubscribe = useShortcutsStore.subscribe(() => {
        updateCount++;
      });

      const { registerShortcut, unregisterShortcut } =
        useShortcutsStore.getState();

      // Register - should trigger 1 update
      registerShortcut({
        key: "test",
        combo: "a",
        description: "Test",
        handler: () => {},
      });
      expect(updateCount).toBe(1);

      // Unregister - should trigger 1 more update
      unregisterShortcut("test");
      expect(updateCount).toBe(2);

      // Accessing getState() should not trigger more updates
      useShortcutsStore.getState();
      useShortcutsStore.getState();
      expect(updateCount).toBe(2);

      unsubscribe();
    });
  });
});
