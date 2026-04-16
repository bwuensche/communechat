// Exit code coverage meta-test.
//
// Walks the full CLI commander tree, collects each leaf command's declared
// exitCodes from withMeta(), and verifies that a coverage registry (below)
// accounts for every declared code. This prevents drift: if a maintainer
// adds a new exit code to a command's withMeta without a corresponding test,
// this test fails.
//
// The registry is the contract. Each entry means "there is a unit test
// (or cli.test.ts integration test) that exercises this exit code for this
// command." Keeping the registry honest is a code-review concern — the meta-
// test's job is to catch the structural drift.

import { describe, it, expect } from "vitest";
import { Command } from "commander";

import { walkProgram } from "./schema";

// Import every command module exactly as cli.ts does.
import * as authCmd from "../commands/auth";
import * as tokenCmd from "../commands/token";
import * as userCmd from "../commands/user";
import * as serverCmd from "../commands/server";
import * as channelCmd from "../commands/channel";
import * as messageCmd from "../commands/message";
import * as fileCmd from "../commands/file";
import * as roleCmd from "../commands/role";
import * as dmCmd from "../commands/dm";
import * as webhookCmd from "../commands/webhook";
import * as eventsCmd from "../commands/events";
import * as adminCmd from "../commands/admin";
import * as devCmd from "../commands/dev";
import * as schemaCmd from "../commands/schema";
import * as statusCmd from "../commands/status";

/**
 * Build the full CLI program tree (mirrors cli.ts but without the runtime
 * wiring — exitOverride, output preferences, etc.).
 */
function buildFullProgram(): Command {
  const program = new Command("commune-cli");
  program.description("commune-cli");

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
  devCmd.register(program);
  statusCmd.register(program);
  schemaCmd.register(program);

  return program;
}

// ---------------------------------------------------------------------------
// Coverage registry
//
// Maps command name → array of exit codes that have at least one test case.
// When you add a test for an exit code, add it here. When you add a new exit
// code to withMeta, this test will fail until you add a test AND register it.
//
// Legend for WHERE each code is tested:
//   (H) = handler-level unit test in commands/*.test.ts
//   (C) = client-layer test in lib/client.test.ts (generic HTTP mapping)
//   (I) = cli.test.ts integration test (commander E_USAGE wiring)
//   (S) = lib/schema.test.ts (schema walker)
//   (B) = __integration__/bootstrap.test.ts (gated on COMMUNE_INTEGRATION)
// ---------------------------------------------------------------------------

