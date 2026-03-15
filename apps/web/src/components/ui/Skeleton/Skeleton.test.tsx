/**
 * Skeleton Component Tests
 * Verifies rendering, variants, ref forwarding, and compound components
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  Skeleton,
  SkeletonUserRow,
  SkeletonStatCard,
  SkeletonTableRows,
} from "./Skeleton";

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

describe("Skeleton", () => {
  it("renders with default props", () => {
    act(() => {
      root.render(<Skeleton />);
    });
    const el = container.querySelector("[role='status']");
    expect(el).not.toBeNull();
    expect(el?.getAttribute("aria-busy")).toBe("true");
    expect(el?.getAttribute("aria-label")).toBe("Loading text");
  });

  it("renders each variant", () => {
    const variants = [
      "text",
      "avatar",
      "card",
      "tableRow",
      "button",
      "badge",
    ] as const;
    for (const variant of variants) {
      act(() => {
        root.render(<Skeleton variant={variant} />);
      });
      const el = container.querySelector("[role='status']");
      expect(el?.getAttribute("aria-label")).toBe(`Loading ${variant}`);
    }
  });

  it("renders multiple elements when count > 1", () => {
    act(() => {
      root.render(<Skeleton count={3} />);
    });
    const elements = container.querySelectorAll("[role='status']");
    expect(elements.length).toBe(3);
  });

  it("forwards ref to the first DOM element", () => {
    const ref = createRef<HTMLDivElement>();
    act(() => {
      root.render(<Skeleton ref={ref} />);
    });
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(ref.current?.getAttribute("role")).toBe("status");
  });

  it("applies custom width and height", () => {
    act(() => {
      root.render(<Skeleton width="200px" height={50} />);
    });
    const el = container.querySelector("[role='status']") as HTMLElement;
    expect(el.style.width).toBe("200px");
    expect(el.style.height).toBe("50px");
  });

  it("applies custom aria-label", () => {
    act(() => {
      root.render(<Skeleton aria-label="Loading content" />);
    });
    const el = container.querySelector("[role='status']");
    expect(el?.getAttribute("aria-label")).toBe("Loading content");
  });
});

describe("Compound Components", () => {
  it("SkeletonUserRow renders", () => {
    act(() => {
      root.render(<SkeletonUserRow />);
    });
    const el = container.querySelector("[role='status']");
    expect(el).not.toBeNull();
    expect(el?.getAttribute("aria-label")).toBe("Loading user");
  });

  it("SkeletonStatCard renders", () => {
    act(() => {
      root.render(<SkeletonStatCard />);
    });
    const el = container.querySelector("[role='status']");
    expect(el).not.toBeNull();
    expect(el?.getAttribute("aria-label")).toBe("Loading stat card");
  });

  it("SkeletonTableRows renders with custom count and columns", () => {
    act(() => {
      root.render(<SkeletonTableRows count={3} columns={5} />);
    });
    const el = container.querySelector("[role='status']");
    expect(el).not.toBeNull();
    expect(el?.getAttribute("aria-label")).toBe("Loading table");
  });
});
