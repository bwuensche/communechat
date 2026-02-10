/**
 * Detect whether plugin HTML content is a full document or a fragment.
 * Full documents are rendered in a sandboxed iframe; fragments go through DOMPurify.
 */
export function isFullHtmlDocument(html: string): boolean {
  const trimmed = html.trimStart().toLowerCase();
  return (
    trimmed.startsWith("<!doctype") ||
    trimmed.startsWith("<html>") ||
    trimmed.startsWith("<html ")
  );
}
