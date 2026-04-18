// `commune-cli agent {memory,context,activity}` — agent-facing gateway APIs.
//
// Gateway routes (see apps/gateway/src/modules/agents/routes.ts):
//   GET    /api/v1/agents/memory                         list keys (optionally filter by prefix)
//   GET    /api/v1/agents/memory/:key                    read a value
//   PUT    /api/v1/agents/memory/:key                    upsert a value (rate-limited 60/min)
//   DELETE /api/v1/agents/memory/:key                    delete a key
//   GET    /api/v1/channels/:channelId/context           recent messages + channel metadata
//   GET    /api/v1/channels/:channelId/activity          since-window activity summary
//
// All routes require an agent-scoped bearer: a `cmc_*` API token minted with
// agent scopes, OR a JWT for a user whose actor is `actorType = "agent"`.
// Human JWTs are rejected with 403.
//
// Response shape: `{ok: true, value: T}` (result envelope). Unwrap at the
// edge so callers see `.data.<field>` directly.

import { readFile } from "node:fs/promises";
import type { Command } from "commander";

import {
  assertYesOrThrow,
  emitSuccess,
  resolveChannelId,
  resolvedFromDefaults,
  runHandler,
  splitCsv,
  unwrapResult,
  withMeta,
  type ResultEnvelope,
} from "./_helpers";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";
import { register as registerBinding } from "./binding";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MemoryListOptions {
  prefix?: string;
}

interface MemorySetOptions {
  value?: string;
  valueFile?: string;
}

interface MemoryDeleteOptions {
  yes?: boolean;
}

interface ContextOptions {
  channelId?: string;
  limit?: string;
  since?: string;
  include?: string;
}

interface ActivityOptions {
  channelId?: string;
  since?: string;
}

