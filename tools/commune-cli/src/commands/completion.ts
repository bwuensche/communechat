// `commune-cli completion <shell>` — generate shell completion scripts.
//
// Outputs a shell script to stdout that the user can source or eval:
//
//   eval "$(commune-cli completion bash)"
//   commune-cli completion fish > ~/.config/fish/completions/commune-cli.fish
//
// The output is raw text (not a JSON envelope) — this is a deliberate
// exception to I11 because shell completion scripts must be source-able.
// No HTTP calls, no profile reads. Local-only.

import { Argument, type Command } from "commander";
import { withMeta } from "./_helpers";
import { CliError } from "../lib/errors";
import { writeRaw } from "../lib/output";
import {
  generateCompletion,
  SUPPORTED_SHELLS,
  type ShellName,
} from "../lib/completion";

// ---------------------------------------------------------------------------
// Handler (exported for unit tests).
// ---------------------------------------------------------------------------

export function runCompletion(shell: string, root: Command): void {
  if (!SUPPORTED_SHELLS.includes(shell as ShellName)) {
    throw new CliError({
      code: "E_USAGE",
      message: `Unknown shell "${shell}". Supported: ${SUPPORTED_SHELLS.join(", ")}`,
      hint: "Run `commune-cli completion bash`, `zsh`, or `fish`.",
    });
  }
  const script = generateCompletion(shell as ShellName, root);
  writeRaw(script);
}

// ---------------------------------------------------------------------------
// Commander wiring.
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const cmd = program
    .command("completion")
    .description("Generate shell completion scripts for bash, zsh, or fish")
    .addArgument(
      new Argument("<shell>", "Shell to generate completions for").choices([
        ...SUPPORTED_SHELLS,
      ]),
    )
    .action((shell: string, _opts: unknown, command: Command) => {
      // Walk from the root program, not the completion subcommand.
      let root: Command = command;
      while (root.parent) root = root.parent;
      runCompletion(shell, root);
    });

  withMeta(cmd, {
    summary: "Generate shell completion scripts for bash, zsh, or fish",
    examples: [
      'eval "$(commune-cli completion bash)"',
      "commune-cli completion zsh > ~/.zfunc/_commune-cli",
      "commune-cli completion fish | source",
    ],
    exitCodes: [0, 2],
  });
}
