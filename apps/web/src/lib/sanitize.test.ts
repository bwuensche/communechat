import { describe, it, expect } from "vitest";
import { sanitizeCSSValue, sanitizeHTML } from "./sanitize";

describe("sanitizeCSSValue", () => {
  it("should allow safe CSS properties", () => {
    expect(sanitizeCSSValue("color: red")).toBe("color: red");
    expect(sanitizeCSSValue("font-size: 14px")).toBe("font-size: 14px");
    expect(sanitizeCSSValue("background-color: #f0f0f0; padding: 8px")).toBe(
      "background-color: #f0f0f0; padding: 8px",
    );
    expect(sanitizeCSSValue("display: flex; gap: 4px")).toBe(
      "display: flex; gap: 4px",
    );
    expect(sanitizeCSSValue("border: 1px solid #ccc")).toBe(
      "border: 1px solid #ccc",
    );
  });

  it("should return empty string for empty/falsy input", () => {
    expect(sanitizeCSSValue("")).toBe("");
  });

  it("should strip expression() (IE CSS expressions)", () => {
    expect(sanitizeCSSValue("width: expression(alert(1))")).toBe("");
    expect(
      sanitizeCSSValue("width: Expression( document.body.clientWidth )"),
    ).toBe("");
  });

  it("should strip -moz-binding", () => {
    expect(sanitizeCSSValue("-moz-binding: url(evil.xml#xss)")).toBe("");
  });

  it("should strip behavior (IE HTC)", () => {
    expect(sanitizeCSSValue("behavior: url(xss.htc)")).toBe("");
  });

  it("should strip javascript: in values", () => {
    expect(sanitizeCSSValue("background: url(javascript:alert(1))")).toBe("");
  });

  it("should strip vbscript: in values", () => {
    expect(sanitizeCSSValue("background: url(vbscript:msgbox)")).toBe("");
  });

  it("should strip @import", () => {
    expect(sanitizeCSSValue("@import url(evil.css)")).toBe("");
  });

  it("should strip data: URIs in url()", () => {
    expect(
      sanitizeCSSValue(
        "background: url(data:text/html,<script>alert(1)</script>)",
      ),
    ).toBe("");
    expect(
      sanitizeCSSValue("background: url( 'data:image/svg+xml,...' )"),
    ).toBe("");
  });

  it("should allow safe url() values (non-data)", () => {
    expect(
      sanitizeCSSValue("background: url(https://example.com/bg.png)"),
    ).toBe("background: url(https://example.com/bg.png)");
  });
});

describe("sanitizeHTML with inline styles", () => {
  it("should preserve safe inline styles", () => {
    const html = '<div style="color: red; font-size: 14px">Hello</div>';
    const result = sanitizeHTML(html);
    expect(result).toContain('style="color: red; font-size: 14px"');
    expect(result).toContain("Hello");
  });

  it("should strip dangerous CSS expressions from style attributes", () => {
    const html = '<div style="width: expression(alert(1))">XSS</div>';
    const result = sanitizeHTML(html);
    expect(result).not.toContain("expression");
    expect(result).not.toContain("style");
    expect(result).toContain("XSS");
  });

  it("should strip javascript: in style attribute", () => {
    const html = '<p style="background: url(javascript:alert(1))">Test</p>';
    const result = sanitizeHTML(html);
    expect(result).not.toContain("javascript");
    expect(result).not.toContain("style");
  });

  it("should still forbid <style> blocks", () => {
    const html = "<style>body { display: none; }</style><p>Hello</p>";
    const result = sanitizeHTML(html);
    expect(result).not.toContain("<style");
    expect(result).toContain("Hello");
  });
});
