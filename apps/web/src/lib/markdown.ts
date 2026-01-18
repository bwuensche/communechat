// Simple markdown parser for chat messages (F004c)
// Supports: **bold**, *italic*, `code`, [links](url), @mentions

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
 * Note: This is a simple parser for chat messages, not a full markdown implementation
 */
export function parseMarkdown(text: string): string {
  // First escape HTML
  let html = escapeHtml(text);

  // Code blocks: ```code``` (multi-line)
  html = html.replace(/```([\s\S]*?)```/g, '<pre class="code-block">$1</pre>');

  // Inline code: `code`
  html = html.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');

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
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, text, url) => {
    const safeUrl = sanitizeUrl(url);
    return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="message-link">${text}</a>`;
  });

  // Auto-link URLs
  html = html.replace(
    /(?<![">])(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer" class="message-link">$1</a>',
  );

  // Mentions: @username (word characters only)
  html = html.replace(/@([a-zA-Z0-9_]+)/g, '<span class="mention">@$1</span>');

  // @everyone mention
  html = html.replace(
    /@everyone/g,
    '<span class="mention mention-everyone">@everyone</span>',
  );

  // Line breaks
  html = html.replace(/\n/g, "<br>");

  return html;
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
