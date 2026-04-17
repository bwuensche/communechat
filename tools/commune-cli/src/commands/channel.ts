// `commune-cli channel {create,list,get}` — create and inspect channels.

import type { Command } from "commander";
import {
  emitSuccess,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

// `get` takes only a positional `<channelId>`; `list` takes only --server-id.
// Both still need an options object so `runHandler<O>()` can narrow.
type NoOpts = Record<string, never>;

interface ChannelCreateOptions {
  serverId?: string;
  name?: string;
  type?: string;
  categoryId?: string;
  topic?: string;
}

interface ChannelListOptions {
  serverId?: string;
}

// ---------------------------------------------------------------------------
// Handler (exported for unit tests; register() wires it to commander)
// ---------------------------------------------------------------------------

export async function createChannel(
  client: CliClient,
  opts: {
    serverId: string;
    name: string;
    type: "text" | "voice";
    categoryId?: string;
    topic?: string;
  },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = {
    name: opts.name,
    type: opts.type,
  };
  if (opts.categoryId) body.categoryId = opts.categoryId;
  if (opts.topic) body.topic = opts.topic;

  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/channels`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function listServerChannels(
  client: CliClient,
  opts: { serverId: string },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/channels`,
  );

  // The gateway groups channels under `{categories: [{channels: [...]}], uncategorized: [...]}`.
  // Flatten to a single stream — each Channel row already carries `categoryId`
  // (null for uncategorized), so grouping is recoverable downstream. Tolerate a
  // bare-array shape defensively in case the wire format simplifies later.
  let items: unknown[] = [];
  if (Array.isArray(res.data)) {
    items = res.data;
  } else if (res.data && typeof res.data === "object") {
    const body = res.data as { categories?: unknown; uncategorized?: unknown };
    const out: unknown[] = [];
    if (Array.isArray(body.categories)) {
      for (const cat of body.categories) {
        if (cat && typeof cat === "object") {
          const catChannels = (cat as { channels?: unknown }).channels;
          if (Array.isArray(catChannels)) out.push(...catChannels);
        }
      }
    }
    if (Array.isArray(body.uncategorized)) out.push(...body.uncategorized);
    items = out;
  }
  return { data: { items }, requestId: res.requestId };
}

export async function getChannel(
  client: CliClient,
  channelId: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/channels/${encodeURIComponent(channelId)}`,
  );
  return { data: res.data, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const channel = program
    .command("channel")
    .description("Create, list, and inspect channels");

  const createCmd = channel
    .command("create")
    .description("Create a text or voice channel in a server")
    .option(
      "--server-id <id>",
      "Server to create the channel in (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--name <name>", "Channel name")
    .option(
      "--type <type>",
      "Channel type: text | voice (default: text)",
      "text",
    )
    .option("--category-id <id>", "Place the channel inside this category")
    .option("--topic <text>", "Channel topic")
    .action(
      runHandler<ChannelCreateOptions>(async (opts, ctx) => {
        if (!opts.name) {
          throw new CliError({
            code: "E_USAGE",
            message: "--name is required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const type = opts.type ?? "text";
        if (type !== "text" && type !== "voice") {
          throw new CliError({
            code: "E_USAGE",
            message: "--type must be `text` or `voice`",
          });
        }
        const result = await createChannel(ctx.client, {
          serverId,
          name: opts.name,
          type,
          ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
          ...(opts.topic ? { topic: opts.topic } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(createCmd, {
    summary: "Create a text or voice channel in a server",
    examples: [
      "commune-cli channel create --server-id srv_abc --name general",
      "commune-cli channel create --server-id srv_abc --name voice-1 --type voice",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  const listCmd = channel
    .command("list")
    .description(
      "List channels in a server, flattened across categories (NDJSON stream)",
    )
    .option(
      "--server-id <id>",
      "Server whose channels to list (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .action(
      runHandler<ChannelListOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await listServerChannels(ctx.client, { serverId });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );

  withMeta(listCmd, {
    summary:
      "List channels in a server, flattened across categories (NDJSON stream)",
    examples: [
      "commune-cli channel list --server-id srv_abc",
      "commune-cli channel list --server-id srv_abc --json | jq -c '.data.id'",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  const getCmd = channel
    .command("get")
    .description("Fetch a single channel by ID")
    .argument("<channelId>", "Channel ID to fetch")
    .action(
      runHandler<NoOpts>(async (_opts, ctx, cmd) => {
        const channelId = cmd.args[0];
        if (!channelId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<channelId> is required",
          });
        }
        const result = await getChannel(ctx.client, channelId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(getCmd, {
    summary: "Fetch a single channel by ID",
    examples: [
      "commune-cli channel get ch_abc",
      "commune-cli channel get ch_abc --json | jq '.data.channel.topic'",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(channel, {
    summary: "Create, list, and inspect channels",
    examples: [
      "commune-cli channel create --server-id … --name general",
      "commune-cli channel list --server-id srv_abc",
      "commune-cli channel get ch_abc",
    ],
    exitCodes: [0, 1],
  });
}