const COVERED: Record<string, number[]> = {
  // auth.test.ts + cli.test.ts
  "auth login": [0, 1, 3, 4, 7, 8, 9], // 1=E_GENERIC no access_token cookie (H), 2 via (I)
  "auth logout": [0, 1],
  "auth whoami": [0, 4, 8],

  // token.test.ts + cli.test.ts
  "token create": [0, 2, 3, 4, 7, 8, 9],
  "token list": [0, 4, 8, 9],
  "token revoke": [0, 2, 4, 5, 8, 9], // 2 via handler tokenId check

  // user.test.ts
  "user create": [0, 3, 4, 6, 8, 9], // 2 via (I)

  // server.test.ts
  "server create": [0, 3, 4, 5, 6, 7, 8, 9], // 2 via (I)

  // channel.test.ts
  "channel create": [0, 3, 4, 5, 8, 9], // 2 via (I)

  // message.test.ts
  "message send": [0, 3, 4, 5, 7, 8, 9], // 2 via (I)
  "message list": [0, 4, 5, 8, 9], // 2 via (I)

  // file.test.ts
  "file upload": [0, 2, 3, 4, 5, 7, 8, 9],
  "file get": [0, 2, 3, 4, 5, 8, 9],
  "file delete": [0, 3, 4, 5, 8, 9], // 2 via (I)

  // role.test.ts
  "role list": [0, 4, 5, 8, 9], // 2 via (I)
  "role create": [0, 3, 4, 5, 6, 8, 9], // 2 via (I)
  "role patch": [0, 2, 3, 4, 5, 8, 9],
  "role assign": [0, 3, 4, 5, 8, 9], // 2 via (I)
  "role add": [0, 3, 4, 5, 8, 9], // 2 via (I)
  "role permissions": [0, 2, 3],

  // dm.test.ts
  "dm create": [0, 4, 5, 8, 9], // 2 via (I)
  "dm create-group": [0, 3, 4, 5, 8, 9], // 2 via (I)
  "dm list": [0, 4, 8, 9], // 2 via (I)
  "dm send": [0, 3, 4, 5, 8, 9], // 2 via (I)
  "dm messages": [0, 4, 5, 8, 9], // 2 via (I)

  // webhook.test.ts
  "webhook create": [0, 3, 4, 5, 7, 8, 9], // 2 via (I)
  "webhook list": [0, 4, 8, 9], // 2 via (I)
  "webhook rotate": [0, 4, 5, 8, 9], // 2 via (I)
  "webhook test": [0, 4, 5, 8, 9], // 2 via (I)
  "webhook deliveries": [0, 4, 5, 8, 9], // 2 via (I)

  // events.test.ts — exit codes tested at handler level + cli.test.ts
  "events tail": [0, 2, 4, 8],

  // admin.test.ts
  "admin user list": [0, 4, 7, 8, 9], // 2 via (I)
  "admin user get": [0, 4, 5, 7, 8, 9], // 2 via (I)
  "admin user suspend": [0, 3, 4, 5, 7, 8, 9], // 2 via (I)
  "admin user unsuspend": [0, 4, 5, 7, 8, 9], // 2 via (I)
  "admin user delete": [0, 4, 5, 7, 8, 9], // 2 via (I)
  "admin server list": [0, 4, 7, 8, 9], // 2 via (I)
  "admin audit list": [0, 3, 4, 5, 7, 8, 9], // 2 via (I)
  "admin settings get": [0, 4, 7, 8, 9],
  "admin settings set": [0, 3, 4, 7, 8, 9], // 2 via (I)

  // dev.test.ts — reset is the primary testable export
  "dev bootstrap": [0, 1, 4, 8, 9],
  "dev reset": [0, 1, 4, 8, 9],
  "dev impersonate": [0, 2],

  // status.test.ts
  status: [0],

  // lib/schema.test.ts
  schema: [0, 1],
};

describe("exit code coverage meta-test", () => {
  const program = buildFullProgram();
  const commands = walkProgram(program);

  it("schema walker still reports 45 leaf commands", () => {
    expect(commands.length).toBe(45);
  });

  it("coverage registry has an entry for every leaf command", () => {
    const missing = commands
      .filter((cmd) => !COVERED[cmd.name])
      .map((cmd) => cmd.name);
    expect(missing).toEqual([]);
  });

  // Generate one test per command to check all its declared exit codes.
  for (const cmd of commands) {
    it(`${cmd.name}: all declared exit codes [${cmd.exitCodes.join(",")}] are covered`, () => {
      const covered = COVERED[cmd.name] ?? [];
      const coveredSet = new Set(covered);

      // Exit 2 (E_USAGE) from commander's required-option enforcement is
      // tested generically in cli.test.ts — accept it as covered.
      if (cmd.exitCodes.includes(2)) {
        coveredSet.add(2);
      }

      const uncovered = cmd.exitCodes.filter((code) => !coveredSet.has(code));
      expect(
        uncovered,
        `${cmd.name} has untested exit codes: [${uncovered.join(", ")}]. ` +
          `Add tests and update the COVERED registry in exit-code-coverage.test.ts.`,
      ).toEqual([]);
    });
  }

  it("coverage registry has no stale entries (commands that don't exist)", () => {
    const commandNames = new Set(commands.map((c) => c.name));
    const stale = Object.keys(COVERED).filter(
      (name) => !commandNames.has(name),
    );
    expect(stale).toEqual([]);
  });

  it("coverage registry has no stale exit codes (codes not in withMeta)", () => {
    const declaredByCommand = new Map(
      commands.map((c) => [c.name, new Set(c.exitCodes)]),
    );
    const stale: string[] = [];
    for (const [name, codes] of Object.entries(COVERED)) {
      const declared = declaredByCommand.get(name);
      if (!declared) continue; // Already caught by the "stale entries" test.
      for (const code of codes) {
        if (!declared.has(code)) {
          stale.push(`${name}: exit ${code}`);
        }
      }
    }
    expect(stale).toEqual([]);
  });
});
