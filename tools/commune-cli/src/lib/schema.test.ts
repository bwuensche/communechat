import { describe, it, expect } from "vitest";
import { Argument, Command, Option } from "commander";

import { buildSchema, walkProgram, setCommuneMeta } from "./schema";
import { buildFullProgram } from "../commands/_test-helpers";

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

  // -------------------------------------------------------------------------
  // Schema metadata: choices, streaming, resolvedFrom
  // These fields are surfaced to agents via `schema --json` so they don't have
  // to grep descriptions for enum values or the defaults-from-profile chain.
  // -------------------------------------------------------------------------

  it("surfaces commander .choices() on options into CommandOption.choices", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const leaf = program
      .command("create")
      .description("Create a thing")
      .addOption(
        new Option("--type <t>", "type of thing").choices(["html", "markdown"]),
      );
    setCommuneMeta(leaf, {
      summary: "Create a thing",
      examples: ["commune-cli create --type html"],
      exitCodes: [0, 2],
    });
    const entries = walkProgram(program);
    const typeOpt = entries[0]?.options.find((o) => o.name === "--type");
    expect(typeOpt?.choices).toEqual(["html", "markdown"]);
  });

  it("surfaces commander .choices() on positional args", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const leaf = program
      .command("completion")
      .description("Emit completion")
      .addArgument(
        new Argument("<shell>", "target shell").choices(["bash", "zsh"]),
      );
    setCommuneMeta(leaf, {
      summary: "Emit completion",
      examples: ["commune-cli completion bash"],
      exitCodes: [0],
    });
    const entries = walkProgram(program);
    const shellArg = entries[0]?.args.find((a) => a.name === "shell");
    expect(shellArg?.choices).toEqual(["bash", "zsh"]);
  });

  it("plumbs meta.streaming through to CommandSchemaEntry.streaming", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const leaf = program.command("list").description("List things (NDJSON)");
    setCommuneMeta(leaf, {
      summary: "List things",
      examples: ["commune-cli list"],
      exitCodes: [0],
      streaming: true,
    });
    const [entry] = walkProgram(program);
    expect(entry?.streaming).toBe(true);
  });

  it("omits streaming when the meta doesn't opt in (default is envelope)", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const leaf = program.command("get").description("Get a thing");
    setCommuneMeta(leaf, {
      summary: "Get a thing",
      examples: ["commune-cli get"],
      exitCodes: [0],
    });
    const [entry] = walkProgram(program);
    expect(entry?.streaming).toBeUndefined();
  });

  it("merges meta.optionResolvedFrom into matching CommandOption entries", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const leaf = program
      .command("send")
      .description("Send a message")
      .option("--channel-id <id>", "Target channel");
    setCommuneMeta(leaf, {
      summary: "Send a message",
      examples: ["commune-cli send --channel-id ch_x"],
      exitCodes: [0],
      optionResolvedFrom: {
        "--channel-id": [
          "flag",
          "env:COMMUNE_CHANNEL_ID",
          "profile:defaults.channelId",
        ],
      },
    });
    const [entry] = walkProgram(program);
    const channelOpt = entry?.options.find((o) => o.name === "--channel-id");
    expect(channelOpt?.resolvedFrom).toEqual([
      "flag",
      "env:COMMUNE_CHANNEL_ID",
      "profile:defaults.channelId",
    ]);
  });

  // -------------------------------------------------------------------------
  // Aggregate checks against the real program tree. These guard the specific
  // wiring sites called out in the P1 review so a future refactor can't
  // silently drop the metadata.
  // -------------------------------------------------------------------------

  it("real tree: artifact create exposes --type choices", () => {
    const entries = walkProgram(buildFullProgram());
    const create = entries.find((e) => e.name === "artifact create");
    const typeOpt = create?.options.find((o) => o.name === "--type");
    expect(typeOpt?.choices).toEqual([
      "html",
      "markdown",
      "json",
      "image",
      "text",
    ]);
  });

  it("real tree: webhook create exposes --type choices", () => {
    const entries = walkProgram(buildFullProgram());
    const create = entries.find((e) => e.name === "webhook create");
    const typeOpt = create?.options.find((o) => o.name === "--type");
    expect(typeOpt?.choices).toEqual([
      "generic",
      "alertmanager",
      "grafana",
      "github",
      "gitlab",
    ]);
  });

  it("real tree: completion <shell> exposes arg choices", () => {
    const entries = walkProgram(buildFullProgram());
    const completion = entries.find((e) => e.name === "completion");
    const shellArg = completion?.args.find((a) => a.name === "shell");
    expect(shellArg?.choices).toEqual(["bash", "zsh", "fish"]);
  });

  it("real tree: NDJSON-emitting commands declare streaming: true", () => {
    const entries = walkProgram(buildFullProgram());
    const byName = new Map(entries.map((e) => [e.name, e]));
    const streamers = [
      "token list",
      "message list",
      "dm list",
      "dm messages",
      "artifact list",
      "artifact versions",
      "thread messages",
      "webhook list",
      "webhook deliveries",
      "read-state unread",
      "events tail",
      "admin user list",
      "admin server list",
      "admin audit list",
    ];
    for (const name of streamers) {
      expect(
        byName.get(name)?.streaming,
        `${name} should declare streaming: true`,
      ).toBe(true);
    }
  });

  it("real tree: commands using --channel-id defaults carry resolvedFrom", () => {
    const entries = walkProgram(buildFullProgram());
    const messageList = entries.find((e) => e.name === "message list");
    const channelOpt = messageList?.options.find(
      (o) => o.name === "--channel-id",
    );
    expect(channelOpt?.resolvedFrom).toEqual([
      "flag",
      "env:COMMUNE_CHANNEL_ID",
      "profile:defaults.channelId",
    ]);
  });

  it("real tree: commands using --server-id defaults carry resolvedFrom", () => {
    const entries = walkProgram(buildFullProgram());
    const artifactList = entries.find((e) => e.name === "artifact list");
    const serverOpt = artifactList?.options.find(
      (o) => o.name === "--server-id",
    );
    expect(serverOpt?.resolvedFrom).toEqual([
      "flag",
      "env:COMMUNE_SERVER_ID",
      "profile:defaults.serverId",
    ]);
  });

  it("does not annotate options that aren't in optionResolvedFrom", () => {
    const program = new Command("commune-cli");
    program.description("root");
    const leaf = program
      .command("send")
      .description("Send a message")
      .option("--channel-id <id>", "Target channel")
      .option("--content <text>", "Message body");
    setCommuneMeta(leaf, {
      summary: "Send a message",
      examples: ["commune-cli send --channel-id ch_x --content hi"],
      exitCodes: [0],
      optionResolvedFrom: {
        "--channel-id": ["flag", "profile:defaults.channelId"],
      },
    });
    const [entry] = walkProgram(program);
    const contentOpt = entry?.options.find((o) => o.name === "--content");
    expect(contentOpt?.resolvedFrom).toBeUndefined();
  });
});
