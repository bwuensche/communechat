// F057: Shared utilities for webhook formatters (GitHub, GitLab, Alertmanager, Grafana)

import type { ButtonElement, WebhookFormatterResult } from "@commune/types";

export type ContainerVariant =
  | "default"
  | "info"
  | "warning"
  | "success"
  | "error";

/**
 * Wrap blocks into a WebhookFormatterResult with container styling.
 * Shared by all formatters — only the accent color differs.
 */
export function buildFormatterResult(
  blocks: Array<Record<string, unknown>>,
  content: string,
  accentColor: string,
  variant: ContainerVariant,
): WebhookFormatterResult {
  return {
    content,
    components:
      blocks.length > 0
        ? { version: 1, container: { accentColor, variant }, blocks }
        : undefined,
  };
}

// --- Truncation constants ---
export const MAX_TITLE = 256;
export const MAX_BODY = 500;
export const MAX_DESCRIPTION = 1024;
export const MAX_RELEASE_BODY = 1500;
export const MAX_COMMIT_MSG = 120;
export const MAX_BRANCH = 80;
export const MAX_URL = 512;
export const MAX_LABEL = 64;
export const MAX_COMMITS = 10;
export const MAX_LABELS = 20;
export const MAX_REVIEWERS = 5;
export const MAX_TABLE_ROWS = 10;
export const MAX_ACCORDION_SECTIONS = 10;

/**
 * Truncate a string with ellipsis if it exceeds max length
 */
export function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return str.slice(0, max - 1) + "\u2026";
}

/**
 * Extract first 7 characters of a commit SHA
 */
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/**
 * Strip refs/heads/ or refs/tags/ prefix from a git ref
 */
export function branchFromRef(ref: string): string {
  return ref
    .replace(/^refs\/heads\//, "")
    .replace(/^refs\/tags\//, "")
    .slice(0, MAX_BRANCH);
}

/**
 * Format a duration in seconds to human-readable form
 */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remainMins = mins % 60;
  return remainMins > 0 ? `${hours}h ${remainMins}m` : `${hours}h`;
}

/**
 * Format a duration from two ISO timestamps
 */
export function durationBetween(startIso: string, endIso: string): string {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) return "";
  return formatDuration((end - start) / 1000);
}

/** Zero date used by Alertmanager/Grafana when alert is still firing */
const ZERO_DATE = "0001-01-01T00:00:00Z";

/**
 * Format an ISO timestamp as a human-readable relative time ("2h 15m ago").
 * Returns empty string for invalid/zero dates.
 */
export function formatRelativeTime(isoString: string, now?: Date): string {
  if (!isoString || isoString === ZERO_DATE) return "";
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "";
  const ref = now ?? new Date();
  const diffMs = ref.getTime() - date.getTime();
  if (diffMs < 0) return "";
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  const remainMin = diffMin % 60;
  if (diffHours < 24) {
    return remainMin > 0
      ? `${diffHours}h ${remainMin}m ago`
      : `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toISOString().slice(0, 10); // fallback to YYYY-MM-DD
}

/**
 * Build badge objects from a key-value label map (Record<string, string>).
 * Used by Alertmanager and Grafana for labels/annotations.
 */
export function buildLabelBadgesFromMap(
  labels: Record<string, string>,
  options?: { excludeKeys?: string[]; color?: string },
): Array<{ label: string; color?: string }> {
  const exclude = new Set(options?.excludeKeys ?? []);
  return Object.entries(labels)
    .filter(([key]) => !exclude.has(key))
    .slice(0, MAX_LABELS)
    .map(([key, value]) => ({
      label: truncate(`${key}: ${value}`, MAX_LABEL),
      color: options?.color,
    }));
}

/**
 * Build a commit table block from an array of commits.
 * Returns [TableBlock, optional TextBlock for overflow].
 */
export function buildCommitTable(
  commits: Array<{
    id?: string;
    sha?: string;
    message?: string;
    author?: { name?: string; username?: string } | string;
  }>,
  maxRows: number = MAX_COMMITS,
): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const visible = commits.slice(0, maxRows);
  const overflow = commits.length - maxRows;

  if (visible.length > 0) {
    blocks.push({
      type: "table",
      id: "commit-table",
      headers: ["Commit", "Message", "Author"],
      rows: visible.map((c) => {
        const sha = shortSha((c.id || c.sha || "").toString());
        const msg = truncate(
          (c.message || "").split("\n")[0] ?? "",
          MAX_COMMIT_MSG,
        );
        const author =
          typeof c.author === "string"
            ? c.author
            : c.author?.name || c.author?.username || "unknown";
        return [sha, msg, author];
      }),
    });
  }

  if (overflow > 0) {
    blocks.push({
      type: "text",
      id: "commit-overflow",
      text: `... and ${overflow} more commit${overflow === 1 ? "" : "s"}`,
    });
  }

  return blocks;
}

/**
 * Create a link button element with a URL (opens in new tab)
 */
export function linkButton(
  label: string,
  url: string,
  style: ButtonElement["style"] = "primary",
): ButtonElement {
  return {
    type: "button",
    label,
    action: `link-${label.toLowerCase().replace(/\s+/g, "-")}`,
    style,
    url: url.slice(0, MAX_URL),
  };
}

/**
 * Safely extract a nested string from an unknown object
 */
export function getString(
  obj: Record<string, unknown>,
  ...path: string[]
): string {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return "";
    // eslint-disable-next-line security/detect-object-injection -- typed Record traversal; key comes from caller-controlled path args, not user input
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "string" ? current : "";
}

/**
 * Safely extract a nested number from an unknown object
 */
export function getNumber(
  obj: Record<string, unknown>,
  ...path: string[]
): number | null {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return null;
    // eslint-disable-next-line security/detect-object-injection -- typed Record traversal; key comes from caller-controlled path args, not user input
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "number" ? current : null;
}

/**
 * Safely extract a nested boolean from an unknown object
 */
export function getBool(
  obj: Record<string, unknown>,
  ...path: string[]
): boolean {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return false;
    // eslint-disable-next-line security/detect-object-injection -- typed Record traversal; key comes from caller-controlled path args, not user input
    current = (current as Record<string, unknown>)[key];
  }
  return current === true;
}

/**
 * Safely extract an array from an unknown object
 */
export function getArray(
  obj: Record<string, unknown>,
  key: string,
): Array<Record<string, unknown>> {
  // eslint-disable-next-line security/detect-object-injection -- typed Record with caller-supplied key; result is type-checked before use
  const val = obj[key];
  return Array.isArray(val) ? (val as Array<Record<string, unknown>>) : [];
}

/**
 * Build badge objects from label arrays.
 * Supports both GitHub format ({name, color}) and GitLab format ({title, color}).
 */
export function buildLabelBadges(
  labels: Array<Record<string, unknown>>,
): Array<{ label: string; color?: string }> {
  return labels.slice(0, MAX_LABELS).map((l) => {
    const name = truncate(String(l.name || l.title || ""), MAX_LABEL);
    const color = typeof l.color === "string" && l.color ? l.color : undefined;
    // GitHub colors don't include #, GitLab does
    const hexColor = color
      ? color.startsWith("#")
        ? color
        : `#${color}`
      : undefined;
    return { label: name, color: hexColor };
  });
}
