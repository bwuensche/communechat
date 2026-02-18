/**
 * NavigatorResultItem Tests (F046: Message Navigator)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { NavigatorResult } from "@commune/types";
import { NavigatorResultItem } from "./NavigatorResultItem";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2025-06-15T12:00:00Z"));
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

function makeResult(overrides: Partial<NavigatorResult> = {}): NavigatorResult {
  return {
    message: {
      id: "m1",
      channelId: "ch-1",
      content: "Hello world, this is a test message",
      createdAt: "2025-06-15T11:30:00Z",
      editedAt: null,
    },
    author: {
      id: "u1",
      username: "alice",
      displayName: "Alice Johnson",
      avatarUrl: null,
    },
    ...overrides,
  };
}

function renderItem(
  props: Partial<{
    result: NavigatorResult;
    isSelected: boolean;
    showAvatar: boolean;
    showChannelBadge: boolean;
    onClick: () => void;
    onMouseEnter: () => void;
  }> = {},
) {
  const result = props.result ?? makeResult();
  const onClick = props.onClick ?? vi.fn();
  const onMouseEnter = props.onMouseEnter ?? vi.fn();

  act(() => {
    root.render(
      <NavigatorResultItem
        result={result}
        isSelected={props.isSelected ?? false}
        showAvatar={props.showAvatar ?? true}
        showChannelBadge={props.showChannelBadge ?? false}
        onClick={onClick}
        onMouseEnter={onMouseEnter}
      />,
    );
  });

  return { onClick, onMouseEnter };
}

describe("NavigatorResultItem", () => {
  describe("rendering", () => {
    it("should render author display name", () => {
      renderItem();

      const authorEl = container.querySelector("[class*='resultAuthor']");
      expect(authorEl).not.toBeNull();
      expect(authorEl!.textContent).toBe("Alice Johnson");
    });

    it("should render message content", () => {
      renderItem();

      const snippetEl = container.querySelector("[class*='resultSnippet']");
      expect(snippetEl).not.toBeNull();
      expect(snippetEl!.textContent).toContain("Hello world");
    });

    it("should render relative time", () => {
      renderItem();

      const timeEl = container.querySelector("[class*='resultTime']");
      expect(timeEl).not.toBeNull();
      expect(timeEl!.textContent).toBe("30m ago");
    });

    it("should show 'just now' for very recent messages", () => {
      renderItem({
        result: makeResult({
          message: {
            id: "m1",
            channelId: "ch-1",
            content: "test",
            createdAt: "2025-06-15T11:59:30Z",
            editedAt: null,
          },
        }),
      });

      const timeEl = container.querySelector("[class*='resultTime']");
      expect(timeEl!.textContent).toBe("just now");
    });

    it("should show hours for messages hours ago", () => {
      renderItem({
        result: makeResult({
          message: {
            id: "m1",
            channelId: "ch-1",
            content: "test",
            createdAt: "2025-06-15T09:00:00Z",
            editedAt: null,
          },
        }),
      });

      const timeEl = container.querySelector("[class*='resultTime']");
      expect(timeEl!.textContent).toBe("3h ago");
    });

    it("should show 'yesterday' for messages from yesterday", () => {
      renderItem({
        result: makeResult({
          message: {
            id: "m1",
            channelId: "ch-1",
            content: "test",
            createdAt: "2025-06-14T10:00:00Z",
            editedAt: null,
          },
        }),
      });

      const timeEl = container.querySelector("[class*='resultTime']");
      expect(timeEl!.textContent).toBe("yesterday");
    });

    it("should truncate content to 200 chars when no highlights", () => {
      const longContent = "x".repeat(300);
      renderItem({
        result: makeResult({
          message: {
            id: "m1",
            channelId: "ch-1",
            content: longContent,
            createdAt: "2025-06-15T11:30:00Z",
            editedAt: null,
          },
        }),
      });

      const snippetEl = container.querySelector("[class*='resultSnippet']");
      expect(snippetEl!.textContent!.length).toBe(200);
    });
  });

  describe("avatar", () => {
    it("should show avatar placeholder when showAvatar is true and no avatarUrl", () => {
      renderItem({ showAvatar: true });

      const placeholder = container.querySelector(
        "[class*='avatarPlaceholder']",
      );
      expect(placeholder).not.toBeNull();
      expect(placeholder!.textContent).toBe("A");
    });

    it("should show avatar image when avatarUrl is provided", () => {
      renderItem({
        showAvatar: true,
        result: makeResult({
          author: {
            id: "u1",
            username: "alice",
            displayName: "Alice",
            avatarUrl: "/avatars/alice.jpg",
          },
        }),
      });

      const img = container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("/avatars/alice.jpg");
      expect(img!.getAttribute("alt")).toBe("Alice");
    });

    it("should hide avatar when showAvatar is false", () => {
      renderItem({ showAvatar: false });

      const avatar = container.querySelector("[class*='avatar']");
      expect(avatar).toBeNull();
    });
  });

  describe("channel badge", () => {
    it("should show channel badge when showChannelBadge is true and channelName exists", () => {
      renderItem({
        showChannelBadge: true,
        result: makeResult({ channelName: "general" }),
      });

      const badge = container.querySelector("[class*='channelBadge']");
      expect(badge).not.toBeNull();
      expect(badge!.textContent).toBe("#general");
    });

    it("should not show channel badge when showChannelBadge is false", () => {
      renderItem({
        showChannelBadge: false,
        result: makeResult({ channelName: "general" }),
      });

      const badge = container.querySelector("[class*='channelBadge']");
      expect(badge).toBeNull();
    });

    it("should not show channel badge when channelName is undefined", () => {
      renderItem({ showChannelBadge: true });

      const badge = container.querySelector("[class*='channelBadge']");
      expect(badge).toBeNull();
    });
  });

  describe("selection state", () => {
    it("should have aria-selected=true when isSelected", () => {
      renderItem({ isSelected: true });

      const item = container.querySelector("[role='option']");
      expect(item!.getAttribute("aria-selected")).toBe("true");
    });

    it("should have aria-selected=false when not selected", () => {
      renderItem({ isSelected: false });

      const item = container.querySelector("[role='option']");
      expect(item!.getAttribute("aria-selected")).toBe("false");
    });

    it("should apply selected CSS class when isSelected", () => {
      renderItem({ isSelected: true });

      const item = container.querySelector("[role='option']");
      expect(item!.className).toContain("resultItemSelected");
    });

    it("should not apply selected CSS class when not selected", () => {
      renderItem({ isSelected: false });

      const item = container.querySelector("[role='option']");
      expect(item!.className).not.toContain("resultItemSelected");
    });
  });

  describe("highlights", () => {
    it("should render highlighted content via dangerouslySetInnerHTML", () => {
      renderItem({
        result: makeResult({
          highlights: ["Hello <mark>world</mark>, this is a test"],
        }),
      });

      const snippetEl = container.querySelector("[class*='resultSnippet']");
      const mark = snippetEl!.querySelector("mark");
      expect(mark).not.toBeNull();
      expect(mark!.textContent).toBe("world");
    });

    it("should render plain text when no highlights", () => {
      renderItem({
        result: makeResult({ highlights: undefined }),
      });

      const snippetEl = container.querySelector("[class*='resultSnippet']");
      expect(snippetEl!.innerHTML).not.toContain("<mark>");
      expect(snippetEl!.textContent).toContain("Hello world");
    });

    it("should use first highlight when multiple are provided", () => {
      renderItem({
        result: makeResult({
          highlights: [
            "<mark>first</mark> highlight",
            "<mark>second</mark> highlight",
          ],
        }),
      });

      const snippetEl = container.querySelector("[class*='resultSnippet']");
      expect(snippetEl!.textContent).toContain("first");
      expect(snippetEl!.textContent).not.toContain("second");
    });
  });

  describe("interactions", () => {
    it("should call onClick when clicked", () => {
      const onClick = vi.fn();
      renderItem({ onClick });

      const item = container.querySelector("[role='option']");
      act(() => {
        item!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("should call onMouseEnter on hover", () => {
      const onMouseEnter = vi.fn();
      renderItem({ onMouseEnter });

      const item = container.querySelector("[role='option']");
      // React delegates mouseenter via mouseover for event delegation
      act(() => {
        item!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      });

      expect(onMouseEnter).toHaveBeenCalledTimes(1);
    });
  });

  describe("accessibility", () => {
    it("should have role=option", () => {
      renderItem();

      const item = container.querySelector("[role='option']");
      expect(item).not.toBeNull();
    });

    it("should have tabIndex=-1", () => {
      renderItem();

      const item = container.querySelector("[role='option']");
      expect(item!.getAttribute("tabindex")).toBe("-1");
    });
  });
});
