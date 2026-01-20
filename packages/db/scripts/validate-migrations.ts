import { readFileSync, readdirSync, existsSync } from "fs";
import { join } from "path";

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

function validateMigrations(): void {
  const migrationsDir = join(__dirname, "..", "migrations");
  const journalPath = join(migrationsDir, "meta", "_journal.json");

  if (!existsSync(journalPath)) {
    throw new Error("Migration journal not found: " + journalPath);
  }

  const journal: Journal = JSON.parse(readFileSync(journalPath, "utf-8"));
  const sqlFiles = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  // Check for SQL files not in journal
  const missingFromJournal = sqlFiles.filter((f) => {
    const tag = f.replace(".sql", "");
    return !journal.entries.some((e) => e.tag === tag);
  });

  if (missingFromJournal.length > 0) {
    throw new Error(
      "SQL files NOT in _journal.json:\n  - " +
        missingFromJournal.join("\n  - ") +
        "\n\nFix: Add entries to _journal.json or regenerate with: pnpm db:generate",
    );
  }

  // Check for journal entries without SQL files
  const missingSqlFiles = journal.entries.filter((e) => {
    return !existsSync(join(migrationsDir, e.tag + ".sql"));
  });

  if (missingSqlFiles.length > 0) {
    throw new Error(
      "Journal entries missing SQL files:\n  - " +
        missingSqlFiles.map((e) => e.tag).join("\n  - "),
    );
  }

  // Check sequential idx
  journal.entries.forEach((entry, i) => {
    if (entry.idx !== i) {
      throw new Error(
        `Journal entry ${entry.tag} has idx ${entry.idx}, expected ${i}`,
      );
    }
  });

  // Check for duplicate tags
  const tags = journal.entries.map((e) => e.tag);
  const duplicates = tags.filter((t, i) => tags.indexOf(t) !== i);
  if (duplicates.length > 0) {
    throw new Error("Duplicate tags in journal: " + duplicates.join(", "));
  }

  console.log(
    `✓ Migration validation passed (${journal.entries.length} migrations)`,
  );
}

validateMigrations();
