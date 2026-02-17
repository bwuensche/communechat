#!/usr/bin/env tsx
/**
 * Documentation Validation Script
 * Checks: broken links, orphaned docs, BACKLOG/spec status sync, line count drift.
 * Usage: npx tsx scripts/docs-validate.ts
 */
import * as fs from "fs";
import * as path from "path";

const ROOT = path.resolve(__dirname, "..");
type Severity = "error" | "warning" | "info";
type Check =
  | "broken-link"
  | "orphaned-doc"
  | "status-mismatch"
  | "line-count-drift";
interface Finding {
  severity: Severity;
  check: Check;
  file: string;
  line?: number;
  message: string;
  suggestion: string;
}
const findings: Finding[] = [];
const rel = (p: string) => path.relative(ROOT, p);

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && e.name !== "node_modules" && e.name !== ".git")
      walk(full, out);
    else if (e.isFile() && e.name.endsWith(".md")) out.push(full);
  }
  return out;
}

function collectFiles(): string[] {
  const files = walk(path.join(ROOT, "docs"));
  for (const e of fs.readdirSync(ROOT, { withFileTypes: true }))
    if (e.isFile() && e.name.endsWith(".md"))
      files.push(path.join(ROOT, e.name));
  walk(path.join(ROOT, ".claude", "skills"), files);
  return files;
}

