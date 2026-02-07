// Close unclosed markdown constructs for partial streaming content
// Prevents rendering glitches when markdown is truncated mid-syntax

export function sanitizePartialMarkdown(content: string): string {
  let result = content;

  // Count unclosed code fences (```)
  const fenceMatches = result.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 !== 0) {
    result += "\n```";
  }

  // Count unclosed inline code (`)
  const inlineCodeMatches = result.match(/(?<!`)`(?!`)/g);
  if (inlineCodeMatches && inlineCodeMatches.length % 2 !== 0) {
    result += "`";
  }

  // Count unclosed bold (**)
  const boldMatches = result.match(/\*\*/g);
  if (boldMatches && boldMatches.length % 2 !== 0) {
    result += "**";
  }

  // Count unclosed italic (single * not part of **)
  const italicMatches = result.match(/(?<!\*)\*(?!\*)/g);
  if (italicMatches && italicMatches.length % 2 !== 0) {
    result += "*";
  }

  // Count unclosed strikethrough (~~)
  const strikeMatches = result.match(/~~/g);
  if (strikeMatches && strikeMatches.length % 2 !== 0) {
    result += "~~";
  }

  return result;
}
