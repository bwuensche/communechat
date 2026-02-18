/**
 * NavigatorFilterBar Tests (F046: Message Navigator)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { NavigatorFilter } from "@commune/types";
import { NavigatorFilterBar } from "./NavigatorFilterBar";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function renderFilterBar(filters: NavigatorFilter, onRemoveFilter = vi.fn()) {
  act(() => {
    root.render(
      <NavigatorFilterBar filters={filters} onRemoveFilter={onRemoveFilter} />,
    );
  });
  return { onRemoveFilter };
}

describe("NavigatorFilterBar", () => {
  describe("rendering", () => {
    it("should return null when no filters are active", () => {
      renderFilterBar({});
      expect(container.children).toHaveLength(0);
    });

    it("should return null when only query filter is set", () => {
      renderFilterBar({ query: "test" });
      expect(container.children).toHaveLength(0);
    });

    it("should show author pill when authorId and authorName are set", () => {
      renderFilterBar({ authorId: "u1", authorName: "Alice" });

      const pills = container.querySelectorAll("span");
      expect(pills).toHaveLength(1);
      expect(pills[0]!.textContent).toContain("@Alice");
    });

    it("should show channel pill when channelId and channelName are set", () => {
      renderFilterBar({ channelId: "ch-1", channelName: "general" });

      const pills = container.querySelectorAll("span");
      expect(pills).toHaveLength(1);
      expect(pills[0]!.textContent).toContain("#general");
    });

    it("should show both pills when both filters are set", () => {
      renderFilterBar({
        authorId: "u1",
        authorName: "Alice",
        channelId: "ch-1",
        channelName: "general",
      });

      const pills = container.querySelectorAll("span");
      expect(pills).toHaveLength(2);
      expect(pills[0]!.textContent).toContain("@Alice");
      expect(pills[1]!.textContent).toContain("#general");
    });

    it("should not show author pill when authorId is set but authorName is missing", () => {
      renderFilterBar({ authorId: "u1" });

      const pills = container.querySelectorAll("span");
      expect(pills).toHaveLength(0);
    });

    it("should not show channel pill when channelId is set but channelName is missing", () => {
      renderFilterBar({ channelId: "ch-1" });

      const pills = container.querySelectorAll("span");
      expect(pills).toHaveLength(0);
    });
  });

  describe("interactions", () => {
    it("should call onRemoveFilter with 'authorId' when author pill remove is clicked", () => {
      const onRemoveFilter = vi.fn();
      renderFilterBar({ authorId: "u1", authorName: "Alice" }, onRemoveFilter);

      const removeButton = container.querySelector("button");
      expect(removeButton).not.toBeNull();

      act(() => {
        removeButton!.click();
      });

      expect(onRemoveFilter).toHaveBeenCalledWith("authorId");
      expect(onRemoveFilter).toHaveBeenCalledTimes(1);
    });

    it("should call onRemoveFilter with 'channelId' when channel pill remove is clicked", () => {
      const onRemoveFilter = vi.fn();
      renderFilterBar(
        { channelId: "ch-1", channelName: "general" },
        onRemoveFilter,
      );

      const removeButton = container.querySelector("button");
      expect(removeButton).not.toBeNull();

      act(() => {
        removeButton!.click();
      });

      expect(onRemoveFilter).toHaveBeenCalledWith("channelId");
      expect(onRemoveFilter).toHaveBeenCalledTimes(1);
    });

    it("should call correct handler when both pills are present", () => {
      const onRemoveFilter = vi.fn();
      renderFilterBar(
        {
          authorId: "u1",
          authorName: "Alice",
          channelId: "ch-1",
          channelName: "general",
        },
        onRemoveFilter,
      );

      const removeButtons = container.querySelectorAll("button");
      expect(removeButtons).toHaveLength(2);

      // Click channel remove (second button)
      act(() => {
        removeButtons[1]!.click();
      });

      expect(onRemoveFilter).toHaveBeenCalledWith("channelId");
    });
  });

  describe("accessibility", () => {
    it("should have aria-label on remove buttons", () => {
      renderFilterBar({
        authorId: "u1",
        authorName: "Alice",
        channelId: "ch-1",
        channelName: "general",
      });

      const buttons = container.querySelectorAll("button");
      expect(buttons[0]!.getAttribute("aria-label")).toBe(
        "Remove author filter for Alice",
      );
      expect(buttons[1]!.getAttribute("aria-label")).toBe(
        "Remove channel filter for general",
      );
    });

    it("should use button type='button' to prevent form submission", () => {
      renderFilterBar({ authorId: "u1", authorName: "Alice" });

      const button = container.querySelector("button");
      expect(button!.getAttribute("type")).toBe("button");
    });
  });
});