const LINK_RE = /\[([^\]]*)\]\(([^)]+)\)/g;
function extractLinks(content: string) {
  const links: { target: string; line: number }[] = [];
  let inCodeFence = false;
  for (const [i, text] of content.split("\n").entries()) {
    if (/^```/.test(text.trim())) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    LINK_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LINK_RE.exec(text))) links.push({ target: m[2], line: i + 1 });
  }
  return links;
}

// --- Check 1: Broken Links ---
const docsRoot = path.join(ROOT, "docs");
function isDocsRootFile(file: string) {
  return path.dirname(file) === docsRoot;
}

function checkBrokenLinks(files: string[]) {
  for (const file of files) {
    // Skip files directly in docs/ root (e.g., future_enhancements.md) — only validate subdirectories
    if (isDocsRootFile(file) && path.basename(file) !== "INDEX.md") continue;
    // Skip skill files — they contain instructional paths relative to project root, not their own directory
    if (file.includes(path.join(".claude", "skills"))) continue;
    for (const { target, line } of extractLinks(
      fs.readFileSync(file, "utf-8"),
    )) {
      let t = target.split("#")[0];
      if (
        !t ||
        /^https?:\/\//.test(t) ||
        t.startsWith("mailto:") ||
        /[*{}[\]?]/.test(t)
      )
        continue;
      // Skip obvious template placeholders
      if (/^(path|link|url)$/i.test(t)) continue;
      // Strip :line-number suffixes from source code references (e.g., file.ts:15-105)
      const colonIdx = t.lastIndexOf(":");
      if (colonIdx > 0 && /^\d/.test(t.slice(colonIdx + 1)))
        t = t.slice(0, colonIdx);
      const resolved = path.resolve(path.dirname(file), t);
      if (!fs.existsSync(resolved))
        findings.push({
          severity: "error",
          check: "broken-link",
          file: rel(file),
          line,
          message: `Broken link to "${t}" (resolved: ${rel(resolved)})`,
          suggestion: "Fix the link target or create the missing file",
        });
    }
  }
}

// --- Check 2: Orphaned Docs ---
function checkOrphanedDocs(files: string[]) {
  const allFiles = new Set(files.map((f) => fs.realpathSync(f)));
  const linked = new Set<string>();
  for (const file of files) {
    for (const { target } of extractLinks(fs.readFileSync(file, "utf-8"))) {
      const t = target.split("#")[0];
      if (
        !t ||
        /^https?:\/\//.test(t) ||
        t.startsWith("mailto:") ||
        /[*{}[\]?]/.test(t)
      )
        continue;
      const resolved = path.resolve(path.dirname(file), t);
      try {
        if (fs.existsSync(resolved)) linked.add(fs.realpathSync(resolved));
      } catch {
        /* resolve may fail for dangling symlinks */
      }
    }
  }
  const exempt = new Set(["TEMPLATE.md", "INDEX.md", "SKILL.md"]);
  for (const file of allFiles) {
    const r = rel(file);
    if (exempt.has(path.basename(file))) continue;
    if (r.startsWith("docs/plans/") || r.startsWith(".claude/")) continue;
    if (!r.includes(path.sep)) continue; // root entry points
    if (!linked.has(file))
      findings.push({
        severity: "warning",
        check: "orphaned-doc",
        file: r,
        message: "Not linked from any other markdown file",
        suggestion:
          "Add a link to this file from a relevant index or parent doc",
      });
  }
}

// --- Check 3: BACKLOG <-> Feature Spec Status ---
const EMOJI_STATUS: Record<string, string> = {
  "\u2705": "Done",
  "\ud83d\udea7": "In Progress",
  "\ud83d\udccb": "Ready",
  "\u23f8\ufe0f": "Blocked",
  "\ud83d\udca1": "Draft",
};

function parseBacklog(): Map<string, { status: string; line: number }> {
  const p = path.join(ROOT, "BACKLOG.md");
  if (!fs.existsSync(p)) return new Map();
  const lines = fs.readFileSync(p, "utf-8").split("\n");
  const result = new Map<string, { status: string; line: number }>();
  const TABLE = /^\|\s*(F\d{3}[a-z]?)\s*\|[^|]*\|\s*(\S+)\s+(\w[\w\s]*?)\s*\|/;
  const HEADING = /^###\s+(F\d{3}[a-z]?)[\s:]/;
  const STATUS = /\*\*Status\*\*:\s*(\S+)\s+(\w[\w\s]*)/;

  for (let i = 0; i < lines.length; i++) {
    const tm = lines[i].match(TABLE);
    if (tm) {
      const fid = tm[1].toUpperCase();
      if (!result.has(fid))
        result.set(fid, {
          status: EMOJI_STATUS[tm[2]] || tm[3].trim(),
          line: i + 1,
        });
      continue;
    }
    const hm = lines[i].match(HEADING);
    if (hm) {
      const fid = hm[1].toUpperCase();
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
        const sm = lines[j].match(STATUS);
        if (sm) {
          result.set(fid, {
            status: EMOJI_STATUS[sm[1]] || sm[2].trim(),
            line: j + 1,
          });
          break;
        }
      }
    }
  }
  return result;
}

function specStatus(filePath: string): string | null {
  const lines = fs.readFileSync(filePath, "utf-8").split("\n");
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const m = lines[i].match(/\*\*Status\*\*:\s*(\S+)\s+(\w[\w\s]*)/);
    if (m) return EMOJI_STATUS[m[1]] || m[2].trim();
  }
  return null;
}

function checkStatusSync() {
  const backlog = parseBacklog();
  const featDir = path.join(ROOT, "docs", "features");
  if (!fs.existsSync(featDir)) return;
  const specFiles = fs
    .readdirSync(featDir)
    .filter((f) => /^f\d{3}/.test(f) && f.endsWith(".md"));

  // Build maps: exact (F024A) and base (F024) -> filepath
  const exact = new Map<string, string>();
  const base = new Map<string, string>();
  for (const f of specFiles) {
    const m = f.match(/^f(\d{3}[a-z]?)/);
    if (!m) continue;
    const key = `F${m[1].toUpperCase()}`;
    exact.set(key, path.join(featDir, f));
    const bk = key.replace(/[A-Z]$/, "");
    if (!base.has(bk)) base.set(bk, path.join(featDir, f));
  }

  // Missing specs
  for (const [fid, { line }] of backlog) {
    const bk = fid.replace(/[A-Z]$/, "");
    if (!exact.has(fid) && !base.has(bk))
      findings.push({
        severity: "info",
        check: "status-mismatch",
        file: "BACKLOG.md",
        line,
        message: `${fid} has no feature spec (expected docs/features/f${bk.slice(1).toLowerCase()}-*.md)`,
        suggestion:
          "Create a feature spec file or add a link in the backlog entry",
      });
  }

  // Status mismatches
  for (const [fid, sp] of base) {
    const b = backlog.get(fid);
    if (!b) continue;
    const ss = specStatus(sp);
    if (ss && b.status !== ss)
      findings.push({
        severity: "warning",
        check: "status-mismatch",
        file: rel(sp),
        message: `Status mismatch: BACKLOG.md says "${b.status}" (line ${b.line}) but spec says "${ss}"`,
        suggestion: `Align the status in BACKLOG.md and ${rel(sp)}`,
      });
  }
}

// --- Check 4: Line Count Drift ---
function checkLineCounts() {
  const RE = /\|\s*[^|]+\|\s*~?(\d+)\s*\|[^|]*\|\s*\[.*?\]\(([^)]+)\)\s*\|/g;
  for (const idx of ["COMPONENTS.md", "DATA_MODEL.md"]) {
    const p = path.join(ROOT, "docs", "architecture", idx);
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, "utf-8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = RE.exec(lines[i]))) {
        const reported = parseInt(m[1], 10);
        const target = path.resolve(path.dirname(p), m[2].split("#")[0]);
        if (!fs.existsSync(target)) continue;
        const actual = fs.readFileSync(target, "utf-8").split("\n").length;
        const drift = Math.abs(actual - reported) / reported;
        if (drift > 0.2)
          findings.push({
            severity: "warning",
            check: "line-count-drift",
            file: rel(p),
            line: i + 1,
            message: `Reported ~${reported} lines for ${m[2]}, actual is ${actual} (${Math.round(drift * 100)}% drift)`,
            suggestion: `Update the line count to ~${actual}`,
          });
      }
    }
  }
}

// --- Main ---
const files = collectFiles();
checkBrokenLinks(files);
checkOrphanedDocs(files);
checkStatusSync();
checkLineCounts();

const summary = { errors: 0, warnings: 0, info: 0 };
for (const f of findings)
  summary[
    f.severity === "error"
      ? "errors"
      : f.severity === "warning"
        ? "warnings"
        : "info"
  ]++;
console.log(JSON.stringify({ summary, findings }, null, 2));
