import { describe, it, expect } from "vitest";
import { Command } from "commander";

import { buildSchema, walkProgram, setCommuneMeta } from "./schema";

function buildTestProgram(): Command {
  const program = new Command("commune-cli");
  program.description("Test root");

  const msg = program.command("message").description("message ops");
  setCommuneMeta(msg, {
    summary: "message ops",
    examples: ["commune-cli message send …"],
    exitCodes: [0, 1],
  });

  const send = msg
    .command("send")
    .description("Post a message to a channel")
    .requiredOption("--channel-id <id>", "Target channel")
    .requiredOption("--content <text>", "Message body");
  setCommuneMeta(send, {
    summary: "Post a message to a channel",
    examples: ["commune-cli message send --channel-id ch_1 --content hi"],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  return program;
}

describe("schema walker", () => {
  it("walks a well-formed program and collects leaf commands", () => {
    const program = buildTestProgram();
    const entries = walkProgram(program);
    expect(entries.length).toBe(1);
    const send = entries[0]!;
    expect(send.name).toBe("message send");
    expect(send.summary).toBe("Post a message to a channel");
    expect(send.options.map((o) => o.name)).toEqual([
      "--channel-id",
      "--content",
    ]);
    expect(send.examples.length).toBeGreaterThanOrEqual(1);
  });

  it("buildSchema produces the CliSchema envelope", () => {
    const program = buildTestProgram();
    const schema = buildSchema(program, "0.0.1");
    expect(schema.version).toBe("0.0.1");
    expect(schema.commands.length).toBe(1);
  });

  it("exposes the envelope shape on buildSchema output", () => {
    const program = buildTestProgram();
    const schema = buildSchema(program, "0.0.1");
    expect(schema.envelope).toBeDefined();
    expect(schema.envelope.failure.error.fields).toContain("nextActions?");
    expect(schema.envelope.failure.error.fields).toContain("hint?");
    expect(schema.envelope.success.fields).toContain("data");
    expect(schema.envelope.nextAction.fields).toEqual([
      "command",
      "args?",
      "docsRef?",
    ]);
  });

  it("throws when a leaf command has no examples", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const parent = program.command("missing").description("no meta anywhere");
    parent.command("leaf").description("leaf description");
    // No setCommuneMeta on the leaf — walker must complain.
    expect(() => walkProgram(program)).toThrow(/examples/);
  });

  it("throws when a leaf command has no description", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const parent = program.command("parent").description("parent desc");
    const child = parent.command("child");
    setCommuneMeta(child, {
      summary: "x",
      examples: ["x"],
      exitCodes: [0],
    });
    expect(() => walkProgram(program)).toThrow(/description/);
  });
});
