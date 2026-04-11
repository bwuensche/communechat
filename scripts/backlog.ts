#!/usr/bin/env tsx
/**
 * Backlog Management CLI
 * Safe, atomic operations on BACKLOG.md for agents and humans.
 * Usage: pnpm backlog <command> [args]
 */
import * as fs from "fs";
import * as path from "path";
import {
  parseBacklog,
  writeBacklog,
  normalizeFeatureId,
  statusFromInput,
  VALID_STATUSES,
  type BacklogFile,
} from "./backlog-parser";

const ROOT = path.resolve(__dirname, "..");
const BACKLOG_PATH = path.join(ROOT, "BACKLOG.md");

const args = process.argv.slice(2);
const command = args[0];

function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
}

function die(msg: string): never {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

function usage(): never {
  console.error(`Usage: pnpm backlog <command>

Commands:
  next-id                         Show next available feature ID
  reserve                         Reserve next ID and increment counter
  show <FXXX>                     Show feature details
  status <FXXX> <new-status>      Update feature status
  list [--status <filter>]        List features (optional status filter)
  check <FXXX> <N>                Check off Nth acceptance criterion
  add <FXXX> --name "..." --status <s> --size <S|M|L|XL> [--deps "F001,F002"] [--after <FXXX>]
                                  Add new table-row feature entry

Statuses: ${VALID_STATUSES.join(", ")}`);
  process.exit(1);
}

// --- Commands ---

function cmdNextId(): void {
  const bf = parseBacklog();
  console.log(bf.nextId.id);
}

function cmdReserve(): void {
  const bf = parseBacklog();
  const reserved = bf.nextId.id;
  const nextNum = bf.nextId.num + 1;
  const nextId = `F${String(nextNum).padStart(3, "0")}`;

  // Replace the line
  const lineIdx = bf.nextId.line - 1;
  bf.lines[lineIdx] = bf.lines[lineIdx].replace(
    /\*\*Next Available Feature ID:\s*F\d{3}\*\*/,
    `**Next Available Feature ID: ${nextId}**`,
  );

  writeBacklog(bf);
  console.log(reserved);
}

function cmdShow(): void {
  const rawId = args[1];
  if (!rawId) die("Missing feature ID. Usage: pnpm backlog show <FXXX>");

  const fid = normalizeFeatureId(rawId);
  const bf = parseBacklog();
  const f = bf.features.get(fid);
  if (!f) die(`Feature ${fid} not found in BACKLOG.md`);

  console.log(`id: ${f.id}`);
  console.log(`name: ${f.name}`);
  console.log(`status: ${f.status}`);
  console.log(`emoji: ${f.statusEmoji}`);
  if (f.size) console.log(`size: ${f.size}`);
  if (f.deps) console.log(`deps: ${f.deps.join(", ")}`);
  console.log(`format: ${f.format}`);
  console.log(`line: ${f.line}`);
  if (f.criteria && f.criteria.length > 0) {
    console.log("criteria:");
    f.criteria.forEach((c, i) => {
      console.log(`  [${c.checked ? "x" : " "}] ${i + 1}. ${c.text}`);
    });
  }
}

function cmdStatus(): void {
  const rawId = args[1];
  const rawStatus = args[2];
  if (!rawId || !rawStatus)
    die("Usage: pnpm backlog status <FXXX> <new-status>");

  const fid = normalizeFeatureId(rawId);
  const { emoji, text } = statusFromInput(rawStatus);
  const bf = parseBacklog();
  const f = bf.features.get(fid);
  if (!f) die(`Feature ${fid} not found in BACKLOG.md`);

  const oldStatus = f.status;
  if (oldStatus === text) {
    console.log(`${fid}: already ${text}`);
    return;
  }

  // Update all occurrences of this feature (may exist in both table and heading)
  updateAllStatusOccurrences(bf, fid, emoji, text);

  writeBacklog(bf);
  console.log(`${fid}: ${oldStatus} → ${text}`);
}

function updateAllStatusOccurrences(
  bf: BacklogFile,
  fid: string,
  emoji: string,
  text: string,
): void {
  const tableRe = new RegExp(`^\\|\\s*${fid}\\s*\\|`, "i");
  const headingRe = new RegExp(`^#{2,3}\\s+${fid}[\\s:]`, "i");
  const statusRe = /\*\*Status\*\*:\s*\S+\s+\w[\w\s]*/;

  for (let i = 0; i < bf.lines.length; i++) {
    if (tableRe.test(bf.lines[i])) {
      replaceTableStatus(bf, i, emoji, text);
    } else if (headingRe.test(bf.lines[i])) {
      // Find the status line within next 6 lines
      for (let j = i + 1; j < Math.min(i + 6, bf.lines.length); j++) {
        if (statusRe.test(bf.lines[j])) {
          replaceHeadingStatus(bf, j, emoji, text);
          break;
        }
      }
    }
  }
}

function replaceTableStatus(
  bf: BacklogFile,
  lineIdx: number,
  emoji: string,
  text: string,
): void {
  const line = bf.lines[lineIdx];
  const cells = line.split("|");
  // cells[0] is empty (before first |), cells are: "", ID, Name, Status, Size, Deps, ""
  // Find the status cell (index 3)
  if (cells.length < 5) die("Could not parse table row");

  const oldCell = cells[3];
  const newContent = `${emoji} ${text}`;
  // Preserve cell width by padding
  const padding = Math.max(0, oldCell.length - newContent.length - 2);
  cells[3] = ` ${newContent}${" ".repeat(padding)} `;

  bf.lines[lineIdx] = cells.join("|");
}

function replaceHeadingStatus(
  bf: BacklogFile,
  lineIdx: number,
  emoji: string,
  text: string,
): void {
  // Match status value up to the next | or ** or end of line, preserving separator spacing
  bf.lines[lineIdx] = bf.lines[lineIdx].replace(
    /(\*\*Status\*\*:\s*)\S+\s+\w[\w\s]*?(?=\s*\||$)/,
    `$1${emoji} ${text}`,
  );
}

function cmdList(): void {
  const statusFilter = flag("status");
  let filterText: string | undefined;
  if (statusFilter) {
    filterText = statusFromInput(statusFilter).text;
  }

  const bf = parseBacklog();
  for (const f of bf.features.values()) {
    if (filterText && f.status !== filterText) continue;
    const deps = f.deps ? f.deps.join(",") : "";
    console.log(`${f.id}\t${f.status}\t${f.size || "-"}\t${f.name}\t${deps}`);
  }
}

function cmdCheck(): void {
  const rawId = args[1];
  const rawN = args[2];
  if (!rawId || !rawN) die("Usage: pnpm backlog check <FXXX> <N>");

  const fid = normalizeFeatureId(rawId);
  const n = parseInt(rawN, 10);
  if (isNaN(n) || n < 1) die("Criterion number must be a positive integer");

  const bf = parseBacklog();
  const f = bf.features.get(fid);
  if (!f) die(`Feature ${fid} not found in BACKLOG.md`);
  if (!f.criteria || f.criteria.length === 0)
    die(`Feature ${fid} has no acceptance criteria (may be in table format)`);
  if (n > f.criteria.length)
    die(`Feature ${fid} has ${f.criteria.length} criteria, requested #${n}`);

  const criterion = f.criteria[n - 1];
  if (criterion.checked) {
    console.log(`${fid} criterion ${n}: already checked — ${criterion.text}`);
    return;
  }

  const lineIdx = criterion.line - 1;
  bf.lines[lineIdx] = bf.lines[lineIdx].replace("- [ ]", "- [x]");

  writeBacklog(bf);
  console.log(`${fid} criterion ${n}: [ ] → [x] ${criterion.text}`);
}

function cmdAdd(): void {
  const rawId = args[1];
  const name = flag("name");
  const rawStatus = flag("status") || "draft";
  const size = flag("size") || "M";
  const rawDeps = flag("deps") || "";
  const afterRaw = flag("after");

  if (!rawId || !name)
    die(
      'Usage: pnpm backlog add <FXXX> --name "..." --size S [--status draft] [--deps "F001,F002"] [--after FXXX]',
    );

  const fid = normalizeFeatureId(rawId);
  const { emoji, text } = statusFromInput(rawStatus);
  const bf = parseBacklog();

  if (bf.features.has(fid)) die(`Feature ${fid} already exists in BACKLOG.md`);

  // Validate size
  if (!["S", "M", "L", "XL"].includes(size.toUpperCase()))
    die(`Invalid size: "${size}". Valid: S, M, L, XL`);

  // Build the table row, matching typical column widths
  const deps = rawDeps.split(/,\s*/).filter(Boolean).join(", ");
  const row = `| ${fid.padEnd(4)} | ${name.padEnd(26)} | ${(emoji + " " + text).padEnd(14)} | ${size.toUpperCase().padEnd(4)} | ${(deps || " ").padEnd(16)} |`;

  // Find insertion point
  let insertIdx = -1;
  if (afterRaw) {
    const afterId = normalizeFeatureId(afterRaw);
    const afterFeature = bf.features.get(afterId);
    if (!afterFeature) die(`--after feature ${afterId} not found`);
    if (afterFeature.format !== "table")
      die(`--after feature ${afterId} is not in table format`);
    insertIdx = afterFeature.line; // insert after this line (0-indexed = line - 1 + 1)
  } else {
    // Find the last table row in the P1 section (most common target)
    for (let i = 0; i < bf.lines.length; i++) {
      if (/^\|\s*F\d{3}[a-z]?\s*\|/.test(bf.lines[i])) {
        insertIdx = i + 1; // keep updating to get the last one
      }
    }
  }

  if (insertIdx === -1) die("Could not find a table to insert into");

  bf.lines.splice(insertIdx, 0, row);
  // Write directly since line count changed intentionally (bypass sanity check)
  fs.writeFileSync(BACKLOG_PATH, bf.lines.join("\n"));
  console.log(`${fid}: added as ${text}`);
}

// --- Dispatch ---

function run(fn: () => void): void {
  try {
    fn();
  } catch (e: unknown) {
    die(e instanceof Error ? e.message : String(e));
  }
}

switch (command) {
  case "next-id":
    run(cmdNextId);
    break;
  case "reserve":
    run(cmdReserve);
    break;
  case "show":
    run(cmdShow);
    break;
  case "status":
    run(cmdStatus);
    break;
  case "list":
    run(cmdList);
    break;
  case "check":
    run(cmdCheck);
    break;
  case "add":
    run(cmdAdd);
    break;
  default:
    usage();
}
