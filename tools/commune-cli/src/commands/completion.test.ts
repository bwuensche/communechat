import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";

import { runCompletion } from "./completion";

// ---------------------------------------------------------------------------
// Build a minimal program tree (we only need structure, not real handlers).
// ---------------------------------------------------------------------------

function buildMiniProgram(): Command {
  const program = new Command("commune-cli");
  program.option("--json", "Force JSON output");
  program.command("status").description("Gateway health check");
  return program;
}

describe("runCompletion", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
  });

  it("outputs bash completion script for 'bash'", () => {
    const program = buildMiniProgram();
    runCompletion("bash", program);
    const output = stdoutSpy.mock.calls.map((c: unknown[]) => c[0]).join("");
    expect(output).toContain("_commune_cli()");
    expect(output).toContain("complete -o default -F _commune_cli commune-cli");
  });

  it("outputs zsh completion script for 'zsh'", () => {
    const program = buildMiniProgram();
    runCompletion("zsh", program);
    const output = stdoutSpy.mock.calls.map((c: unknown[]) => c[0]).join("");
    expect(output).toContain("#compdef commune-cli");
  });

  it("outputs fish completion script for 'fish'", () => {
    const program = buildMiniProgram();
    runCompletion("fish", program);
    const output = stdoutSpy.mock.calls.map((c: unknown[]) => c[0]).join("");
    expect(output).toContain("complete -c commune-cli");
  });

  it("throws E_USAGE for an unknown shell", () => {
    const program = buildMiniProgram();
    expect(() => runCompletion("powershell", program)).toThrow(
      /Unknown shell "powershell"/,
    );
  });

  it("E_USAGE error lists supported shells in the message", () => {
    const program = buildMiniProgram();
    try {
      runCompletion("nushell", program);
      expect.fail("should have thrown");
    } catch (err) {
      expect((err as Error).message).toContain("bash");
      expect((err as Error).message).toContain("zsh");
      expect((err as Error).message).toContain("fish");
    }
  });
});
