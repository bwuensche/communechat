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
 * Sanitize a CSS value by checking for dangerous patterns
 * Returns empty string if any dangerous pattern is detected
 */
export function sanitizeCSSValue(css: string): string {
  if (!css) return "";
  for (const pattern of DANGEROUS_CSS_PATTERNS) {
    if (pattern.test(css)) return "";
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
