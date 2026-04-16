// Integration-style tests for the top-level CLI wiring in `cli.ts`.
//
// Everything else in the CLI is unit-tested at the pure-function level with a
// mock fetch. But `cli.ts` owns the commander/error bridge: `exitOverride`,
// `configureOutput`, and the `main()` catch block. Those are impossible to
// cover without actually running the binary because they only fire when
// commander parses real argv and throws.
//
// This file spawns `tsx src/cli.ts <args>` in a subprocess, captures exit
// code + stdout, and asserts the envelope shape. The tests that run HTTP
// requests would need a live gateway and belong in `__integration__/` —
// here we only cover usage errors, which are pure CLI concerns.

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");
const CLI_ENTRY = path.resolve(TEST_DIR, "./cli.ts");

interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): CliResult {
  const result = spawnSync(
    "pnpm",
    ["exec", "tsx", CLI_ENTRY, "--json", ...args],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      // Strip any dev-bootstrap inheritance so tests are hermetic — we want
      // pure usage-error behavior, not accidental auth success.
      env: {
        ...process.env,
        COMMUNE_TOKEN: "",
        COMMUNE_DEV_BOOTSTRAP_TOKEN: "",
      },
    },
  );
  return {
    exitCode: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function parseEnvelope(stdout: string): {
  ok: boolean;
  error?: { code: string; message: string; hint?: string };
  data?: unknown;
} {
  // The CLI may emit multiple NDJSON lines for streaming commands, but usage
  // errors always produce a single envelope. Take the last non-empty line
  // that parses as JSON — defensive against any stray output.
  const lines = stdout.split("\n").filter((l) => l.trim().length > 0);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines[i] as string);
    } catch {
      // Not JSON; keep looking.
    }
  }
  throw new Error(`No JSON envelope found in stdout: ${stdout}`);
}

// ---------------------------------------------------------------------------
// Exit code mapping for commander usage errors (I6 compliance)
// ---------------------------------------------------------------------------

describe("cli.ts — commander exit-code mapping", () => {
  it("maps missing required option → E_USAGE (exit 2) with a clean envelope", () => {
    // `auth login` still uses `.requiredOption` for --email and --password,
    // so this path is hermetic regardless of profile state. (Commands that
    // now resolve --server-id / --channel-id from the profile's `defaults`
    // block can't trigger commander-level E_USAGE when the profile is
    // populated.)
    const result = runCli(["auth", "login"]);
    expect(result.exitCode).toBe(2);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.ok).toBe(false);
    expect(envelope.error?.code).toBe("E_USAGE");
    expect(envelope.error?.message).toContain("--email");
    // Commander's "error: " prefix must not leak into the envelope text.
    expect(envelope.error?.message).not.toMatch(/^error:/i);
  });

  it("maps unknown subcommand → E_USAGE (exit 2)", () => {
    const result = runCli(["notacommand"]);
    expect(result.exitCode).toBe(2);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.ok).toBe(false);
    expect(envelope.error?.code).toBe("E_USAGE");
    expect(envelope.error?.message).toContain("notacommand");
  });

  it("maps unknown option on a valid command → E_USAGE (exit 2)", () => {
    // `status` takes no required options, so the only way to fail is an
    // unknown flag. This isolates the "unknown option" path from the
    // "missing required option" path covered above.
    const result = runCli(["status", "--bogus", "foo"]);
    expect(result.exitCode).toBe(2);
    const envelope = parseEnvelope(result.stdout);
    expect(envelope.ok).toBe(false);
    expect(envelope.error?.code).toBe("E_USAGE");
    expect(envelope.error?.message).toContain("--bogus");
  });

  it("--help still short-circuits to exit 0", () => {
    const result = runCli(["--help"]);
    expect(result.exitCode).toBe(0);
    // Help text goes to stdout via commander's default writer — that's fine,
    // help is a human-readable special case (not an envelope).
    expect(result.stdout).toContain("Usage: commune-cli");
  });

  it("--version still short-circuits to exit 0", () => {
    const result = runCli(["--version"]);
    expect(result.exitCode).toBe(0);
    // Version string is a bare number, not an envelope.
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("subcommand --help still short-circuits to exit 0", () => {
    const result = runCli(["role", "--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("role");
  });

  it("suppresses commander's default stderr error print (no duplicate output)", () => {
    // Without `configureOutput({outputError: ...})`, commander writes an
    // "error: …" line to stderr BEFORE the exit override throws, resulting
    // in the user seeing the error twice (plain on stderr + envelope on
    // stdout). Assert stderr is empty for usage errors.
    const result = runCli(["auth", "login"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toBe("");
  });
});
