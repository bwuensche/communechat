/**
 * EditCategoryModal Tests
 * Tests for editing and deleting category functionality through store
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Category } from "@commune/types";

// Mock BroadcastChannel
vi.stubGlobal(
  "BroadcastChannel",
  vi.fn().mockImplementation(() => ({
    postMessage: vi.fn(),
    onmessage: null,
    close: vi.fn(),
  })),
);

// Mock fetch
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// Mock CSRF token getter
vi.mock("../../lib/csrf", () => ({
  getCsrfToken: vi.fn(() => "mock-csrf-token"),
  CSRF_HEADER_NAME: "X-CSRF-Token",
}));

import { useChannelStore } from "../../../stores/channels";

describe("EditCategoryModal - Category Store Integration", () => {
  const mockCategory: Category = {
    id: "cat-1",
    name: "Test Category",
    serverId: "server-1",
    position: 0,
    createdAt: new Date(),
  };

  const mockCategoryWithChannels = {
    ...mockCategory,
    channels: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockClear();

    // Reset store state
    useChannelStore.setState({
      categories: [mockCategoryWithChannels],
      uncategorized: [],
      currentChannel: null,
      channelOverrides: new Map(),
      loading: false,
      error: null,
    });
  });

  describe("updateCategory", () => {
    it("should update category name successfully", async () => {
      const updatedCategory = {
        ...mockCategory,
        name: "Updated Category",
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ category: updatedCategory }),
      });

      await useChannelStore.getState().updateCategory("cat-1", {
        name: "Updated Category",
      });

      const state = useChannelStore.getState();
      expect(state.categories[0]!.name).toBe("Updated Category");
      expect(state.loading).toBe(false);
      expect(state.error).toBe(null);
    });

    it("should send PATCH request with correct parameters", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ category: mockCategory }),
      });

      await useChannelStore.getState().updateCategory("cat-1", {
        name: "New Name",
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/categories/cat-1"),
        expect.objectContaining({
          method: "PATCH",
          headers: expect.objectContaining({
            "Content-Type": "application/json",
          }),
          credentials: "include",
          body: JSON.stringify({ name: "New Name" }),
        }),
      );
    });

    it("should set loading state during update", async () => {
      let resolvePromise: (value: unknown) => void;
      const promise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      mockFetch.mockReturnValueOnce(promise);

      const updatePromise = useChannelStore.getState().updateCategory("cat-1", {
        name: "New Name",
      });

      // Check loading state is true
      expect(useChannelStore.getState().loading).toBe(true);

      // Resolve the promise
      resolvePromise!({
        ok: true,
        json: async () => ({ category: mockCategory }),
      });

      await updatePromise;

      // Check loading state is false after completion
      expect(useChannelStore.getState().loading).toBe(false);
    });

    it("should handle update errors gracefully", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Failed to update category" }),
      });

      await expect(
        useChannelStore.getState().updateCategory("cat-1", {
          name: "New Name",
        }),
      ).rejects.toThrow("Failed to update category");

      const state = useChannelStore.getState();
      expect(state.error).toBe("Failed to update category");
      expect(state.loading).toBe(false);
    });

    it("should not modify categories on error", async () => {
      const originalName = mockCategory.name;

      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Update failed" }),
      });

      try {
        await useChannelStore.getState().updateCategory("cat-1", {
          name: "New Name",
        });
      } catch (error) {
        // Expected error
      }

      const state = useChannelStore.getState();
      expect(state.categories[0]!.name).toBe(originalName);
    });

    it("should update only the specified category", async () => {
      const category2 = {
        id: "cat-2",
        name: "Category 2",
        serverId: "server-1",
        position: 1,
        createdAt: new Date(),
        channels: [],
      };

      useChannelStore.setState({
        categories: [mockCategoryWithChannels, category2],
      });

      const updatedCategory = {
        ...mockCategory,
        name: "Updated Category",
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ category: updatedCategory }),
      });

      await useChannelStore.getState().updateCategory("cat-1", {
        name: "Updated Category",
      });

      const state = useChannelStore.getState();
      expect(state.categories[0]!.name).toBe("Updated Category");
      expect(state.categories[1]!.name).toBe("Category 2");
    });

    it("should clear error before update", async () => {
      useChannelStore.setState({ error: "Previous error" });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ category: mockCategory }),
      });

      await useChannelStore.getState().updateCategory("cat-1", {
        name: "New Name",
      });

      expect(useChannelStore.getState().error).toBe(null);
    });
  });

  describe("deleteCategory", () => {
    it("should delete category successfully", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await useChannelStore.getState().deleteCategory("cat-1");

      const state = useChannelStore.getState();
      expect(state.categories).toHaveLength(0);
      expect(state.loading).toBe(false);
      expect(state.error).toBe(null);
    });

    it("should send DELETE request with correct parameters", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await useChannelStore.getState().deleteCategory("cat-1");

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/categories/cat-1"),
        expect.objectContaining({
          method: "DELETE",
          credentials: "include",
        }),
      );
    });

    it("should move channels to uncategorized when deleting category", async () => {
      const channel1 = {
        id: "ch-1",
        name: "channel-1",
        type: "text" as const,
        serverId: "server-1",
        categoryId: "cat-1",
        position: 0,
        topic: null,
        createdAt: new Date(),
      };

      const channel2 = {
        id: "ch-2",
        name: "channel-2",
        type: "text" as const,
        serverId: "server-1",
        categoryId: "cat-1",
        position: 1,
        topic: null,
        createdAt: new Date(),
      };

      const categoryWithChannels = {
        ...mockCategory,
        channels: [channel1, channel2],
      };

      useChannelStore.setState({
        categories: [categoryWithChannels],
        uncategorized: [],
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await useChannelStore.getState().deleteCategory("cat-1");

      const state = useChannelStore.getState();
      expect(state.categories).toHaveLength(0);
      expect(state.uncategorized).toHaveLength(2);
      expect(state.uncategorized[0]!.categoryId).toBe(null);
      expect(state.uncategorized[1]!.categoryId).toBe(null);
    });

    it("should handle delete errors gracefully", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Failed to delete category" }),
      });

      await expect(
        useChannelStore.getState().deleteCategory("cat-1"),
      ).rejects.toThrow("Failed to delete category");

      const state = useChannelStore.getState();
      expect(state.error).toBe("Failed to delete category");
      expect(state.loading).toBe(false);
    });

    it("should not modify categories on delete error", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Delete failed" }),
      });

      try {
        await useChannelStore.getState().deleteCategory("cat-1");
      } catch (error) {
        // Expected error
      }

      const state = useChannelStore.getState();
      expect(state.categories).toHaveLength(1);
      expect(state.categories[0]!.id).toBe("cat-1");
    });

    it("should delete only the specified category", async () => {
      const category2 = {
        id: "cat-2",
        name: "Category 2",
        serverId: "server-1",
        position: 1,
        createdAt: new Date(),
        channels: [],
      };

      useChannelStore.setState({
        categories: [mockCategoryWithChannels, category2],
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await useChannelStore.getState().deleteCategory("cat-1");

      const state = useChannelStore.getState();
      expect(state.categories).toHaveLength(1);
      expect(state.categories[0]!.id).toBe("cat-2");
    });

    it("should set loading state during delete", async () => {
      let resolvePromise: (value: unknown) => void;
      const promise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      mockFetch.mockReturnValueOnce(promise);

      const deletePromise = useChannelStore.getState().deleteCategory("cat-1");

      // Check loading state is true
      expect(useChannelStore.getState().loading).toBe(true);

      // Resolve the promise
      resolvePromise!({
        ok: true,
        json: async () => ({}),
      });

      await deletePromise;

      // Check loading state is false after completion
      expect(useChannelStore.getState().loading).toBe(false);
    });

    it("should clear error before delete", async () => {
      useChannelStore.setState({ error: "Previous error" });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await useChannelStore.getState().deleteCategory("cat-1");

      expect(useChannelStore.getState().error).toBe(null);
    });
  });

  describe("clearError", () => {
    it("should clear error state", () => {
      useChannelStore.setState({ error: "Some error" });

      useChannelStore.getState().clearError();

      expect(useChannelStore.getState().error).toBe(null);
    });

    it("should not affect other state properties", () => {
      const initialState = {
        categories: [mockCategoryWithChannels],
        uncategorized: [],
        currentChannel: null,
        channelOverrides: new Map(),
        loading: true,
        error: "Some error",
      };

      useChannelStore.setState(initialState);

      useChannelStore.getState().clearError();

      const state = useChannelStore.getState();
      expect(state.error).toBe(null);
      expect(state.loading).toBe(true);
      expect(state.categories).toEqual(initialState.categories);
    });
  });

  describe("modal interaction patterns", () => {
    it("should handle typical edit flow", async () => {
      // 1. Modal opens with category data
      expect(useChannelStore.getState().categories[0]!.name).toBe(
        "Test Category",
      );

      // 2. User submits update
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          category: { ...mockCategory, name: "Updated Name" },
        }),
      });

      await useChannelStore.getState().updateCategory("cat-1", {
        name: "Updated Name",
      });

      // 3. Store updates and modal can close
      expect(useChannelStore.getState().categories[0]!.name).toBe(
        "Updated Name",
      );
      expect(useChannelStore.getState().error).toBe(null);
    });

    it("should handle delete confirmation flow", async () => {
      // 1. First click enters confirmation state (handled by component)
      // 2. Second click executes delete
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await useChannelStore.getState().deleteCategory("cat-1");

      // 3. Store updates and modal can close
      expect(useChannelStore.getState().categories).toHaveLength(0);
      expect(useChannelStore.getState().error).toBe(null);
    });

    it("should handle modal close with error clearing", () => {
      useChannelStore.setState({ error: "Some error" });

      // Modal close triggers clearError
      useChannelStore.getState().clearError();

      expect(useChannelStore.getState().error).toBe(null);
    });

    it("should handle escape key close with error clearing", () => {
      useChannelStore.setState({ error: "Some error" });

      // Escape key triggers onClose which calls clearError
      useChannelStore.getState().clearError();

      expect(useChannelStore.getState().error).toBe(null);
    });
  });
});
