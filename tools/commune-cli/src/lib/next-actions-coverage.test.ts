// Invariant I13 — `nextActions.command` must resolve to a real leaf command.
//
// When a CliError carries a structured `nextActions: CliNextAction[]` array,
// each entry's `command` string is a retry suggestion an agent may run
// verbatim. If a rename, removal, or typo leaves it pointing nowhere, the
// advice is worse than no advice — the agent will execute an E_USAGE and
// circle.
//
// This meta-test walks the full commander tree once via `buildSchema()` and
// asserts every `command` in `DEFAULT_NEXT_ACTIONS_BY_CODE` resolves to a
// real leaf. Per-site seeds are NOT enumerated automatically yet — they
// should be covered by the command's own unit tests. See the registry below
// for the currently-seeded per-site nextActions so the coverage is visible.

import { describe, expect, it } from "vitest";

import { DEFAULT_NEXT_ACTIONS_BY_CODE, type CliNextAction } from "./errors";
import { buildSchema } from "./schema";
import { buildFullProgram } from "../commands/_test-helpers";

// ---------------------------------------------------------------------------
// Registry of per-site nextActions (commands/files that throw CliError with
// an explicit `nextActions` array). Maintainers: when you add a per-site
// seed, add its command(s) here so this test covers it. See DESIGN §4 I13.
// ---------------------------------------------------------------------------

const PER_SITE_COMMANDS: string[] = [
  // lib/bootstrap.ts — missing dev-bootstrap token
  "commune-cli doctor",
  "commune-cli dev bootstrap",
  // commands/dev.ts — missing dev-bootstrap token (mirrors above)
  // (same strings, deduped)

  // commands/file.ts — resolveGetMode (both branches)
  "commune-cli file get",
  // commands/file.ts — file delete without --yes
  "commune-cli file delete",

  // commands/agent.ts — agent memory delete without --yes
  "commune-cli agent memory delete",
  // commands/artifact.ts — render missing mode (x2 options) + unlock/delete --yes
  "commune-cli artifact render",
  "commune-cli artifact unlock",
  "commune-cli artifact delete",
  // commands/thread.ts — delete-reply without --yes
  "commune-cli thread delete-reply",
  // commands/message.ts — message delete / unreact without --yes
  "commune-cli message delete",
  "commune-cli message unreact",
  // commands/token.ts — token revoke without --yes
  "commune-cli token revoke",
  // commands/webhook.ts — webhook rotate without --yes
  "commune-cli webhook rotate",
  // commands/dev.ts — dev reset without --yes
  "commune-cli dev reset",
  // commands/binding.ts — agent bind delete without --yes (F065)
  "commune-cli agent bind delete",
  // commands/category.ts — category delete without --yes (F065)
  "commune-cli category delete",
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function collectLeafCommands(): Set<string> {
  const program = buildFullProgram();
  const schema = buildSchema(program, "test");
  return new Set(schema.commands.map((c) => c.name));
}

/**
 * Strip the leading `commune-cli` prefix (a command suggestion may or may
 * not include it depending on how the agent reads the envelope). Yields
 * the leaf-command form matching `CommandSchemaEntry.name` (e.g.
 * "auth login", "dev bootstrap", "file get").
 *
 * A bare "commune-cli" (no subcommand) means "re-run the same command with
 * different flags" — valid as a retry target even though it's not in the
 * schema walker; tolerated here as a well-known sentinel.
 */
function normalizeCommand(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "commune-cli") return "commune-cli";
  const withoutPrefix = trimmed.startsWith("commune-cli ")
    ? trimmed.slice("commune-cli ".length)
    : trimmed;
  return withoutPrefix.trim();
}

function assertCommandReachable(
  action: CliNextAction,
  leaves: Set<string>,
  origin: string,
): void {
  const normalized = normalizeCommand(action.command);
  if (normalized === "commune-cli") {
    // Bare binary — retry-with-different-flags sentinel. No leaf to resolve.
    return;
  }
  expect(
    leaves.has(normalized),
    `nextAction.command "${action.command}" (from ${origin}) does not resolve to a real leaf command. Did it get renamed? Update the seed or the default.`,
  ).toBe(true);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("nextActions command reachability (I13)", () => {
  const leaves = collectLeafCommands();

  it("covers every entry in DEFAULT_NEXT_ACTIONS_BY_CODE", () => {
    for (const [code, actions] of Object.entries(
      DEFAULT_NEXT_ACTIONS_BY_CODE,
    )) {
      if (!actions) continue;
      for (const action of actions) {
        assertCommandReachable(
          action,
          leaves,
          `DEFAULT_NEXT_ACTIONS_BY_CODE[${code}]`,
        );
      }
    }
  });

  it("covers every per-site registry entry", () => {
    for (const command of PER_SITE_COMMANDS) {
      const normalized = normalizeCommand(command);
      expect(
        leaves.has(normalized),
        `Per-site nextAction registry command "${command}" does not resolve to a real leaf command.`,
      ).toBe(true);
    }
  });

  it("negative case: a made-up command name fails the reachability check", () => {
    const bogus: CliNextAction = {
      command: "commune-cli definitely-not-a-real-command",
    };
    expect(() => {
      assertCommandReachable(bogus, leaves, "negative-test");
    }).toThrow();
  });
});
