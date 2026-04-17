// `commune-cli channel create` — create a text or voice channel in a server.

import type { Command } from "commander";
import {
  emitSuccess,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

interface ChannelCreateOptions {
  serverId?: string;
  name?: string;
  type?: string;
  categoryId?: string;
  topic?: string;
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

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const channel = program
    .command("channel")
    .description("Create and inspect channels");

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

  withMeta(channel, {
    summary: "Create and inspect channels",
    examples: ["commune-cli channel create --server-id … --name general"],
    exitCodes: [0, 1],
  });
}
