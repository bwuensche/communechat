/**
 * Tests for ChatMarkdown — F9 javascript: URL blocking
 *
 * Uses ReactDOM + jsdom directly (no @testing-library/react dependency).
 * The CSS module is a no-op object in the jsdom test environment because
 * Vite does not process CSS in vitest by default, so style.blockedLink is
 * just an undefined key — we test DOM structure, not class names.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { ChatMarkdown } from "./ChatMarkdown";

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

function render(content: string) {
  act(() => {
    root.render(createElement(ChatMarkdown, { content }));
  });
}

// ---------------------------------------------------------------------------
// Dangerous links — must NOT produce a live <a> element
// ---------------------------------------------------------------------------

describe("ChatMarkdown — dangerous link schemes are blocked (F9)", () => {
  it("blocks javascript: scheme", () => {
    render("[click](javascript:alert(1))");
    const anchors = container.querySelectorAll("a");
    const dangerous = Array.from(anchors).filter((a) =>
      a.href.startsWith("javascript:"),
    );
    expect(dangerous).toHaveLength(0);
    // Text content is still visible
    expect(container.textContent).toContain("click");
  });

  it("blocks data: scheme", () => {
    render("[click](data:text/html,<script>alert(1)</script>)");
    const anchors = container.querySelectorAll("a");
    const dangerous = Array.from(anchors).filter((a) =>
      a.getAttribute("href")?.startsWith("data:"),
    );
    expect(dangerous).toHaveLength(0);
    expect(container.textContent).toContain("click");
  });

  it("blocks vbscript: scheme", () => {
    render("[click](vbscript:MsgBox)");
    const anchors = container.querySelectorAll("a");
    const dangerous = Array.from(anchors).filter((a) =>
      a.getAttribute("href")?.startsWith("vbscript:"),
    );
    expect(dangerous).toHaveLength(0);
    expect(container.textContent).toContain("click");
  });

  it("blocks JAVASCRIPT: uppercase (case-insensitive)", () => {
    render("[click](JAVASCRIPT:alert(1))");
    const anchors = container.querySelectorAll("a");
    const dangerous = Array.from(anchors).filter((a) => {
      const href = a.getAttribute("href") ?? "";
      return /^javascript:/i.test(href);
    });
    expect(dangerous).toHaveLength(0);
    expect(container.textContent).toContain("click");
  });
});

// ---------------------------------------------------------------------------
// Safe links — must produce a properly-attributed <a> element
// ---------------------------------------------------------------------------

describe("ChatMarkdown — safe links render correctly", () => {
  it("renders https:// links with target=_blank and rel=noopener noreferrer", () => {
    render("[click](https://example.com)");
    const a = container.querySelector("a");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("https://example.com");
    expect(a?.getAttribute("target")).toBe("_blank");
    expect(a?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a?.textContent).toBe("click");
  });

  it("renders http:// links", () => {
    render("[click](http://example.com)");
    const a = container.querySelector("a");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("http://example.com");
    expect(a?.getAttribute("target")).toBe("_blank");
  });

  it("renders mailto: links", () => {
    // Note: preprocessContent converts @foo patterns to mention spans, so we
    // use a mailto address without a bare @domain segment to avoid mangling.
    render("[email](mailto:contact)");
    const a = container.querySelector("a");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("mailto:contact");
    expect(a?.textContent).toBe("email");
  });

  it("renders tel: links", () => {
    render("[call](tel:+1234567890)");
    const a = container.querySelector("a");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("tel:+1234567890");
    expect(a?.textContent).toBe("call");
  });

  it("renders inline images", () => {
    render("![img](https://example.com/img.png)");
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://example.com/img.png");
    expect(img?.getAttribute("alt")).toBe("img");
  });

  it("renders bold and links together without interference", () => {
    render("**bold** and [link](https://x.com)");
    const strong =
      container.querySelector("strong") ?? container.querySelector("b");
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toBe("bold");
    const a = container.querySelector("a");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("https://x.com");
    expect(a?.textContent).toBe("link");
  });
});

// ---------------------------------------------------------------------------
// @everyone / @all mass mentions — render with mention-everyone highlight
// ---------------------------------------------------------------------------

describe("ChatMarkdown — @everyone / @all highlight", () => {
  it("renders @everyone with mention-everyone class", () => {
    render("hey @everyone");
    const span = container.querySelector("span.mention-everyone");
    expect(span).not.toBeNull();
    expect(span?.textContent).toBe("@everyone");
  });

  it("renders @all with mention-everyone class", () => {
    render("hey @all");
    const span = container.querySelector("span.mention-everyone");
    expect(span).not.toBeNull();
    expect(span?.textContent).toBe("@all");
  });

  it("does not highlight @allen as mass mention (word boundary)", () => {
    render("hey @allen");
    const massSpan = container.querySelector("span.mention-everyone");
    expect(massSpan).toBeNull();
    // Still renders as a regular @mention span
    const mention = container.querySelector("span.mention");
    expect(mention?.textContent).toBe("@allen");
  });
});
