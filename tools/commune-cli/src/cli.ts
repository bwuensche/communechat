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
import * as dmCmd from "./commands/dm";
import * as webhookCmd from "./commands/webhook";
import * as eventsCmd from "./commands/events";
import * as adminCmd from "./commands/admin";
import * as agentCmd from "./commands/agent";
import * as artifactCmd from "./commands/artifact";
import * as threadCmd from "./commands/thread";
import * as readStateCmd from "./commands/read-state";
import * as devCmd from "./commands/dev";
import * as completionCmd from "./commands/completion";
import * as schemaCmd from "./commands/schema";
import * as doctorCmd from "./commands/doctor";
import * as statusCmd from "./commands/status";
import * as configCmd from "./commands/config";

const program = new Command("commune-cli");

// Route commander usage errors through our envelope writer instead of letting
// commander call process.exit() or write plain-text to stderr. The main()
// catch block maps exitCode === 0 (help/version) to a clean return, and
// non-zero to an E_USAGE envelope.
program.exitOverride();

// Suppress commander's built-in "error: …" stderr line — our envelope
// already carries the message, so two copies would appear otherwise.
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
  .option("--debug", "Emit HTTP request/response diagnostics to stderr")
  .option("--trace", "Like --debug but includes full request/response bodies")
  .option(
    "--token <token>",
    "Bearer token (overrides profile and env). WARNING: visible in `ps aux` — prefer COMMUNE_TOKEN env or the active profile.",
  )
  .option(
    "--url <url>",
    "Gateway base URL (overrides profile and COMMUNE_API_URL)",
  )
  .option(
    "--admin-url <url>",
    "Admin gateway base URL (default: http://localhost:3005)",
  )
  .option(
    "--admin-key <key>",
    "Admin API key (overrides COMMUNE_ADMIN_API_KEY). WARNING: visible in `ps aux` — prefer the env var.",
  )
  .option(
    "--profile <name>",
    "Profile name to load from .commune-cli/profile.json",
  )
  .option(
    "--dev-token <token>",
    "DEV_BOOTSTRAP_TOKEN (overrides COMMUNE_DEV_BOOTSTRAP_TOKEN). WARNING: token is visible in `ps aux` — prefer the env var for anything beyond one-off local debugging.",
  )
  .option(
    "--profile-dir <dir>",
    "Profile directory (overrides COMMUNE_CLI_PROFILE_DIR and auto-detection). Useful on CI workers or standalone-binary hosts.",
  )
  .option(
    "--allow-version-drift",
    "Bypass the gateway route-hash handshake (exit code 10). Standalone binaries only; dev (tsx) runs don't perform the check.",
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
  10 gateway route-hash mismatch (standalone binary)

Environment:
  COMMUNE_API_URL             Default API URL (default: http://localhost:3000)
  COMMUNE_ADMIN_URL           Admin gateway URL (default: http://localhost:3005)
  COMMUNE_ADMIN_API_KEY       Admin API key for \`admin\` commands
  COMMUNE_TOKEN               Default bearer token
  COMMUNE_DEV_BOOTSTRAP_TOKEN Dev bootstrap token for \`dev bootstrap\` and \`user create\`
  COMMUNE_SERVER_ID           Default --server-id (below env; profile defaults below that)
  COMMUNE_CHANNEL_ID          Default --channel-id (below env; profile defaults below that)
  COMMUNE_CLI_PROFILE_DIR     Override profile directory (below --profile-dir flag)
  COMMUNE_ALLOW_VERSION_DRIFT Set to 1 to bypass the route-hash handshake (standalone only)

Machine-readable catalog:
  commune-cli schema --json   # full command reference for agents
`,
  );

program.hook("preAction", (thisCommand) => {
  let root: Command = thisCommand;
  while (root.parent) root = root.parent;
  const opts = root.opts() as { json?: boolean; quiet?: boolean };
  setOutputPreferences({
    json: Boolean(opts.json),
    quiet: Boolean(opts.quiet),
  });
});

// Order determines help text grouping.
authCmd.register(program);
tokenCmd.register(program);
userCmd.register(program);
serverCmd.register(program);
channelCmd.register(program);
messageCmd.register(program);
fileCmd.register(program);
roleCmd.register(program);
dmCmd.register(program);
webhookCmd.register(program);
eventsCmd.register(program);
adminCmd.register(program);
agentCmd.register(program);
artifactCmd.register(program);
threadCmd.register(program);
readStateCmd.register(program);
devCmd.register(program);
doctorCmd.register(program);
statusCmd.register(program);
configCmd.register(program);
completionCmd.register(program);
schemaCmd.register(program);

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    const exitOverride = (err as { exitCode?: number }).exitCode;
    if (exitOverride === 0) {
      // Commander's --help / --version short circuit.
      return;
    }
    if (err instanceof CliError) {
      writeError(err);
      process.exitCode = err.exitCode;
      return;
    }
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
