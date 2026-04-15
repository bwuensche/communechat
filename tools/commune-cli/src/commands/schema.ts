// `commune-cli schema` — dump the full machine-readable command catalog.
//
// This is the primary agent-facing surface: an agent reads the JSON output
// once and learns the entire CLI. The walker is the forcing function
// (lib/schema.ts) — if this command fails, the CLI is broken and you should
// fix the command that doesn't conform, not the walker.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { buildSchema } from "../lib/schema";
import { CLI_VERSION } from "../lib/version";

interface SchemaOptions {
  json?: boolean;
}

export function register(program: Command): void {
  const cmd = program
    .command("schema")
    .description("Dump the full command catalog as JSON for agent consumption")
    .option("--json", "Force JSON output (alias for the global --json)")
    .action(
      runHandler<SchemaOptions>(async (_opts, _ctx, command) => {
        // Walk from the root program — not the `schema` subcommand itself.
        let root: Command = command;
        while (root.parent) root = root.parent;
        const schema = buildSchema(root, CLI_VERSION);
        emitSuccess(schema);
      }),
    );

  withMeta(cmd, {
    summary: "Dump the full command catalog as JSON for agent consumption",
    examples: [
      "commune-cli schema --json",
      "commune-cli schema --json | jq '.commands | length'",
    ],
    exitCodes: [0, 1],
  });
}
