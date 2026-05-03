// Apply SQL migrations listed in `meta/_journal.json` against the database.
//
// Why this script exists (instead of just `drizzle-kit migrate`):
//
//   The repository commits per-migration journal entries + SQL files but does
//   NOT commit the per-migration `meta/NNNN_snapshot.json` files that
//   drizzle-kit's official `migrate` command relies on to compute pending
//   work. With those snapshots missing, `drizzle-kit migrate` exits silently
//   "successful" without applying any pending SQL — manifest as e.g. a fresh
//   dev DB ending up several migrations behind the journal.
//
//   This script reads the journal directly, compares against the rows already
//   present in `drizzle.__drizzle_migrations`, and applies anything missing
//   in order. Each migration runs in its own transaction; the migrations
//   table row is inserted only after the SQL succeeds. Idempotent on retry.
//
// Wire-up: `pnpm migrate` runs this. The drizzle-kit migrate command remains
// available as `pnpm migrate:drizzle` for anyone who wants to use the
// snapshot-based workflow.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import postgres from "postgres";

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface Journal {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

const MIGRATIONS_DIR = join(__dirname, "..", "migrations");

function loadJournal(): Journal {
  const path = join(MIGRATIONS_DIR, "meta", "_journal.json");
  if (!existsSync(path)) {
    throw new Error("Migration journal not found: " + path);
  }
  return JSON.parse(readFileSync(path, "utf-8")) as Journal;
}

function readMigrationSql(tag: string): string {
  const path = join(MIGRATIONS_DIR, tag + ".sql");
  if (!existsSync(path)) {
    throw new Error("SQL file missing for migration " + tag);
  }
  return readFileSync(path, "utf-8");
}

function hashFor(sql: string): string {
  // Drizzle uses a SHA-256 of the SQL; we follow the same convention so the
  // table is shaped the same way as the official runner would write it.
  return createHash("sha256").update(sql).digest("hex");
}

function splitStatements(sql: string): string[] {
  // Drizzle's migrate file format separates statements with `--> statement-breakpoint`.
  return sql
    .split(/-->\s*statement-breakpoint/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function main(): Promise<void> {
  const dbUrl =
    process.env.DATABASE_URL ||
    "postgresql://commune:commune@127.0.0.1:5433/commune";

  const journal = loadJournal();
  // Verify SQL files exist for every journal entry up front so we fail fast.
  const sqlOnDisk = new Set(
    readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")),
  );
  for (const entry of journal.entries) {
    if (!sqlOnDisk.has(entry.tag + ".sql")) {
      throw new Error(`Journal entry ${entry.tag} has no SQL file`);
    }
  }

  const sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  try {
    await sql`CREATE SCHEMA IF NOT EXISTS drizzle`;
    await sql`
      CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash TEXT NOT NULL,
        created_at BIGINT
      )
    `;

    // Drizzle's official runner stores a content-normalized hash that
    // doesn't match a naive SHA-256 over the raw file. Rather than fight it,
    // we trust the row count: each successful migration produces exactly one
    // row, so the journal idx >= count is what's pending. Same invariant
    // drizzle-kit relies on internally — `journal.entries[i].idx === i` is
    // checked by `validate-migrations`.
    const [{ count: appliedCount }] = await sql<{ count: number }[]>`
      SELECT COUNT(*)::int AS count FROM drizzle.__drizzle_migrations
    `;

    let pending = 0;
    for (const entry of journal.entries) {
      if (entry.idx < appliedCount) continue;
      pending++;
      const fileSql = readMigrationSql(entry.tag);
      const hash = hashFor(fileSql);
      const statements = splitStatements(fileSql);
      console.log(
        `→ Applying ${entry.tag} (${statements.length} statement${statements.length === 1 ? "" : "s"})`,
      );
      await sql.begin(async (tx) => {
        for (const stmt of statements) {
          await tx.unsafe(stmt);
        }
        await tx`
          INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
          VALUES (${hash}, ${entry.when})
        `;
      });
    }

    if (pending === 0) {
      console.log(
        `✓ Database is up to date (${journal.entries.length} migrations applied)`,
      );
    } else {
      console.log(`✓ Applied ${pending} pending migration(s)`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("✗ Migration failed:", err);
  process.exit(1);
});
