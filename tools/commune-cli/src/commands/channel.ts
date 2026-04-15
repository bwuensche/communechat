// `commune-cli channel create` — create a text or voice channel in a server.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";

interface ChannelCreateOptions {
  serverId?: string;
  name?: string;
  type?: string;
  categoryId?: string;
  topic?: string;
}

export function register(program: Command): void {
  const channel = program
    .command("channel")
    .description("Create and inspect channels");

  const createCmd = channel
    .command("create")
    .description("Create a text or voice channel in a server")
    .requiredOption("--server-id <id>", "Server to create the channel in")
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
        if (!opts.serverId || !opts.name) {
          throw new CliError({
            code: "E_USAGE",
            message: "--server-id and --name are required",
          });
        }
        if (opts.type && !["text", "voice"].includes(opts.type)) {
          throw new CliError({
            code: "E_USAGE",
            message: "--type must be `text` or `voice`",
          });
        }
        const body: Record<string, unknown> = {
          name: opts.name,
          type: opts.type ?? "text",
        };
        if (opts.categoryId) body.categoryId = opts.categoryId;
        if (opts.topic) body.topic = opts.topic;

        const res = await ctx.client.raw<unknown>(
          `/api/v1/servers/${encodeURIComponent(opts.serverId)}/channels`,
          {
            method: "POST",
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
          },
        );
        emitSuccess(res.data, { requestId: res.requestId });
      }),
    );

  withMeta(createCmd, {
    summary: "Create a text or voice channel in a server",
    examples: [
      "commune-cli channel create --server-id srv_abc --name general",
      "commune-cli channel create --server-id srv_abc --name voice-1 --type voice",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  withMeta(channel, {
    summary: "Create and inspect channels",
    examples: ["commune-cli channel create --server-id … --name general"],
    exitCodes: [0, 1],
  });
}
