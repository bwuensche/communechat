// HTML Sanitization utility (F021f)
// Uses DOMPurify to sanitize HTML content from plugins

import DOMPurify from "dompurify";

// Configure DOMPurify with safe defaults for plugin content
// Whitelist only safe HTML tags and attributes
const ALLOWED_TAGS = [
  // Text formatting
  "p",
  "br",
  "span",
  "div",
  "b",
  "i",
  "u",
  "s",
  "strong",
  "em",
  "small",
  "mark",
  "del",
  "ins",
  // Headings
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  // Lists
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  // Tables
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  // Media
  "img",
  "figure",
  "figcaption",
  // Links
  "a",
  // Code
  "pre",
  "code",
  "kbd",
  "samp",
  "var",
  // Collapsible
  "details",
  "summary",
  // Other
  "blockquote",
  "hr",
  "abbr",
  "cite",
  "q",
  "sub",
  "sup",
  "time",
  // Forms (read-only display)
  "label",
  "input",
  "select",
  "option",
  "textarea",
  "button",
  "progress",
  "meter",
];

const ALLOWED_ATTR = [
  // Global attributes
  "class",
  "id",
  "title",
  "lang",
  "dir",
  "style",
  "data-*", // Allow data attributes for styling hooks
  // Links
  "href",
  "target",
  "rel",
  // Images
  "src",
  "alt",
  "width",
  "height",
  "loading",
  // Tables
  "colspan",
  "rowspan",
  "headers",
  "scope",
  // Forms (for display)
  "disabled",
  "readonly",
  "placeholder",
  "value",
  "type",
  "checked",
  "selected",
  "min",
  "max",
  "step",
  "pattern",
  "required",
  // ARIA accessibility
  "role",
  "aria-*",
  // Collapsible
  "open",
  // Time
  "datetime",
];

// Forbidden attributes that could lead to XSS
const FORBID_ATTR = [
  // Event handlers
  "onclick",
  "ondblclick",
  "onmousedown",
  "onmouseup",
  "onmouseover",
  "onmouseout",
  "onmousemove",
  "onmouseenter",
  "onmouseleave",
  "onkeydown",
  "onkeyup",
  "onkeypress",
  "onfocus",
  "onblur",
  "onchange",
  "oninput",
  "onsubmit",
  "onreset",
  "onload",
  "onerror",
  "onabort",
  "onscroll",
  "onresize",
  "ondrag",
  "ondragstart",
  "ondragend",
  "ondragover",
  "ondragenter",
  "ondragleave",
  "ondrop",
  "ontouchstart",
  "ontouchend",
  "ontouchmove",
  "ontouchcancel",
  "onanimationstart",
  "onanimationend",
  "onanimationiteration",
  "ontransitionend",
  // Dangerous attributes
  "formaction",
  "xlink:href",
  "action",
];

// Forbidden tags that could execute code
const FORBID_TAGS = [
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form", // Prevent form submissions
  "base",
  "link",
  "meta",
  "noscript",
  "template",
  "svg",
  "math", // SVG and MathML can contain scripts
];

// Dangerous CSS patterns that could lead to XSS
const DANGEROUS_CSS_PATTERNS = [
  /expression\s*\(/i, // IE CSS expression
  /-moz-binding\s*:/i, // Firefox XBL binding
  /behavior\s*:/i, // IE HTC behaviors
  /javascript\s*:/i, // javascript: in url()
  /vbscript\s*:/i, // vbscript: in url()
  /@import/i, // @import rules
  /url\s*\(\s*["']?\s*data\s*:/i, // data: URIs in url()
];

/**
 * Normalize CSS escape sequences so that bypass attempts are decoded before
 * pattern matching. Steps:
 *   1. Strip CSS block comments — prevents comment-split keyword bypass
 *   2. Decode CSS hex escapes (1–6 hex digits + optional whitespace)
 *   3. Decode CSS char escapes (backslash + literal char)
 *   4. Strip null bytes
 *
 * The normalized value is used ONLY for pattern matching; the original CSS
 * string is returned on pass so legitimate values are never mutated.
 */
function normalizeCSSEscapes(css: string): string {
  // Step 1: Strip block comments
  let result = css.replace(/\/\*[\s\S]*?\*\//g, "");

  // Step 2: Decode hex escapes — \XXXXXX (1–6 hex digits) + optional whitespace
  result = result.replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_match, hex: string) =>
    String.fromCodePoint(parseInt(hex, 16)),
  );

  // Step 3: Decode remaining char escapes — \c → c
  result = result.replace(/\\(.)/g, (_match, char: string) => char);

  // Step 4: Remove null bytes
  result = result.replace(/\0/g, "");

  return result;
}

/**
 * Sanitize a CSS value by checking for dangerous patterns.
 * Normalizes CSS escape sequences first to defeat bypass attempts.
 * Returns empty string if any dangerous pattern is detected,
 * otherwise returns the original (un-normalized) CSS string.
 */
export function sanitizeCSSValue(css: string): string {
  if (!css) return "";
  const normalized = normalizeCSSEscapes(css);
  for (const pattern of DANGEROUS_CSS_PATTERNS) {
    if (pattern.test(normalized)) return "";
  }
  return css;
}

// Register the CSS sanitization hook once at module scope to avoid race conditions
// (DOMPurify hooks are global — registering per-call can cause concurrent calls to skip sanitization)
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.hasAttribute("style")) {
    const sanitized = sanitizeCSSValue(node.getAttribute("style") || "");
    if (sanitized) {
      node.setAttribute("style", sanitized);
    } else {
      node.removeAttribute("style");
    }
  }
});

