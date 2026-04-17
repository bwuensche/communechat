// Schema walker — the forcing function for the CLI.
//
// Every command added to commune-cli must be walkable by this module. That
// means every command MUST:
//   - Have a description (commander's `description()`).
//   - Have at least one example, attached via `.addHelpText("after", ...)`
//     or via the `CommuneCommandMeta` sidecar object attached to the command
//     (see the `setCommuneMeta` helper below).
//   - Have a summary, either via the command description's first line OR via
//     the `summary` field on the meta sidecar.
//
// The walker throws at build time (the first time `schema` runs) if any of
// these invariants are violated. This is deliberate — it's far cheaper to
// fail loudly when a command is added than to ship a CLI with holes in the
// machine-readable catalog.

import type { Command } from "commander";

export interface CommandOption {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  default?: unknown;
  /**
   * Enumerated values when the option was declared with `.choices([...])`
   * on a commander `Option`. Agents branch on this instead of parsing
   * "one of a|b|c" out of the description.
   */
  choices?: string[];
  /**
   * Ordered resolution chain for defaults-from-profile flags, e.g.
   * `["flag", "env:COMMUNE_CHANNEL_ID", "profile:defaults.channelId"]`.
   * Highest precedence first; absence of the flag triggers the next tier.
   * Plumbed through `CommuneCommandMeta.optionResolvedFrom` because
   * commander doesn't carry the concept natively.
   */
  resolvedFrom?: string[];
}

export interface CommandArg {
  name: string;
  required: boolean;
  description?: string;
  variadic: boolean;
  /** Enumerated values when declared with `.choices([...])` on an Argument. */
  choices?: string[];
}

export interface CommandSchemaEntry {
  name: string;
  summary: string;
  description: string;
  args: CommandArg[];
  options: CommandOption[];
  exitCodes: number[];
  examples: string[];
  /**
   * True for commands whose primary stdout is an NDJSON stream
   * (`writeStream` / `writeAsyncStream`) rather than a single envelope.
   * Lets agents pre-select `jq -c` / line-based consumers without
   * re-reading docs (DESIGN §P1, §P3).
   */
  streaming?: boolean;
}

/**
 * Describes the envelope shape that commune-cli emits on stdout for every
 * command. Exposed in the schema catalog so agents can discover new optional
 * fields (like `error.nextActions`) without re-reading docs (DESIGN P1 / I11).
 *
 * Keys marked with trailing `?` are optional on the wire. `error.nextActions`
 * is an array of `nextAction` objects (see `envelope.nextAction`) — agents
 * parse it to get structured retry targets instead of the prose `hint`.
 */
export interface EnvelopeSchema {
  success: { fields: string[] };
  failure: {
    fields: string[];
    error: { fields: string[] };
  };
  stream: {
    item: { fields: string[] };
    done: { fields: string[] };
  };
  nextAction: { fields: string[] };
}

export const ENVELOPE_SCHEMA: EnvelopeSchema = {
  success: {
    fields: ["ok", "data", "requestId?", "warnings"],
  },
  failure: {
    fields: ["ok", "error", "requestId?"],
    error: {
      fields: ["code", "message", "hint?", "docs?", "nextActions?"],
    },
  },
  stream: {
    item: { fields: ["ok", "seq", "data", "requestId?"] },
    done: { fields: ["ok", "done", "seq", "count", "requestId?"] },
  },
  nextAction: {
    fields: ["command", "args?", "docsRef?"],
  },
};

export interface CliSchema {
  version: string;
  envelope: EnvelopeSchema;
  commands: CommandSchemaEntry[];
}

/**
 * Sidecar metadata attached to a commander command. Commands use
 * `setCommuneMeta(cmd, { summary, examples, exitCodes })` during registration;
 * the walker reads it back out here. We store it on a symbol so commander
 * never sees the field.
 */
const META_KEY = Symbol.for("commune-cli.meta");

export interface CommuneCommandMeta {
  summary: string;
  examples: string[];
  exitCodes: number[];
  /** See `CommandSchemaEntry.streaming`. */
  streaming?: boolean;
  /**
   * Per-option resolution chain, keyed by long-flag name (matches
   * `optionName()`, e.g. `"--channel-id"`). The walker merges this into
   * the emitted `CommandOption.resolvedFrom`. See `CommandOption.resolvedFrom`.
   */
  optionResolvedFrom?: Record<string, readonly string[]>;
}

export function setCommuneMeta(cmd: Command, meta: CommuneCommandMeta): void {
  (cmd as unknown as Record<symbol, CommuneCommandMeta>)[META_KEY] = meta;
}

export function getCommuneMeta(cmd: Command): CommuneCommandMeta | undefined {
  return (cmd as unknown as Record<symbol, CommuneCommandMeta | undefined>)[
    META_KEY
  ];
}

// Commander's typed option/argument shapes are internal — we use a loose
// structural type rather than reach into `@types/commander`.
export interface CommanderOption {
  flags: string;
  description?: string;
  required?: boolean;
  optional?: boolean;
  mandatory?: boolean;
  negate?: boolean;
  defaultValue?: unknown;
  argChoices?: string[];
}

