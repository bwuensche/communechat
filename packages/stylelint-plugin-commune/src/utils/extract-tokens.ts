/**
 * Extract valid CSS custom properties from Design System tokens.css
 *
 * This module parses the Design System's tokens.css file to build a set
 * of all valid CSS custom properties that can be used in the application.
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Extract all CSS custom property names from a CSS file.
 *
 * @param cssContent - The CSS file content to parse
 * @returns Set of valid token names (e.g., '--color-primary-500')
 */
export function extractTokensFromCSS(cssContent: string): Set<string> {
  const tokens = new Set<string>();

  // Match CSS custom properties: --token-name: value;
  // This regex captures custom properties defined in :root or other selectors
  const tokenRegex = /--([\w-]+)\s*:/g;

  let match;
  while ((match = tokenRegex.exec(cssContent)) !== null) {
    // Add the full token name including the -- prefix
    tokens.add(`--${match[1]}`);
  }

  return tokens;
}

/**
 * Load valid tokens from the Commune Design System.
 *
 * This function reads the tokens.css file from the design-system package
 * and extracts all valid CSS custom properties.
 *
 * @returns Set of valid Design System token names
 * @throws Error if tokens.css cannot be found or read
 */
export function loadValidTokens(): Set<string> {
  // Path to Design System tokens.css relative to this plugin
  const tokensPath = path.join(
    __dirname,
    "../../../design-system/src/css/tokens.css",
  );

  try {
    const cssContent = fs.readFileSync(tokensPath, "utf-8");
    return extractTokensFromCSS(cssContent);
  } catch (error) {
    throw new Error(
      `Failed to load Design System tokens from ${tokensPath}: ${error}`,
      { cause: error },
    );
  }
}

/**
 * Find similar token names for suggestions.
 *
 * Uses Levenshtein distance to find tokens similar to the undefined token.
 *
 * @param invalidToken - The invalid token name
 * @param validTokens - Set of all valid tokens
 * @param maxSuggestions - Maximum number of suggestions to return
 * @returns Array of suggested token names
 */
export function findSimilarTokens(
  invalidToken: string,
  validTokens: Set<string>,
  maxSuggestions = 3,
): string[] {
  // Simple pattern matching for now - can be enhanced with Levenshtein distance
  const suggestions: string[] = [];

  // Extract the base pattern (e.g., "danger" from "--color-danger-400")
  const parts = invalidToken.split("-");

  for (const validToken of validTokens) {
    // Check if tokens share common parts
    const validParts = validToken.split("-");

    // If they share the same prefix and suffix, suggest it
    // E.g., --color-danger-400 -> --color-error-400
    if (
      parts.length === validParts.length &&
      parts[0] === validParts[0] && // Same prefix (e.g., --)
      parts[1] === validParts[1] && // Same category (e.g., color)
      parts[parts.length - 1] === validParts[validParts.length - 1] // Same scale (e.g., 400)
    ) {
      suggestions.push(validToken);
    }

    if (suggestions.length >= maxSuggestions) {
      break;
    }
  }

  return suggestions;
}
