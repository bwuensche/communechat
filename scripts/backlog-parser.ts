/**
 * Shared parser for BACKLOG.md
 * Used by backlog.ts CLI and docs-validate.ts
 */
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "..");
const BACKLOG_PATH = path.join(ROOT, "BACKLOG.md");

// --- Constants ---

export const EMOJI_STATUS: Record<string, string> = {
  "\u2705": "Done",
  "\ud83d\udea7": "In Progress",
  "\ud83d\udccb": "Ready",
  "\u23f8\ufe0f": "Blocked",
  "\ud83d\udca1": "Draft",
  "\u274c": "Removed",
};

export const STATUS_EMOJI: Record<string, string> = {
  done: "\u2705",
  "in progress": "\ud83d\udea7",
  "in-progress": "\ud83d\udea7",
  in_progress: "\ud83d\udea7",
  ready: "\ud83d\udccb",
  blocked: "\u23f8\ufe0f",
  draft: "\ud83d\udca1",
};

export const VALID_STATUSES = [
  "Done",
  "In Progress",
  "Ready",
  "Blocked",
  "Draft",
] as const;

// --- Regexes ---

const TABLE_RE =
  /^\|\s*(F\d{3}[a-z]?)\s*\|\s*([^|]*?)\s*\|\s*(\S+)\s+(\w[\w\s]*?)\s*\|\s*(\w+)\s*\|\s*([^|]*)\|/;
const HEADING_RE = /^#{2,3}\s+(F\d{3}[a-z]?)[\s:]/;
const STATUS_RE = /\*\*Status\*\*:\s*(\S+)\s+(\w[\w\s]*)/;
const NEXT_ID_RE = /\*\*Next Available Feature ID:\s*(F(\d{3}))\*\*/;
const CRITERION_RE = /^- \[([ x])\]\s+(.+)/;

// --- Types ---

export interface BacklogFeature {
  id: string;
  name: string;
  status: string;
  statusEmoji: string;
  size?: string;
  deps?: string[];
  format: "table" | "heading";
  line: number; // 1-indexed line of the feature entry
  statusLine: number; // 1-indexed line where status lives
  criteria?: { checked: boolean; text: string; line: number }[];
}

export interface BacklogFile {
  lines: string[];
  features: Map<string, BacklogFeature>;
  nextId: { id: string; num: number; line: number };
}

// --- Parsing ---

export function parseBacklog(): BacklogFile {
  if (!fs.existsSync(BACKLOG_PATH)) {
    throw new Error(`BACKLOG.md not found at ${BACKLOG_PATH}`);
  }
  const content = fs.readFileSync(BACKLOG_PATH, "utf-8");
  const lines = content.split("\n");
  const features = new Map<string, BacklogFeature>();

  // Parse next available ID
  let nextId = { id: "F001", num: 1, line: -1 };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(NEXT_ID_RE);
    if (m) {
      nextId = { id: m[1], num: parseInt(m[2], 10), line: i + 1 };
      break;
    }
  }

  // Parse features (both table and heading formats)
  for (let i = 0; i < lines.length; i++) {
    // Table format
    const tm = lines[i].match(TABLE_RE);
    if (tm) {
      const fid = normalizeFeatureId(tm[1]);
      // Don't overwrite heading-format entries (they have more detail)
      if (!features.has(fid) || features.get(fid)!.format !== "heading") {
        const emoji = tm[3];
        const deps = tm[6].trim();
        features.set(fid, {
          id: fid,
          name: tm[2].trim(),
          status: EMOJI_STATUS[emoji] || tm[4].trim(),
          statusEmoji: emoji,
          size: tm[5].trim() || undefined,
          deps: deps ? deps.split(/,\s*/).filter(Boolean) : undefined,
          format: "table",
          line: i + 1,
          statusLine: i + 1,
        });
      }
      continue;
    }

    // Heading format: ### FXXX: Name
    const hm = lines[i].match(HEADING_RE);
    if (hm) {
      const fid = normalizeFeatureId(hm[1]);
      const nameMatch = lines[i].match(/^#{2,3}\s+F\d{3}[a-z]?[\s:]+(.+)/);
      const name = nameMatch ? nameMatch[1].trim() : "";

      // Look for status line within next 6 lines
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
        const sm = lines[j].match(STATUS_RE);
        if (sm) {
          const emoji = sm[1];
          // Parse size and deps from the same line
          const sizeMatch = lines[j].match(/\*\*Size\*\*:\s*(\w+)/);
          const depsMatch = lines[j].match(/\*\*Dependencies\*\*:\s*([^|*]+)/);
          const deps = depsMatch
            ? depsMatch[1]
                .trim()
                .split(/,\s*/)
                .filter((d) => d && d !== "None")
            : undefined;

          // Parse acceptance criteria
          const criteria: BacklogFeature["criteria"] = [];
          for (let k = j + 1; k < lines.length; k++) {
            // Stop at next section/feature
            if (
              lines[k].startsWith("### ") ||
              lines[k].startsWith("## ") ||
              lines[k] === "---"
            ) {
              break;
            }
            const cm = lines[k].match(CRITERION_RE);
            if (cm) {
              criteria.push({
                checked: cm[1] === "x",
                text: cm[2],
                line: k + 1,
              });
            }
          }

          features.set(fid, {
            id: fid,
            name,
            status: EMOJI_STATUS[emoji] || sm[2].trim(),
            statusEmoji: emoji,
            size: sizeMatch ? sizeMatch[1] : undefined,
            deps: deps && deps.length > 0 ? deps : undefined,
            format: "heading",
            line: i + 1,
            statusLine: j + 1,
            criteria: criteria.length > 0 ? criteria : undefined,
          });
          break;
        }
      }
    }
  }

  return { lines, features, nextId };
}

// --- Writing ---

export function writeBacklog(bf: BacklogFile): void {
  // Sanity check: re-read and compare line count
  if (fs.existsSync(BACKLOG_PATH)) {
    const current = fs.readFileSync(BACKLOG_PATH, "utf-8").split("\n");
    if (current.length !== bf.lines.length) {
      throw new Error(
        `Line count mismatch: file has ${current.length} lines but buffer has ${bf.lines.length}. ` +
          `File may have been modified concurrently.`,
      );
    }
  }
  fs.writeFileSync(BACKLOG_PATH, bf.lines.join("\n"));
}

// --- Helpers ---

export function normalizeFeatureId(input: string): string {
  let s = input.trim();
  // Accept bare numbers like "011" or "011a"
  if (/^\d{3}[a-zA-Z]?$/.test(s)) {
    s = `F${s}`;
  }
  // Normalize: uppercase F and digits, lowercase suffix letter
  const m = s.match(/^[fF](\d{3})([a-zA-Z])?$/);
  if (!m) {
    throw new Error(
      `Invalid feature ID: "${input}". Expected format: F001, F011a, or 011`,
    );
  }
  return m[2] ? `F${m[1]}${m[2].toLowerCase()}` : `F${m[1]}`;
}

export function statusFromInput(input: string): {
  emoji: string;
  text: string;
} {
  const key = input.toLowerCase().trim();
  const emoji = STATUS_EMOJI[key];
  if (!emoji) {
    throw new Error(
      `Invalid status: "${input}". Valid: ${VALID_STATUSES.join(", ")}`,
    );
  }
  const text = EMOJI_STATUS[emoji]!;
  return { emoji, text };
}