interface MemoryEntry {
  key: string;
  value: unknown;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Resolve the JSON-encoded value for `agent memory set`, which accepts
 * exactly one of `--value <json>` or `--value-file <path>`. Returns the
 * parsed JSON so the wire body stays `{value: unknown}`; throws E_USAGE on
 * missing/conflicting input, E_VALIDATION on invalid JSON.
 */
export async function resolveMemoryValue(
  opts: { value?: string; valueFile?: string },
  readFileFn: (p: string) => Promise<string> = (p) =>
    readFile(p, { encoding: "utf-8" }),
): Promise<unknown> {
  const hasInline = typeof opts.value === "string";
  const hasFile =
    typeof opts.valueFile === "string" && opts.valueFile.length > 0;
  if (hasInline && hasFile) {
    throw new CliError({
      code: "E_USAGE",
      message: "--value and --value-file are mutually exclusive",
      hint: "Pass exactly one of --value <json> or --value-file <path>.",
    });
  }
  if (!hasInline && !hasFile) {
    throw new CliError({
      code: "E_USAGE",
      message: "--value or --value-file is required",
      hint: "Pass the JSON-encoded value inline (--value '\"hello\"') or from a file (--value-file ./memory.json).",
    });
  }
  const raw = hasInline ? opts.value! : await readFileFn(opts.valueFile!);
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError({
      code: "E_VALIDATION",
      message: "value is not valid JSON",
      hint: "Pass a JSON-encoded value (quote strings, wrap objects in braces).",
      cause: err,
    });
  }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function listMemory(
  client: CliClient,
  opts: { prefix?: string },
): Promise<WithRequestId<{ keys: string[] }>> {
  const params = new URLSearchParams();
  if (opts.prefix) params.set("prefix", opts.prefix);
  const res = await client.raw<ResultEnvelope<{ keys: string[] }>>(
    `/api/v1/agents/memory?${params.toString()}`,
  );
  const value = unwrapResult<{ keys: string[] }>(res.data);
  return { data: { keys: value.keys ?? [] }, requestId: res.requestId };
}

export async function getMemory(
  client: CliClient,
  key: string,
): Promise<WithRequestId<{ entry: MemoryEntry }>> {
  const res = await client.raw<ResultEnvelope<MemoryEntry>>(
    `/api/v1/agents/memory/${encodeURIComponent(key)}`,
  );
  const entry = unwrapResult<MemoryEntry>(res.data);
  return { data: { entry }, requestId: res.requestId };
}

export async function setMemory(
  client: CliClient,
  key: string,
  value: unknown,
): Promise<WithRequestId<{ entry: MemoryEntry }>> {
  const res = await client.raw<ResultEnvelope<MemoryEntry>>(
    `/api/v1/agents/memory/${encodeURIComponent(key)}`,
    {
      method: "PUT",
      body: JSON.stringify({ value }),
      headers: { "content-type": "application/json" },
    },
  );
  const entry = unwrapResult<MemoryEntry>(res.data);
  return { data: { entry }, requestId: res.requestId };
}

export async function deleteMemory(
  client: CliClient,
  key: string,
): Promise<WithRequestId<{ key: string; deleted: true }>> {
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/agents/memory/${encodeURIComponent(key)}`,
    { method: "DELETE" },
  );
  return {
    data: { key, deleted: true },
    requestId: res.requestId,
  };
}

export async function getChannelContext(
  client: CliClient,
  opts: {
    channelId: string;
    limit?: number;
    since?: string;
    include?: string[];
  },
): Promise<WithRequestId<{ context: unknown }>> {
  const params = new URLSearchParams();
  if (opts.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts.since) params.set("since", opts.since);
  for (const inc of opts.include ?? []) params.append("include[]", inc);
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/context?${params.toString()}`,
  );
  return {
    data: { context: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

export async function getChannelActivity(
  client: CliClient,
  opts: { channelId: string; since: string },
): Promise<WithRequestId<{ activity: unknown }>> {
  const params = new URLSearchParams({ since: opts.since });
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/activity?${params.toString()}`,
  );
  return {
    data: { activity: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const agent = program
    .command("agent")
    .description(
      "Agent-facing gateway APIs: memory store, channel context, activity summaries",
    );

  // -- memory -------------------------------------------------------------
  const memory = agent
    .command("memory")
    .description("Agent scratch-memory key/value store");

  const memoryListCmd = memory
    .command("list")
    .description("List stored agent memory keys (optionally filter by prefix)")
    .option("--prefix <prefix>", "Filter keys by this prefix")
    .action(
      runHandler<MemoryListOptions>(async (opts, ctx) => {
        const result = await listMemory(ctx.client, {
          ...(opts.prefix ? { prefix: opts.prefix } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(memoryListCmd, {
    summary: "List agent memory keys",
    examples: [
      "commune-cli agent memory list",
      "commune-cli agent memory list --prefix task:",
    ],
    exitCodes: [0, 2, 4, 7, 8, 9],
  });

  const memoryGetCmd = memory
    .command("get")
    .description("Fetch an agent memory value by key")
    .argument("<key>", "Memory key")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const key = cmd.args[0];
        if (!key) {
          throw new CliError({
            code: "E_USAGE",
            message: "<key> is required",
          });
        }
        const result = await getMemory(ctx.client, key);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(memoryGetCmd, {
    summary: "Fetch an agent memory value by key",
    examples: ["commune-cli agent memory get task:current"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  const memorySetCmd = memory
    .command("set")
    .description(
      "Upsert an agent memory value (value must be JSON-encoded; rate-limited 60/min)",
    )
    .argument("<key>", "Memory key")
    .option("--value <json>", "JSON-encoded value (inline)")
    .option(
      "--value-file <path>",
      "Path to a file containing the JSON-encoded value",
    )
    .action(
      runHandler<MemorySetOptions>(async (opts, ctx, cmd) => {
        const key = cmd.args[0];
        if (!key) {
          throw new CliError({
            code: "E_USAGE",
            message: "<key> is required",
          });
        }
        const parsed = await resolveMemoryValue(opts);
        const result = await setMemory(ctx.client, key, parsed);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(memorySetCmd, {
    summary: "Upsert an agent memory value",
    examples: [
      "commune-cli agent memory set task:current --value '\"deploy\"'",
      "commune-cli agent memory set user:prefs --value-file ./prefs.json",
    ],
    exitCodes: [0, 2, 3, 4, 7, 8, 9],
  });

  const memoryDeleteCmd = memory
    .command("delete")
    .description("Delete an agent memory key")
    .argument("<key>", "Memory key")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<MemoryDeleteOptions>(async (opts, ctx, cmd) => {
        const key = cmd.args[0];
        if (!key) {
          throw new CliError({
            code: "E_USAGE",
            message: "<key> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to delete without --yes",
          hint: "`agent memory delete` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli agent memory delete",
        });
        const result = await deleteMemory(ctx.client, key);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(memoryDeleteCmd, {
    summary: "Delete an agent memory key",
    examples: ["commune-cli agent memory delete task:current --yes"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(memory, {
    summary: "Agent scratch-memory key/value store",
    examples: [
      "commune-cli agent memory list",
      "commune-cli agent memory set foo --value '42'",
      "commune-cli agent memory get foo",
    ],
    exitCodes: [0, 1],
  });

  // -- context ------------------------------------------------------------
  const contextCmd = agent
    .command("context")
    .description(
      "Fetch compact channel context (recent messages + channel metadata) for an agent",
    )
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .option("--limit <n>", "Max messages to return (default: 50)", "50")
    .option(
      "--since <iso>",
      "Only include messages newer than this ISO timestamp",
    )
    .option(
      "--include <csv>",
      "Comma-separated includes: members,pins (etc. — see gateway docs)",
    )
    .action(
      runHandler<ContextOptions>(async (opts, ctx) => {
        const channelId = resolveChannelId(opts.channelId, ctx);
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const include = opts.include ? splitCsv(opts.include) : undefined;
        const result = await getChannelContext(ctx.client, {
          channelId,
          limit,
          ...(opts.since ? { since: opts.since } : {}),
          ...(include ? { include } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(contextCmd, {
    summary: "Fetch compact channel context for an agent",
    examples: [
      "commune-cli agent context --limit 20",
      "commune-cli agent context --channel-id ch_abc --include members,pins",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  // -- activity -----------------------------------------------------------
  const activityCmd = agent
    .command("activity")
    .description(
      "Channel activity summary (message count, participants, mentions) since a timestamp",
    )
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .requiredOption(
      "--since <iso>",
      "ISO timestamp — activity is summarized from this point onward",
    )
    .action(
      runHandler<ActivityOptions>(async (opts, ctx) => {
        const channelId = resolveChannelId(opts.channelId, ctx);
        // `--since` is `.requiredOption()`-enforced upstream by commander.
        const result = await getChannelActivity(ctx.client, {
          channelId,
          since: opts.since!,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(activityCmd, {
    summary: "Channel activity summary since a timestamp",
    examples: [
      "commune-cli agent activity --since 2026-04-16T00:00:00Z",
      "commune-cli agent activity --channel-id ch_abc --since 2026-04-17T10:00:00Z",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  // -- bind (F065) — subtree registered via binding.ts -------------------
  registerBinding(agent);

  withMeta(agent, {
    summary: "Agent-facing gateway APIs",
    examples: [
      "commune-cli agent memory list",
      "commune-cli agent context --limit 10",
      "commune-cli agent activity --since 2026-04-17T00:00:00Z",
      "commune-cli agent bind create --agent-id u_agent --target category --target-id cat_abc",
    ],
    exitCodes: [0, 1],
  });
}
