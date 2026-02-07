// Simple markdown parser for chat messages (F004c)
// Supports: **bold**, *italic*, `code`, ```code blocks```, [links](url), @mentions
// Uses placeholder-based extraction to protect code from inline processing

import { highlightCode } from "./syntax-highlight";

/**
 * Escape HTML special characters to prevent XSS
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Validate and sanitize URL to prevent XSS via javascript: and other dangerous protocols
 * Only allows http:, https:, and mailto: protocols
 */
function sanitizeUrl(url: string): string {
  // Decode URL to catch encoded javascript: URLs
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    // Invalid URL encoding, keep original
  }

  // Check for dangerous protocols (case-insensitive, handles whitespace tricks)
  const normalized = decoded.toLowerCase().replace(/\s/g, "");
  const dangerousProtocols = ["javascript:", "data:", "vbscript:", "file:"];

  if (dangerousProtocols.some((proto) => normalized.startsWith(proto))) {
    return "#"; // Return safe fallback
  }

  // Only allow safe protocols
  const safeProtocols = ["http://", "https://", "mailto:"];
  if (!safeProtocols.some((proto) => normalized.startsWith(proto))) {
    // If no protocol, assume relative URL (safe in this context since HTML is escaped)
    if (!url.includes("://") && !url.startsWith("mailto:")) {
      return url; // Relative URLs are safe
    }
    return "#"; // Unknown protocol, return safe fallback
  }

  return url;
}

/**
 * Parse markdown text to HTML
 * Uses placeholder-based extraction to protect code blocks and inline code
 * from being processed by inline markdown rules.
 */
export function parseMarkdown(text: string): string {
  // Step 1: Extract code blocks and inline code from RAW text (before HTML escaping)
  // This ensures backticks aren't mangled by escaping
  const codeBlocks: string[] = [];
  const inlineCodes: string[] = [];

  // Extract fenced code blocks: ```lang\ncode\n``` (with optional language)
  let processed = text.replace(
    /```(\w*)\n?([\s\S]*?)```/g,
    (_match, lang: string, code: string) => {
      const index = codeBlocks.length;
      codeBlocks.push(renderCodeBlock(code, lang));
      return `\x00CODEBLOCK${index}\x00`;
    },
  );

  // Extract inline code: `code`
  processed = processed.replace(/`([^`]+)`/g, (_match, code: string) => {
    const index = inlineCodes.length;
    inlineCodes.push(`<code class="inline-code">${escapeHtml(code)}</code>`);
    return `\x00INLINE${index}\x00`;
  });

  // Step 2: HTML-escape the remaining text
  let html = escapeHtml(processed);

  // Step 3: Apply inline markdown (bold, italic, strikethrough, links, mentions)

  // Bold: **text** or __text__
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");

  // Italic: *text* or _text_ (but not inside words)
  html = html.replace(
    /(?<![a-zA-Z0-9])\*([^*]+)\*(?![a-zA-Z0-9])/g,
    "<em>$1</em>",
  );
  html = html.replace(
    /(?<![a-zA-Z0-9])_([^_]+)_(?![a-zA-Z0-9])/g,
    "<em>$1</em>",
  );

  // Strikethrough: ~~text~~
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");

  // Links: [text](url) - sanitize URL to prevent javascript: XSS
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, linkText, url) => {
    const safeUrl = sanitizeUrl(url);
    return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="message-link">${linkText}</a>`;
  });

  // Auto-link URLs
  html = html.replace(
    /(?<![">])(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer" class="message-link">$1</a>',
  );

  // @everyone mention (process BEFORE @username to prevent @username from matching first)
  const everyonePlaceholder = "\x00MENTION_EVERYONE\x00";
  html = html.replace(/@everyone\b/g, everyonePlaceholder);

  // Mentions: @username (word characters only)
  html = html.replace(/@([a-zA-Z0-9_]+)/g, '<span class="mention">@$1</span>');

  // Restore @everyone placeholder
  while (html.includes(everyonePlaceholder)) {
    html = html.replace(
      everyonePlaceholder,
      '<span class="mention mention-everyone">@everyone</span>',
    );
  }

  // Line breaks
  html = html.replace(/\n/g, "<br>");

  // Step 4: Restore inline code placeholders
  for (let i = 0; i < inlineCodes.length; i++) {
    html = html.replace(`\x00INLINE${i}\x00`, inlineCodes[i]!);
  }

  // Step 5: Restore code block placeholders
  for (let i = 0; i < codeBlocks.length; i++) {
    html = html.replace(`\x00CODEBLOCK${i}\x00`, codeBlocks[i]!);
  }

  return html;
}

/**
 * Render a code block with optional syntax highlighting
 */
function renderCodeBlock(code: string, language: string): string {
  // Trim trailing newline from code content
  const trimmedCode = code.replace(/\n$/, "");
  const lang = language.trim().toLowerCase();

  let codeHtml: string;
  if (lang) {
    const highlighted = highlightCode(trimmedCode, lang);
    // highlightCode returns pre-escaped HTML from hljs, or null if language unknown
    codeHtml = highlighted ?? escapeHtml(trimmedCode);
  } else {
    codeHtml = escapeHtml(trimmedCode);
  }

  if (lang) {
    return `<div class="code-block-wrapper"><span class="code-block-lang">${escapeHtml(lang)}</span><pre class="code-block">${codeHtml}</pre></div>`;
  }
  return `<pre class="code-block">${codeHtml}</pre>`;
}

/**
 * Strip markdown formatting from text (for previews, etc.)
 */
export function stripMarkdown(text: string): string {
  return (
    text
      // Remove code blocks
      .replace(/```[\s\S]*?```/g, "")
      // Remove inline code
      .replace(/`[^`]+`/g, "")
      // Remove bold
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      // Remove italic
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/_([^_]+)_/g, "$1")
      // Remove strikethrough
      .replace(/~~([^~]+)~~/g, "$1")
      // Remove links, keep text
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      // Collapse whitespace
      .replace(/\s+/g, " ")
      .trim()
  );
}

/**
 * Check if text contains any mentions
 */
export function hasMentions(text: string): boolean {
  return /@[a-zA-Z0-9_]+/.test(text);
}

/**
 * Check if text mentions @everyone
 */
export function mentionsEveryone(text: string): boolean {
  return /@everyone/.test(text);
}

/**
 * Extract all usernames mentioned in text
 */
export function extractMentions(text: string): string[] {
  const matches = text.match(/@([a-zA-Z0-9_]+)/g);
  if (!matches) return [];

  return matches
    .map((m) => m.substring(1)) // Remove @ prefix
    .filter((m) => m !== "everyone"); // Exclude @everyone
}
