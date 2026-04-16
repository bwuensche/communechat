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

/**
 * Bind a command handler to its parent's global options (--token, --url,
 * --profile, --json, --quiet, --dev-token). Catches every CliError and
 * routes it through the envelope writer.
 *
 * Commanders action handlers fire synchronously; we wrap in an async IIFE
 * and track exit code via `process.exitCode` so we never kill the process
 * mid-flush.
 */
export function runHandler<O extends object>(handler: Handler<O>) {
  return async function runHandlerImpl(this: Command, opts: O): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const cmd: Command = this;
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
