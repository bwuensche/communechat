import { describe, it, expect } from "vitest";
import { Command } from "commander";

import {
  collectCompletionData,
  generateBash,
  generateZsh,
  generateFish,
  generateCompletion,
  SUPPORTED_SHELLS,
} from "./completion";

// ---------------------------------------------------------------------------
// Build a small command tree for testing (mirrors the real shape but smaller).
// ---------------------------------------------------------------------------

function buildMiniProgram(): Command {
  const program = new Command("commune-cli");
  program
    .option("--json", "Force JSON output")
    .option("--quiet", "Suppress progress");

  // Intermediate with leaves
  const auth = program.command("auth").description("Authentication commands");
  auth
    .command("login")
    .description("Log in to the gateway")
    .option("--email <email>", "Email address")
    .option("--password <password>", "Password");
  auth.command("logout").description("Log out and clear stored credentials");

  // Nested intermediate (3 levels deep)
  const admin = program.command("admin").description("Admin commands");
  const adminUser = admin.command("user").description("User management");
  adminUser
    .command("list")
    .description("List all users")
    .option("--limit <n>", "Max results");
  adminUser.command("get").description("Get a user by ID");

  // Direct leaf at top level
  program
    .command("doctor")
    .description("Run diagnostic checks")
    .option("--verbose", "Extra detail");

  return program;
}

// ---------------------------------------------------------------------------
// collectCompletionData
// ---------------------------------------------------------------------------

describe("collectCompletionData", () => {
  const data = collectCompletionData(buildMiniProgram());

  it("collects top-level subcommand names", () => {
    const top = data.subcommands.get("");
    expect(top).toEqual(["auth", "admin", "doctor"]);
  });

  it("collects second-level subcommand names", () => {
    expect(data.subcommands.get("auth")).toEqual(["login", "logout"]);
  });

  it("collects third-level subcommand names", () => {
    expect(data.subcommands.get("admin")).toEqual(["user"]);
    expect(data.subcommands.get("admin user")).toEqual(["list", "get"]);
  });

  it("collects global options from root", () => {
    const flags = data.globalOptions.map((o) => o.flag);
    expect(flags).toContain("--json");
    expect(flags).toContain("--quiet");
  });

  it("collects leaf command options", () => {
    const loginOpts = data.commandOptions.get("auth login");
    expect(loginOpts).toBeDefined();
    const flags = loginOpts!.map((o) => o.flag);
    expect(flags).toContain("--email");
    expect(flags).toContain("--password");
  });

  it("collects nested leaf options", () => {
    const listOpts = data.commandOptions.get("admin user list");
    expect(listOpts).toBeDefined();
    expect(listOpts!.map((o) => o.flag)).toContain("--limit");
  });

  it("collects descriptions", () => {
    expect(data.descriptions.get("auth")).toBe("Authentication commands");
    expect(data.descriptions.get("doctor")).toBe("Run diagnostic checks");
    expect(data.descriptions.get("admin user")).toBe("User management");
  });
});

// ---------------------------------------------------------------------------
// Bash generator
// ---------------------------------------------------------------------------

describe("generateBash", () => {
  const data = collectCompletionData(buildMiniProgram());
  const script = generateBash(data);

  it("outputs a valid bash function", () => {
    expect(script).toContain("_commune_cli()");
    expect(script).toContain("complete -o default -F _commune_cli commune-cli");
  });

  it("includes top-level command names", () => {
    expect(script).toContain("auth");
    expect(script).toContain("admin");
    expect(script).toContain("doctor");
  });

  it("includes subcommand cases", () => {
    expect(script).toContain('"auth") COMPREPLY=');
    expect(script).toContain("login");
    expect(script).toContain("logout");
  });

  it("includes nested subcommand cases", () => {
    expect(script).toContain('"admin user") COMPREPLY=');
    expect(script).toContain("list");
  });

  it("includes option completion for leaf commands", () => {
    expect(script).toContain('"auth login") cmd_opts=');
    expect(script).toContain("--email");
  });

  it("includes global options in option completion", () => {
    expect(script).toContain("--json");
    expect(script).toContain("--quiet");
  });

  it("contains install instructions", () => {
    expect(script).toContain("eval");
    expect(script).toContain("commune-cli completion bash");
  });
});