/**
 * Sanitize search/navigator highlight snippets.
 * Only allows <mark> tags (used for search term highlighting).
 */
export function sanitizeHighlight(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["mark"],
    ALLOWED_ATTR: [] as string[],
  });
}

/**
 * Sanitize HTML content from plugins
 * Removes dangerous elements and attributes to prevent XSS
 *
 * @param html - Raw HTML string from plugin
 * @returns Sanitized HTML safe for dangerouslySetInnerHTML
 */
export function sanitizeHTML(html: string): string {
  if (!html || typeof html !== "string") {
    return "";
  }

  // Configure DOMPurify for this sanitization
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    FORBID_TAGS,
    FORBID_ATTR,
    // Allow safe URI schemes only
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
    // Don't allow data: URIs (can contain scripts)
    ADD_ATTR: ["target"],
    // Force links to open in new tab with noopener
    FORCE_BODY: true,
    // Return string
    RETURN_DOM: false,
    RETURN_DOM_FRAGMENT: false,
    // Keep safe content even if sanitizer removes some things
    KEEP_CONTENT: true,
    // Don't allow CDATA sections
    ALLOW_DATA_ATTR: true,
    // Use the most restrictive mode
    USE_PROFILES: { html: true },
  });

  // Post-process: Force all links to have rel="noopener noreferrer" and target="_blank"
  // This is a safety measure for any links that slip through
  const div = document.createElement("div");
  div.innerHTML = clean;

  const links = div.querySelectorAll("a[href]");
  links.forEach((link) => {
    const href = link.getAttribute("href");
    // Only allow http(s), mailto, and tel links
    if (href && !href.match(/^(https?:|mailto:|tel:|#)/i)) {
      link.removeAttribute("href");
    } else {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
  });

  // Ensure all images have loading="lazy" for performance
  const images = div.querySelectorAll("img");
  images.forEach((img) => {
    img.setAttribute("loading", "lazy");
  });

  return div.innerHTML;
}

// SVG allowed tags — comprehensive list for diagrams, charts, and animations
const SVG_ALLOWED_TAGS = [
  // Structure
  "svg",
  "g",
  "defs",
  "symbol",
  "use",
  // Shapes
  "circle",
  "ellipse",
  "line",
  "path",
  "polygon",
  "polyline",
  "rect",
  // Text
  "text",
  "tspan",
  "textPath",
  // Gradients & patterns
  "linearGradient",
  "radialGradient",
  "stop",
  "pattern",
  // Clipping & masking
  "clipPath",
  "mask",
  // Markers
  "marker",
  // Filters
  "filter",
  "feBlend",
  "feColorMatrix",
  "feComponentTransfer",
  "feComposite",
  "feConvolveMatrix",
  "feDiffuseLighting",
  "feDisplacementMap",
  "feDropShadow",
  "feFlood",
  "feFuncA",
  "feFuncB",
  "feFuncG",
  "feFuncR",
  "feGaussianBlur",
  "feMerge",
  "feMergeNode",
  "feMorphology",
  "feOffset",
  "feSpecularLighting",
  "feTile",
  "feTurbulence",
  // Animation (SMIL)
  "animate",
  "animateTransform",
  "animateMotion",
  "set",
  // Descriptive
  "desc",
  "title",
  "metadata",
  // Style — allowed for trusted agent CSS animations/keyframes.
  // Content sanitized via post-processing to strip dangerous patterns.
  "style",
];

// SVG allowed attributes — geometry, presentation, animation
const SVG_ALLOWED_ATTR = [
  // Core
  "id",
  "class",
  "style",
  "viewBox",
  "preserveAspectRatio",
  "xmlns",
  "xmlns:xlink",
  "xml:space",
  // Geometry
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "width",
  "height",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "pathLength",
  // Presentation
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "transform",
  "transform-origin",
  "color",
  "display",
  "visibility",
  "overflow",
  // Text
  "text-anchor",
  "dominant-baseline",
  "alignment-baseline",
  "font-size",
  "font-weight",
  "font-family",
  "font-style",
  "letter-spacing",
  "text-decoration",
  "word-spacing",
  // References (URI validated separately)
  "href",
  "xlink:href",
  // Markers
  "marker-start",
  "marker-mid",
  "marker-end",
  "refX",
  "refY",
  "markerWidth",
  "markerHeight",
  "orient",
  "markerUnits",
  // Clipping/masking
  "clip-path",
  "mask",
  "clip-rule",
  "fill-rule",
  // Animation
  "attributeName",
  "type",
  "from",
  "to",
  "by",
  "values",
  "dur",
  "repeatCount",
  "repeatDur",
  "begin",
  "end",
  "min",
  "max",
  "restart",
  "keyTimes",
  "keySplines",
  "calcMode",
  "additive",
  "accumulate",
  "fill",
  "rotate",
  "path",
  // Gradient
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientTransform",
  "gradientUnits",
  "spreadMethod",
  // Filter
  "stdDeviation",
  "dx",
  "dy",
  "in",
  "in2",
  "result",
  "mode",
  "flood-color",
  "flood-opacity",
  "color-interpolation-filters",
  "filterUnits",
  "primitiveUnits",
  // Pattern
  "patternUnits",
  "patternContentUnits",
  "patternTransform",
  // Data attributes
  "data-*",
];

/**
 * Sanitize SVG content from agent-generated blocks.
 * Explicit tag/attribute whitelist with strict restrictions:
 * - No <script>, <foreignObject>, <image> (no code exec, no external loads)
 * - No on* event handlers
 * - Only #fragment URIs (blocks external resource loading)
 * - SMIL animation elements allowed
 * - <style> content sanitized for dangerous CSS patterns
 */
export function sanitizeSVG(svg: string): string {
  if (!svg || typeof svg !== "string") return "";

  const clean = DOMPurify.sanitize(svg, {
    ALLOWED_TAGS: SVG_ALLOWED_TAGS,
    ALLOWED_ATTR: SVG_ALLOWED_ATTR,
    FORBID_TAGS: [
      "script",
      "iframe",
      "embed",
      "object",
      "foreignObject",
      "image",
    ],
    FORBID_ATTR: [
      "onload",
      "onerror",
      "onclick",
      "onmouseover",
      "onmouseout",
      "onfocus",
      "onblur",
      "onanimationstart",
      "onanimationend",
    ],
    ALLOW_DATA_ATTR: true,
    RETURN_DOM: false,
    RETURN_DOM_FRAGMENT: false,
    KEEP_CONTENT: true,
  });

  // Post-process: sanitize <style> content and strip external URIs
  return sanitizeSVGPostProcess(clean);
}

/**
 * Post-process sanitized SVG:
 * 1. Strip dangerous CSS patterns from <style> element content (@import, expression(), etc.)
 * 2. Strip external URI references from href/xlink:href (only allow #fragment)
 */
function sanitizeSVGPostProcess(svgString: string): string {
  // Sanitize <style> element content — keep CSS animations but strip dangerous patterns
  let result = svgString.replace(
    /<style>([\s\S]*?)<\/style>/gi,
    (_match, cssContent: string) => {
      // Strip CSS comments first to prevent pattern bypass via comment injection
      // e.g. expressio/**/n(...) would evade the expression\s*( regex without this
      let sanitized = cssContent.replace(/\/\*[\s\S]*?\*\//g, "");
      for (const pattern of DANGEROUS_CSS_PATTERNS) {
        sanitized = sanitized.replace(pattern, "");
      }
      return `<style>${sanitized}</style>`;
    },
  );

  // Strip external URIs from href/xlink:href — only allow #fragment references
  result = result.replace(
    /((?:xlink:)?href)="([^"]*)"/gi,
    (_match, attr: string, value: string) => {
      if (value.startsWith("#")) return `${attr}="${value}"`;
      return "";
    },
  );

  return result;
}

/**
 * Strip all HTML tags and return plain text
 * Useful for previews or notifications
 *
 * @param html - Raw HTML string
 * @returns Plain text with tags removed
 */
export function stripHTML(html: string): string {
  if (!html || typeof html !== "string") {
    return "";
  }

  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [], // No tags allowed
    KEEP_CONTENT: true, // Keep the text content
  });

  return clean;
}

/**
 * Check if HTML content contains potentially dangerous elements
 * Returns true if the content appears safe, false if suspicious
 *
 * @param html - Raw HTML string to check
 * @returns true if content appears safe
 */
export function isHTMLSafe(html: string): boolean {
  if (!html || typeof html !== "string") {
    return true;
  }

  // Check for common XSS patterns
  const dangerousPatterns = [
    /<script/i,
    /javascript:/i,
    /vbscript:/i,
    /data:/i,
    /on\w+\s*=/i, // Event handlers
    /<iframe/i,
    /<embed/i,
    /<object/i,
    /<form/i,
    /<base/i,
    /<link/i,
    /<meta/i,
  ];

  return !dangerousPatterns.some((pattern) => pattern.test(html));
}
