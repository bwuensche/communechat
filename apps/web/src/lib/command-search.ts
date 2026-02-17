// Command search utilities (F030)
// Fuzzy search for slash command autocomplete

import type { SlashCommand as PluginCommand } from "./command-types";

export interface FuzzyMatch {
  command: PluginCommand;
  score: number; // 0-1, higher is better
  matchedChars: number[]; // Indices of matched characters for highlighting
}

export interface SearchOptions {
  threshold?: number; // Minimum score to include (default: 0.1)
  limit?: number; // Max results (default: 8)
}

interface ScoreResult {
  score: number;
  matchedChars: number[];
}

/**
 * Calculate similarity score between query and target string.
 * Uses a multi-tier matching approach:
 * 1. Exact prefix match: score 1.0
 * 2. Contains match: score 0.7
 * 3. Fuzzy sequential match: score 0.3-0.6 based on gaps
 */
function calculateScore(query: string, target: string): ScoreResult {
  const queryLower = query.toLowerCase();
  const targetLower = target.toLowerCase();

  // Empty query matches everything with low score
  if (queryLower.length === 0) {
    return { score: 0.1, matchedChars: [] };
  }

  // 1. Exact prefix match - highest score
  if (targetLower.startsWith(queryLower)) {
    return {
      score: 1.0,
      matchedChars: Array.from({ length: query.length }, (_, i) => i),
    };
  }

  // 2. Contains match - high score
  const containsIndex = targetLower.indexOf(queryLower);
  if (containsIndex !== -1) {
    return {
      score: 0.7,
      matchedChars: Array.from(
        { length: query.length },
        (_, i) => containsIndex + i,
      ),
    };
  }

  // 3. Fuzzy sequential match - characters must appear in order
  let queryIndex = 0;
  let consecutiveBonus = 0;
  let wordBoundaryBonus = 0;
  const matchedChars: number[] = [];

  for (
    let i = 0;
    i < targetLower.length && queryIndex < queryLower.length;
    i++
  ) {
    if (targetLower[i] === queryLower[queryIndex]) {
      matchedChars.push(i);

      // Bonus for consecutive matches
      if (
        matchedChars.length > 1 &&
        i === matchedChars[matchedChars.length - 2]! + 1
      ) {
        consecutiveBonus += 0.05;
      }

      // Bonus for matching at word boundaries (start, after space/hyphen/underscore)
      if (i === 0 || /[\s\-_]/.test(targetLower[i - 1] || "")) {
        wordBoundaryBonus += 0.1;
      }

      queryIndex++;
    }
  }

  // All query characters must be found
  if (queryIndex < queryLower.length) {
    return { score: 0, matchedChars: [] };
  }

  // Calculate base score based on match density
  const matchDensity = query.length / target.length;
  const baseScore = 0.3 + matchDensity * 0.2;

  // Cap the total score below contains match
  const totalScore = Math.min(
    baseScore + consecutiveBonus + wordBoundaryBonus,
    0.69,
  );

  return { score: totalScore, matchedChars };
}

/**
 * Fuzzy search commands by name and description.
 * Returns matches sorted by score (highest first).
 */
export function fuzzySearchCommands(
  commands: PluginCommand[],
  query: string,
  options?: SearchOptions,
): FuzzyMatch[] {
  const threshold = options?.threshold ?? 0.1;
  const limit = options?.limit ?? 8;

  if (!query) {
    // No query - return all commands with base score, sorted alphabetically
    return commands
      .map((command) => ({
        command,
        score: 0.1,
        matchedChars: [],
      }))
      .sort((a, b) => a.command.name.localeCompare(b.command.name))
      .slice(0, limit);
  }

  const results: FuzzyMatch[] = [];

  for (const command of commands) {
    // Score against command name
    const nameResult = calculateScore(query, command.name);

    // Score against description (with lower weight)
    const descResult = calculateScore(query, command.description);
    const descScore = descResult.score * 0.5; // Description matches worth half

    // Use the better score
    const bestScore = Math.max(nameResult.score, descScore);

    if (bestScore >= threshold) {
      results.push({
        command,
        score: bestScore,
        // Use name match chars if name score was used, otherwise empty
        matchedChars:
          nameResult.score >= descScore ? nameResult.matchedChars : [],
      });
    }
  }

  // Sort by score (descending), then by name (ascending) for ties
  results.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.command.name.localeCompare(b.command.name);
  });

  return results.slice(0, limit);
}

/**
 * Highlight matched characters in text by wrapping them.
 * Returns an array of segments with isMatch flag.
 */
export interface TextSegment {
  text: string;
  isMatch: boolean;
}

export function highlightMatches(
  text: string,
  matchedChars: number[],
): TextSegment[] {
  if (matchedChars.length === 0) {
    return [{ text, isMatch: false }];
  }

  const matchSet = new Set(matchedChars);
  const segments: TextSegment[] = [];
  let currentSegment = "";
  let currentIsMatch = false;

  for (let i = 0; i < text.length; i++) {
    const isMatch = matchSet.has(i);

    if (i === 0) {
      currentIsMatch = isMatch;
      currentSegment = text[i]!;
    } else if (isMatch === currentIsMatch) {
      currentSegment += text[i];
    } else {
      segments.push({ text: currentSegment, isMatch: currentIsMatch });
      currentSegment = text[i]!;
      currentIsMatch = isMatch;
    }
  }

  if (currentSegment) {
    segments.push({ text: currentSegment, isMatch: currentIsMatch });
  }

  return segments;
}
