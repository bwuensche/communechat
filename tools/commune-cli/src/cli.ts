#!/usr/bin/env tsx
// commune-cli — entry point.
//
// This file wires the commander program, registers every command module,
// installs the global flags, and owns the top-level error dispatcher. Every
// command handler routes errors back through `output.writeError` via
// `runHandler` in commands/_helpers.ts — we should not see raw exceptions
// bubble up here except for bugs.

import { Command } from "commander";

import { CLI_VERSION } from "./lib/version";
import { setOutputPreferences, writeError } from "./lib/output";
import { CliError } from "./lib/errors";

import * as authCmd from "./commands/auth";
import * as tokenCmd from "./commands/token";
import * as userCmd from "./commands/user";
import * as serverCmd from "./commands/server";
import * as channelCmd from "./commands/channel";
import * as messageCmd from "./commands/message";
import * as fileCmd from "./commands/file";
import * as roleCmd from "./commands/role";
import * as eventsCmd from "./commands/events";
import * as devCmd from "./commands/dev";
import * as schemaCmd from "./commands/schema";
import * as statusCmd from "./commands/status";

const program = new Command("commune-cli");

// Make commander throw a CommanderError (with the exit code attached) instead
// of calling `process.exit(1)` directly when it hits a usage error — missing
// required option, unknown option, bad argument, etc. Without this, commander
// bypasses `main()`'s catch block and we emit a plain-text stderr message
// with exit 1, violating I6 (every exit code a command declares in
// `withMeta({exitCodes})` must be reachable).
//
// The `main()` catch block already handles the thrown CommanderError — when
// `err.exitCode === 0` (help/version short-circuit) it returns cleanly, and
// any non-zero case falls through to the E_USAGE wrapping branch which
// writes a proper `{ok: false, error: {...}}` envelope via `writeError` and
// sets `process.exitCode = 2`.
program.exitOverride();

// Commander's default error sink writes a plain-text "error: …" line to
// stderr BEFORE the exitOverride callback runs. That would leave two copies
// of the same error visible: commander's plain text on stderr plus our JSON
// envelope from `writeError`. Suppress commander's line — its `.message`
// field is preserved on the thrown CommanderError and flows into our
// envelope via `err.message` in the catch block, so no information is lost.
program.configureOutput({ outputError: () => {} });

program
  .version(CLI_VERSION, "-v, --version", "Print the CLI version")
  .description(
    "Agent + human friendly CLI for the Commune API gateway. Run `commune-cli schema --json` for the full machine-readable catalog.",
  )
  .option(
    "--json",
    "Force JSON output (otherwise: pretty on TTY, JSON when piped)",
  )
  .option("--quiet", "Suppress progress events on stderr")
  .option(
    "--token <token>",
    "Bearer token (overrides profile and env). WARNING: visible in `ps aux` — prefer COMMUNE_TOKEN env or the active profile.",
  )
  .option(
    "--url <url>",
    "Gateway base URL (overrides profile and COMMUNE_API_URL)",
  )
  .option("--admin-url <url>", "Admin gateway base URL (phase 2)")
  .option(
    "--profile <name>",
    "Profile name to load from .commune-cli/profile.json",
  )
  .option(
    "--dev-token <token>",
    "DEV_BOOTSTRAP_TOKEN (overrides COMMUNE_DEV_BOOTSTRAP_TOKEN). WARNING: token is visible in `ps aux` — prefer the env var for anything beyond one-off local debugging.",
  )
  .addHelpText(
    "after",
    `
Exit codes:
  0  success
  1  generic failure
  2  usage error (bad flags)
  3  validation error (HTTP 400/422)
  4  auth error (HTTP 401/403)
  5  not found (HTTP 404)
  6  conflict (HTTP 409)
  7  rate limited (HTTP 429)
  8  network / transport failure
  9  server error (HTTP 5xx)

Environment:
  COMMUNE_API_URL            Default API URL (default: http://localhost:3000)
  COMMUNE_TOKEN              Default bearer token
  COMMUNE_DEV_BOOTSTRAP_TOKEN Dev bootstrap token for \`dev bootstrap\` and \`user create\`

Machine-readable catalog:
  commune-cli schema --json   # full command reference for agents
`,
  );

// Hook the preParse step: pull global flags out as early as possible so
// writeSuccess/writeError in registration-time code (should not exist, but
// just in case) behave correctly. Commander parses options lazily, so we
// repeat this at action time inside runHandler.
program.hook("preAction", (thisCommand) => {
  let root: Command = thisCommand;
  while (root.parent) root = root.parent;
  const opts = root.opts() as { json?: boolean; quiet?: boolean };
  setOutputPreferences({
    json: Boolean(opts.json),
    quiet: Boolean(opts.quiet),
  });
});

// Register command modules. ORDER matters only for help text grouping.
authCmd.register(program);
tokenCmd.register(program);
userCmd.register(program);
serverCmd.register(program);
channelCmd.register(program);
messageCmd.register(program);
fileCmd.register(program);
roleCmd.register(program);
eventsCmd.register(program);
devCmd.register(program);
statusCmd.register(program);
schemaCmd.register(program);

// Top-level dispatcher: commander throws for usage errors; our handlers
// catch CliError internally and set process.exitCode. Anything that reaches
// the outermost catch is a bug — map it to E_GENERIC for consistency.
async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    // Commander usage errors throw with .exitCode = 1 and write to stderr
    // by default. Respect the user's --json flag by writing through the
    // envelope renderer instead.
    const exitOverride = (err as { exitCode?: number }).exitCode;
    if (exitOverride === 0) {
      // This is commander's `--help` / `--version` short circuit path.
      return;
    }
    if (err instanceof CliError) {
      writeError(err);
      process.exitCode = err.exitCode;
      return;
    }
    // Strip commander's "error: " prefix from the wrapped message so the
    // envelope text reads cleanly ("required option '--x' not specified"
    // rather than "error: required option '--x' not specified").
    const rawMessage = (err as Error).message || "Invalid usage";
    const wrapped = new CliError({
      code: "E_USAGE",
      message: rawMessage.replace(/^error:\s*/i, ""),
      cause: err,
    });
    writeError(wrapped);
    process.exitCode = wrapped.exitCode;
  }
}

main().catch((err) => {
  // Last-resort catch — should be unreachable.
  const wrapped =
    err instanceof CliError
      ? err
      : new CliError({
          code: "E_GENERIC",
          message: (err as Error).message || "Unknown error",
          cause: err,
        });
  writeError(wrapped);
  process.exitCode = wrapped.exitCode;
});