interface CommanderArg {
  _name?: string;
  name?: () => string;
  required?: boolean;
  variadic?: boolean;
  description?: string;
  argChoices?: string[];
}

function optionType(opt: CommanderOption): string {
  // Boolean flags (no parameter) have no placeholder.
  if (!/</.test(opt.flags) && !/\[/.test(opt.flags)) return "boolean";
  // <value> → required string, [value] → optional.
  if (/<[^>]+>/.test(opt.flags)) return "string";
  return "string";
}

export function optionName(flags: string): string {
  // "--channel-id <id>" → "--channel-id"
  const parts = flags.split(/[\s,]+/).filter((p) => p.startsWith("--"));
  return parts[0] ?? flags;
}

function extractArgs(cmd: Command): CommandArg[] {
  // commander exposes args on `cmd.registeredArguments` in v12+ and on
  // `cmd._args` on older versions. Handle both.
  const raw = ((cmd as unknown as { registeredArguments?: CommanderArg[] })
    .registeredArguments ??
    (cmd as unknown as { _args?: CommanderArg[] })._args ??
    []) as CommanderArg[];

  return raw.map((a) => ({
    name:
      typeof a.name === "function"
        ? a.name()
        : (a._name ?? (a as { name?: string }).name ?? "arg"),
    required: Boolean(a.required),
    variadic: Boolean(a.variadic),
    ...(a.description ? { description: a.description } : {}),
    ...(a.argChoices && a.argChoices.length > 0
      ? { choices: [...a.argChoices] }
      : {}),
  }));
}

function extractOptions(
  cmd: Command,
  optionResolvedFrom: Record<string, readonly string[]> | undefined,
): CommandOption[] {
  const raw = (cmd as unknown as { options?: CommanderOption[] }).options ?? [];
  return raw.map((o) => {
    const name = optionName(o.flags);
    const resolvedFrom = optionResolvedFrom?.[name];
    return {
      name,
      type: optionType(o),
      // commander's `o.required` means "the flag's value is required when the
      // flag is used" (i.e. `--foo <val>` not `--foo [val]`). `o.mandatory` is
      // the one set by `.requiredOption(...)` meaning "the caller MUST supply
      // this flag". For the agent-facing schema, "required" means the latter.
      required: Boolean(o.mandatory),
      ...(o.description ? { description: o.description } : {}),
      ...(o.defaultValue !== undefined ? { default: o.defaultValue } : {}),
      ...(o.argChoices && o.argChoices.length > 0
        ? { choices: [...o.argChoices] }
        : {}),
      ...(resolvedFrom && resolvedFrom.length > 0
        ? { resolvedFrom: [...resolvedFrom] }
        : {}),
    };
  });
}

function extractName(cmd: Command, parents: string[]): string {
  // Chain parent names to form "dev bootstrap", "message send", etc.
  return [...parents, cmd.name()].join(" ").trim();
}

/**
 * Walk the program recursively, collecting every leaf command (a command
 * with either a registered action OR no subcommands). The root command
 * itself is skipped.
 */
export function walkProgram(root: Command): CommandSchemaEntry[] {
  const entries: CommandSchemaEntry[] = [];

  function visit(cmd: Command, parents: string[]): void {
    const children = cmd.commands ?? [];
    // A "command" for schema purposes is any command with no children — that's
    // a leaf the user will actually invoke. Intermediate nodes (like `auth`
    // wrapping `auth login` etc.) are skipped.
    if (children.length === 0) {
      // Skip commander's built-in `help` command.
      if (cmd.name() === "help") return;
      entries.push(extractEntry(cmd, parents));
      return;
    }
    const nextParents =
      parents.length === 0 && cmd.name() === "commune-cli"
        ? parents
        : [...parents, cmd.name()];
    for (const child of children) {
      visit(child, nextParents);
    }
  }

  visit(root, []);
  return entries;
}

function extractEntry(cmd: Command, parents: string[]): CommandSchemaEntry {
  const name = extractName(cmd, parents);
  const meta = getCommuneMeta(cmd);
  const description = cmd.description() || "";

  if (!description) {
    throw new Error(
      `commune-cli schema walker: command "${name}" has no description. Call .description("…") when registering it.`,
    );
  }

  const summary = meta?.summary ?? description.split("\n")[0] ?? "";
  if (!summary) {
    throw new Error(
      `commune-cli schema walker: command "${name}" has no summary. Set it via setCommuneMeta or put a one-line description.`,
    );
  }

  const examples = meta?.examples ?? [];
  if (examples.length === 0) {
    throw new Error(
      `commune-cli schema walker: command "${name}" has no examples. Every command must supply at least one example via setCommuneMeta.`,
    );
  }

  const exitCodes = meta?.exitCodes ?? [0, 1];

  return {
    name,
    summary,
    description,
    args: extractArgs(cmd),
    options: extractOptions(cmd, meta?.optionResolvedFrom),
    exitCodes,
    examples,
    ...(meta?.streaming ? { streaming: true as const } : {}),
  };
}

export function buildSchema(root: Command, version: string): CliSchema {
  return {
    version,
    envelope: ENVELOPE_SCHEMA,
    commands: walkProgram(root),
  };
}
