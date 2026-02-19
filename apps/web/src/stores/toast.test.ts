/**
 * Toast Notification Store Tests
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useToastStore, selectToasts, selectToastCount } from "./toast";

describe("toast store", () => {
  beforeEach(() => {
    // Reset store state before each test
    useToastStore.setState({ toasts: [] });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("addToast", () => {
    it("should add a toast to the store", () => {
      const id = useToastStore.getState().addToast({
        type: "success",
        title: "Test Toast",
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts.length).toBe(1);
      expect(toasts[0]!.id).toBe(id);
      expect(toasts[0]!.title).toBe("Test Toast");
      expect(toasts[0]!.type).toBe("success");
    });

    it("should generate unique IDs for each toast", () => {
      const id1 = useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast 1" });
      const id2 = useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast 2" });

      expect(id1).not.toBe(id2);
    });

    it("should set createdAt timestamp", () => {
      const before = Date.now();
      useToastStore.getState().addToast({ type: "info", title: "Test" });
      const after = Date.now();

      const toast = useToastStore.getState().toasts[0]!;
      expect(toast.createdAt).toBeGreaterThanOrEqual(before);
      expect(toast.createdAt).toBeLessThanOrEqual(after);
    });

    it("should use default duration based on type", () => {
      useToastStore.getState().addToast({ type: "success", title: "Success" });
      expect(useToastStore.getState().toasts[0]!.duration).toBe(5000);

      useToastStore.getState().addToast({ type: "error", title: "Error" });
      expect(useToastStore.getState().toasts[1]!.duration).toBe(8000);

      useToastStore.getState().addToast({ type: "warning", title: "Warning" });
      expect(useToastStore.getState().toasts[2]!.duration).toBe(6000);

      useToastStore.getState().addToast({ type: "info", title: "Info" });
      expect(useToastStore.getState().toasts[3]!.duration).toBe(5000);
    });

    it("should allow custom duration", () => {
      useToastStore.getState().addToast({
        type: "success",
        title: "Custom Duration",
        duration: 10000,
      });

      expect(useToastStore.getState().toasts[0]!.duration).toBe(10000);
    });

    it("should include optional message", () => {
      useToastStore.getState().addToast({
        type: "success",
        title: "Title",
        message: "Detailed message",
      });

      expect(useToastStore.getState().toasts[0]!.message).toBe(
        "Detailed message",
      );
    });

    it("should include optional action", () => {
      const onClick = vi.fn();
      useToastStore.getState().addToast({
        type: "success",
        title: "With Action",
        action: { label: "Undo", onClick },
      });

      const toast = useToastStore.getState().toasts[0]!;
      expect(toast.action?.label).toBe("Undo");
      toast.action?.onClick();
      expect(onClick).toHaveBeenCalled();
    });

    it("should auto-remove toast after duration", () => {
      useToastStore.getState().addToast({
        type: "success",
        title: "Auto Remove",
        duration: 3000,
      });

      expect(useToastStore.getState().toasts.length).toBe(1);

      vi.advanceTimersByTime(3000);

      expect(useToastStore.getState().toasts.length).toBe(0);
    });

    it("should not auto-remove toast when duration is 0", () => {
      useToastStore.getState().addToast({
        type: "success",
        title: "Permanent",
        duration: 0,
      });

      expect(useToastStore.getState().toasts.length).toBe(1);

      vi.advanceTimersByTime(60000); // 1 minute later

      expect(useToastStore.getState().toasts.length).toBe(1);
    });
  });

  describe("removeToast", () => {
    it("should remove a specific toast by ID", () => {
      const id1 = useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast 1", duration: 0 });
      const id2 = useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast 2", duration: 0 });

      expect(useToastStore.getState().toasts.length).toBe(2);

      useToastStore.getState().removeToast(id1);

      const toasts = useToastStore.getState().toasts;
      expect(toasts.length).toBe(1);
      expect(toasts[0]!.id).toBe(id2);
    });

    it("should do nothing if ID does not exist", () => {
      useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast", duration: 0 });
      expect(useToastStore.getState().toasts.length).toBe(1);

      useToastStore.getState().removeToast("non-existent-id");

      expect(useToastStore.getState().toasts.length).toBe(1);
    });
  });

  describe("clearAll", () => {
    it("should remove all toasts", () => {
      useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast 1", duration: 0 });
      useToastStore
        .getState()
        .addToast({ type: "error", title: "Toast 2", duration: 0 });
      useToastStore
        .getState()
        .addToast({ type: "warning", title: "Toast 3", duration: 0 });

      expect(useToastStore.getState().toasts.length).toBe(3);

      useToastStore.getState().clearAll();

      expect(useToastStore.getState().toasts.length).toBe(0);
    });

    it("should work when no toasts exist", () => {
      useToastStore.getState().clearAll();
      expect(useToastStore.getState().toasts.length).toBe(0);
    });
  });

  describe("selectors", () => {
    it("selectToasts should return toasts array", () => {
      useToastStore
        .getState()
        .addToast({ type: "success", title: "Test", duration: 0 });
      const state = useToastStore.getState();
      expect(selectToasts(state)).toBe(state.toasts);
    });

    it("selectToastCount should return number of toasts", () => {
      useToastStore
        .getState()
        .addToast({ type: "success", title: "Toast 1", duration: 0 });
      useToastStore
        .getState()
        .addToast({ type: "error", title: "Toast 2", duration: 0 });

      expect(selectToastCount(useToastStore.getState())).toBe(2);
    });
  });

  describe("multiple toasts", () => {
    it("should maintain order (newest last)", () => {
      useToastStore
        .getState()
        .addToast({ type: "success", title: "First", duration: 0 });
      useToastStore
        .getState()
        .addToast({ type: "error", title: "Second", duration: 0 });
      useToastStore
        .getState()
        .addToast({ type: "warning", title: "Third", duration: 0 });

      const toasts = useToastStore.getState().toasts;
      expect(toasts[0]!.title).toBe("First");
      expect(toasts[1]!.title).toBe("Second");
      expect(toasts[2]!.title).toBe("Third");
    });

    it("should handle concurrent auto-remove timers", () => {
      useToastStore
        .getState()
        .addToast({ type: "success", title: "Short", duration: 1000 });
      useToastStore
        .getState()
        .addToast({ type: "error", title: "Long", duration: 5000 });

      expect(useToastStore.getState().toasts.length).toBe(2);

      vi.advanceTimersByTime(1000);
      expect(useToastStore.getState().toasts.length).toBe(1);
      expect(useToastStore.getState().toasts[0]!.title).toBe("Long");

      vi.advanceTimersByTime(4000);
      expect(useToastStore.getState().toasts.length).toBe(0);
    });
  });
});
