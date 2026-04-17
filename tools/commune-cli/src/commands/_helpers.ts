// Shared helpers for command handlers.
//
// The goal is that command files stay small and declarative: they describe
// what flags they take, what the happy path looks like, and they let
// `runHandler` deal with context building, error envelope rendering, and
// exit codes.

import type { Command } from "commander";
import {
  buildContext,
  type CommandContext,
  type GlobalFlags,
} from "../lib/context";
import { writeError, writeSuccess } from "../lib/output";
import { CliError } from "../lib/errors";
import { setCommuneMeta, type CommuneCommandMeta } from "../lib/schema";

type Handler<O> = (opts: O, ctx: CommandContext, cmd: Command) => Promise<void>;

/** Commands that take no options (positional-only or option-less) pass this as the `O` type parameter. */
export type NoOpts = Record<string, never>;

/**
 * Bind a command handler to its parent's global options (--token, --url,
 * --profile, --json, --quiet, --dev-token). Catches every CliError and
 * routes it through the envelope writer.
 *
 * Commander v14 calls the action callback as `(...positional, options,
 * command)` — for commands declared with `.argument()` the first argument
 * is therefore a positional value, NOT the options object. We ignore all
 * arguments here and pull options via `cmd.opts()` so handlers always see
 * the options object regardless of how many positionals the parent
 * command declared. Positionals remain available via `cmd.args[i]`.
 *
 * Commander's action handlers fire synchronously; we wrap in an async IIFE
 * and track exit code via `process.exitCode` so we never kill the process
 * mid-flush.
 */
export function runHandler<O extends object>(handler: Handler<O>) {
  return async function runHandlerImpl(this: Command): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const cmd: Command = this;
    const opts = cmd.opts() as O;
    try {
      const globalFlags = getGlobalFlags(cmd);
      const ctx = await buildContext(globalFlags);
      await handler(opts, ctx, cmd);
    } catch (err) {
      handleError(err);
    }
  };
}

/**
 * Walk up to the root command to collect the global flags (commander
 * attaches them to the root, not to the current subcommand).
 */
function getGlobalFlags(cmd: Command): GlobalFlags {
  let root: Command = cmd;
  while (root.parent) root = root.parent;
  const opts = root.opts() as Record<string, unknown>;
  return {
    json: Boolean(opts.json),
    quiet: Boolean(opts.quiet),
    ...(opts.debug ? { debug: true } : {}),
    ...(opts.trace ? { trace: true } : {}),
    ...(opts.token ? { token: String(opts.token) } : {}),
    ...(opts.url ? { url: String(opts.url) } : {}),
    ...(opts.adminUrl ? { adminUrl: String(opts.adminUrl) } : {}),
    ...(opts.adminKey ? { adminKey: String(opts.adminKey) } : {}),
    ...(opts.profile ? { profile: String(opts.profile) } : {}),
    ...(opts.devToken ? { devToken: String(opts.devToken) } : {}),
    ...(opts.profileDir ? { profileDir: String(opts.profileDir) } : {}),
    ...(opts.allowVersionDrift ? { allowVersionDrift: true } : {}),
  };
}

export function handleError(err: unknown): void {
  if (err instanceof CliError) {
    writeError(err);
    process.exitCode = err.exitCode;
    return;
  }
  if (err instanceof Error) {
    const wrapped = new CliError({
      code: "E_GENERIC",
      message: err.message,
      cause: err,
    });
    writeError(wrapped);
    process.exitCode = wrapped.exitCode;
    return;
  }
  const wrapped = new CliError({
    code: "E_GENERIC",
    message: String(err),
  });
  writeError(wrapped);
  process.exitCode = wrapped.exitCode;
}

/**
 * Convenience: write a success envelope from a command handler.
 */
export function emitSuccess<T>(
  data: T,
  opts: { requestId?: string; warnings?: string[] } = {},
): void {
  writeSuccess(data, opts);
}

/**
 * Attach the required schema meta (summary + examples + exit codes) to a
 * command. Call this for EVERY command you register — the schema walker
 * throws if it's missing.
 */
export function withMeta(cmd: Command, meta: CommuneCommandMeta): Command {
  setCommuneMeta(cmd, meta);
  return cmd;
}

/** Parse a comma-separated flag value into a trimmed, non-empty string array. */
export function splitCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Gateway result envelope — `{ok: true, value: T}` on success. Failures are
 * already translated to `CliError` by `lib/client.ts`, so the success branch
 * is the only shape that reaches handler code.
 */
export interface ResultEnvelope<T> {
  ok: true;
  value: T;
}

/**
 * Unwrap `{ok: true, value: T}` while tolerating older/bare response shapes
 * (pass-through when `value` is absent). Multiple noun families share this
 * pattern: artifacts, agents, read-state.
 */
