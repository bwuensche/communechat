// Markdown utility functions for chat messages (F004c)
// Rendering is handled by ChatMarkdown component (markdown-to-jsx)
// This file provides text-processing utilities used by stores and services

/**
 * Strip markdown formatting from text (for previews, notifications, etc.)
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
      // Remove images, keep alt text (before links since ![]() contains []())
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      // Remove links, keep text
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      // Remove headings markers
      .replace(/^#{1,6}\s+/gm, "")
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
 * Check if text mentions @everyone (or the @all alias). Case-insensitive,
 * bounded to a word so @allen / @everyoneelse don't trigger.
 */
export function mentionsEveryone(text: string): boolean {
  return /@(?:everyone|all)\b/i.test(text);
}

/**
 * Extract all usernames mentioned in text. Excludes the @everyone / @all
 * mass-mention keywords.
 */
export function extractMentions(text: string): string[] {
  const matches = text.match(/@([a-zA-Z0-9_]+)/g);
  if (!matches) return [];

  return matches
    .map((m) => m.substring(1)) // Remove @ prefix
    .filter((m) => {
      const lower = m.toLowerCase();
      return lower !== "everyone" && lower !== "all";
    });
}
