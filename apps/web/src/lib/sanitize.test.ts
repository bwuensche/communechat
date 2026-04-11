import { describe, it, expect } from "vitest";
import { sanitizeCSSValue, sanitizeHTML, sanitizeSVG } from "./sanitize";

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

describe("sanitizeCSSValue — escape sequence bypasses (F8)", () => {
  it("should block hex escape for 'a': j\\61vascript:", () => {
    // \61 = 'a', so j\61vascript: decodes to javascript:
    expect(sanitizeCSSValue("background: url(j\\61vascript:alert(1))")).toBe(
      "",
    );
  });

  it("should block hex escape for 'j': \\6a avascript:", () => {
    // \6a = 'j', so \6a avascript: decodes to javascript:
    expect(sanitizeCSSValue("background: url(\\6a avascript:alert(1))")).toBe(
      "",
    );
  });

  it("should block comment-split expression: exp/**/ression()", () => {
    expect(sanitizeCSSValue("width: exp/**/ression(alert(1))")).toBe("");
  });

  it("should block multi-hex escaped expression: \\65\\78\\70ression()", () => {
    // \65='e', \78='x', \70='p' → expression(
    expect(sanitizeCSSValue("background: \\65\\78\\70ression(alert(1))")).toBe(
      "",
    );
  });

  it("should block fully hex-escaped JAVASCRIPT: scheme", () => {
    // \4a=J, \41=A, \56=V, \41=A, \53=S, \43=C, \52=R, \49=I, \50=P, \54=T
    expect(
      sanitizeCSSValue(
        "background: url(\\4a\\41\\56\\41\\53\\43\\52\\49\\50\\54:alert(1))",
      ),
    ).toBe("");
  });

  it("should block null-byte bypass: java\\0script:", () => {
    // Null byte injected between 'java' and 'script'
    expect(sanitizeCSSValue("java\x00script:alert(1)")).toBe("");
  });

  // Ensure normalization does not corrupt safe values
  it("should pass safe CSS unchanged: color: red", () => {
    expect(sanitizeCSSValue("color: red")).toBe("color: red");
  });

  it("should pass safe background url unchanged", () => {
    expect(
      sanitizeCSSValue("background: url(https://example.com/bg.png)"),
    ).toBe("background: url(https://example.com/bg.png)");
  });

  it("should pass safe display: flex; gap: 4px unchanged", () => {
    expect(sanitizeCSSValue("display: flex; gap: 4px")).toBe(
      "display: flex; gap: 4px",
    );
  });

  it("should pass safe border unchanged", () => {
    expect(sanitizeCSSValue("border: 1px solid #333")).toBe(
      "border: 1px solid #333",
    );
  });

  it("should pass safe font-size unchanged", () => {
    expect(sanitizeCSSValue("font-size: 14px")).toBe("font-size: 14px");
  });
});

describe("sanitizeSVG", () => {
  it("should preserve valid SVG with shapes and text", () => {
    const svg =
      '<svg viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" fill="#f00"/><text x="50" y="50" text-anchor="middle">Hello</text></svg>';
    const result = sanitizeSVG(svg);
    expect(result).toContain("<rect");
    expect(result).toContain("<text");
    expect(result).toContain("Hello");
    expect(result).toContain('viewBox="0 0 100 100"');
  });

  it("should preserve gradients", () => {
    const svg =
      '<svg><defs><linearGradient id="g1"><stop offset="0%" stop-color="#f00"/><stop offset="100%" stop-color="#00f"/></linearGradient></defs><rect fill="url(#g1)" width="100" height="100"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).toContain("linearGradient");
    expect(result).toContain("stop-color");
  });

  it("should preserve CSS @keyframes animations inside <style>", () => {
    const svg =
      '<svg><style>@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } .rotating { animation: spin 2s linear infinite; }</style><circle class="rotating" cx="50" cy="50" r="10"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).toContain("@keyframes");
    expect(result).toContain("<style>");
    expect(result).toContain("<circle");
  });

  it("should preserve SMIL <animate> elements", () => {
    const svg =
      '<svg><circle cx="50" cy="50" r="10"><animate attributeName="r" from="10" to="30" dur="1s" repeatCount="indefinite"/></circle></svg>';
    const result = sanitizeSVG(svg);
    expect(result).toContain("<animate");
    expect(result).toContain('attributeName="r"');
    expect(result).toContain('repeatCount="indefinite"');
  });

  it("should preserve <animateTransform> and <animateMotion>", () => {
    const svg =
      '<svg><rect width="10" height="10"><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="2s"/><animateMotion dur="3s" rotate="auto"/></rect></svg>';
    const result = sanitizeSVG(svg);
    expect(result).toContain("<animateTransform");
    expect(result).toContain("<animateMotion");
  });

  it("should strip <script> tags", () => {
    const svg =
      '<svg><script>alert("xss")</script><circle cx="50" cy="50" r="10"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("<script");
    expect(result).not.toContain("alert");
    expect(result).toContain("<circle");
  });

  it("should strip on* event handlers", () => {
    const svg =
      '<svg onload="alert(1)"><circle cx="50" cy="50" r="10" onclick="alert(2)" onmouseover="alert(3)"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("onload");
    expect(result).not.toContain("onclick");
    expect(result).not.toContain("onmouseover");
    expect(result).not.toContain("alert");
  });

  it("should strip <foreignObject> elements", () => {
    const svg =
      '<svg><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><div>XSS</div></body></foreignObject></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("foreignObject");
  });

  it("should strip <image> elements", () => {
    const svg =
      '<svg><image href="https://evil.com/tracking.png" width="100" height="100"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("<image");
    expect(result).not.toContain("evil.com");
  });

  it("should strip javascript: URIs in href", () => {
    const svg =
      '<svg><a href="javascript:alert(1)"><text>Click me</text></a></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("javascript:");
  });

  it("should strip external URL references in href", () => {
    const svg = '<svg><use href="https://evil.com/sprite.svg#icon"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("evil.com");
  });

  it("should keep internal #fragment references", () => {
    const svg =
      '<svg><defs><circle id="c1" cx="10" cy="10" r="5"/></defs><use href="#c1"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).toContain('href="#c1"');
  });

  it("should handle empty/falsy input gracefully", () => {
    expect(sanitizeSVG("")).toBe("");
    expect(sanitizeSVG(null as any)).toBe("");
    expect(sanitizeSVG(undefined as any)).toBe("");
  });

  it("should handle malformed SVG", () => {
    const result = sanitizeSVG("<svg><rect><</svg>");
    // Should not throw, returns whatever DOMPurify can salvage
    expect(typeof result).toBe("string");
  });

  it("should strip @import inside SVG <style> but keep safe CSS", () => {
    const svg =
      '<svg><style>@import url("https://evil.com/steal.css"); .ok { fill: red; }</style><rect class="ok" width="100" height="100"/></svg>';
    const result = sanitizeSVG(svg);
    expect(result).not.toContain("@import");
    expect(result).toContain("<style>");
    expect(result).toContain(".ok { fill: red; }");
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