export function unwrapResult<T>(data: unknown): T {
  if (
    data &&
    typeof data === "object" &&
    "ok" in data &&
    (data as ResultEnvelope<T>).ok === true &&
    "value" in data
  ) {
    return (data as ResultEnvelope<T>).value;
  }
  return data as T;
}

/**
 * Destructive-op guard: throw `E_USAGE` when `--yes` is absent, attaching a
 * structured retry target so agents can re-issue the same command with
 * `--yes: true`. The `commandName` is a `commune-cli …` string; avoid
 * hard-coding to one noun so the same helper works across all destructive
 * commands.
 */
export function assertYesOrThrow(
  yes: boolean | undefined,
  opts: { message: string; hint: string; commandName: string },
): void {
  if (yes) return;
  throw new CliError({
    code: "E_USAGE",
    message: opts.message,
    hint: opts.hint,
    nextActions: [{ command: opts.commandName, args: { yes: true } }],
  });
}

/**
 * Canonical resolution chains for the `--server-id` / `--channel-id`
 * defaults-from-profile flags, surfaced in `schema --json` via
 * `CommandOption.resolvedFrom` so agents don't have to scrape
 * descriptions to learn the P10 precedence.
 *
 * Kept in one place so every site declares the identical chain. If you
 * add a new flag that resolves against profile defaults, add its chain
 * here and thread it through `withMeta({optionResolvedFrom: …})`.
 */
const RESOLUTION_CHAINS: Record<
  "--server-id" | "--channel-id",
  readonly string[]
> = {
  "--server-id": ["flag", "env:COMMUNE_SERVER_ID", "profile:defaults.serverId"],
  "--channel-id": [
    "flag",
    "env:COMMUNE_CHANNEL_ID",
    "profile:defaults.channelId",
  ],
};

/**
 * Build the `optionResolvedFrom` map for a command's `withMeta` call.
 * Pass the flag names the command accepts via its `--server-id` /
 * `--channel-id` options (use both when the command takes both). The
 * emitted schema walker clones each chain at emit time, so the reference
 * shared across call sites here is safe.
 */
export function resolvedFromDefaults(
  flags: Array<"--server-id" | "--channel-id">,
): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = {};
  for (const flag of flags) {
    out[flag] = RESOLUTION_CHAINS[flag];
  }
  return out;
}

/**
 * Resolution precedence for `--server-id` / `--channel-id`:
 *   1. Explicit flag value
 *   2. Environment variable (COMMUNE_SERVER_ID / COMMUNE_CHANNEL_ID)
 *   3. Profile-scoped default (ctx.defaults.serverId / channelId)
 *   4. Throw E_USAGE with an actionable hint
 *
 * The resolver returns a plain string so handlers can assign it straight into
 * their wire body without re-checking for undefined.
 */
function resolveIdOrThrow(args: {
  flagValue: string | undefined;
  envValue: string | undefined;
  defaultValue: string | undefined;
  flagName: string;
  envName: string;
  configField: "server-id" | "channel-id";
}): string {
  const resolved =
    (args.flagValue && args.flagValue.length > 0
      ? args.flagValue
      : undefined) ??
    (args.envValue && args.envValue.length > 0 ? args.envValue : undefined) ??
    (args.defaultValue && args.defaultValue.length > 0
      ? args.defaultValue
      : undefined);
  if (resolved) return resolved;
  throw new CliError({
    code: "E_USAGE",
    message: `${args.flagName} is required`,
    hint: `Pass ${args.flagName}, set ${args.envName}, or run \`commune-cli config defaults set --${args.configField} <id>\`.`,
  });
}

export function resolveServerId(
  flagValue: string | undefined,
  ctx: CommandContext,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolveIdOrThrow({
    flagValue,
    envValue: env.COMMUNE_SERVER_ID,
    defaultValue: ctx.defaults.serverId,
    flagName: "--server-id",
    envName: "COMMUNE_SERVER_ID",
    configField: "server-id",
  });
}

export function resolveChannelId(
  flagValue: string | undefined,
  ctx: CommandContext,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolveIdOrThrow({
    flagValue,
    envValue: env.COMMUNE_CHANNEL_ID,
    defaultValue: ctx.defaults.channelId,
    flagName: "--channel-id",
    envName: "COMMUNE_CHANNEL_ID",
    configField: "channel-id",
  });
}

/**
 * Soft variant — returns undefined instead of throwing. Used by `events tail`
 * where `--channel-id` is optional: the default is consulted only if the user
 * omitted the flag; if neither is set, tailing all channels remains valid.
 */
export function resolveChannelIdOptional(
  flagValue: string | undefined,
  ctx: CommandContext,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (flagValue && flagValue.length > 0) return flagValue;
  const envValue = env.COMMUNE_CHANNEL_ID;
  if (envValue && envValue.length > 0) return envValue;
  if (ctx.defaults.channelId && ctx.defaults.channelId.length > 0) {
    return ctx.defaults.channelId;
  }
  return undefined;
}