// ---------------------------------------------------------------------------
// Zsh generator
// ---------------------------------------------------------------------------

describe("generateZsh", () => {
  const data = collectCompletionData(buildMiniProgram());
  const script = generateZsh(data);

  it("outputs a compdef header", () => {
    expect(script).toContain("#compdef commune-cli");
  });

  it("defines the completion function", () => {
    expect(script).toContain("_commune_cli()");
    expect(script).toContain('_commune_cli "$@"');
  });

  it("includes top-level command descriptions", () => {
    expect(script).toContain("auth");
    expect(script).toContain("Authentication commands");
  });

  it("includes global options", () => {
    expect(script).toContain("--json");
    expect(script).toContain("--quiet");
  });

  it("generates recursive sub-functions for intermediate commands", () => {
    expect(script).toContain("_commune_cli_auth()");
    expect(script).toContain("_commune_cli_admin()");
    expect(script).toContain("_commune_cli_admin_user()");
  });

  it("includes subcommand names in sub-functions", () => {
    expect(script).toContain("login");
    expect(script).toContain("logout");
  });

  it("dispatches to sub-functions for nested commands", () => {
    // Root dispatches to _commune_cli_auth and _commune_cli_admin
    expect(script).toContain("auth) _commune_cli_auth ;;");
    expect(script).toContain("admin) _commune_cli_admin ;;");
    // admin dispatches to _commune_cli_admin_user
    expect(script).toContain("user) _commune_cli_admin_user ;;");
  });
});

// ---------------------------------------------------------------------------
// Fish generator
// ---------------------------------------------------------------------------

describe("generateFish", () => {
  const data = collectCompletionData(buildMiniProgram());
  const script = generateFish(data);

  it("disables file completions", () => {
    expect(script).toContain("complete -c commune-cli -f");
  });

  it("defines helper functions", () => {
    expect(script).toContain("function __commune_cli_needs_command");
    expect(script).toContain("function __commune_cli_using");
  });

  it("includes global options", () => {
    expect(script).toContain("complete -c commune-cli -l json");
    expect(script).toContain("complete -c commune-cli -l quiet");
  });

  it("includes top-level subcommands with condition", () => {
    expect(script).toContain('__commune_cli_needs_command" -a auth');
  });

  it("includes nested subcommands with condition", () => {
    expect(script).toContain('__commune_cli_using auth" -a login');
    expect(script).toContain('__commune_cli_using admin user" -a list');
  });

  it("includes leaf-command options", () => {
    expect(script).toContain('__commune_cli_using auth login" -l email');
  });

  it("includes descriptions", () => {
    expect(script).toContain("Authentication commands");
    expect(script).toContain("Run diagnostic checks");
  });
});

// ---------------------------------------------------------------------------
// generateCompletion (high-level API)
// ---------------------------------------------------------------------------

describe("generateCompletion", () => {
  const program = buildMiniProgram();

  it("generates bash completion", () => {
    const script = generateCompletion("bash", program);
    expect(script).toContain("_commune_cli()");
  });

  it("generates zsh completion", () => {
    const script = generateCompletion("zsh", program);
    expect(script).toContain("#compdef commune-cli");
  });

  it("generates fish completion", () => {
    const script = generateCompletion("fish", program);
    expect(script).toContain("complete -c commune-cli");
  });
});

// ---------------------------------------------------------------------------
// SUPPORTED_SHELLS constant
// ---------------------------------------------------------------------------

describe("SUPPORTED_SHELLS", () => {
  it("lists bash, zsh, fish", () => {
    expect(SUPPORTED_SHELLS).toEqual(["bash", "zsh", "fish"]);
  });
});
