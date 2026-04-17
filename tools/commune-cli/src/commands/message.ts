// `commune-cli message {send,list}` — post and retrieve messages.

import type { Command } from "commander";
import {
  emitSuccess,
  resolveChannelId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

interface MessageSendOptions {
  channelId?: string;
  content?: string;
  nonce?: string;
}

interface MessageListOptions {
  channelId?: string;
  limit?: string;
  before?: string;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function sendMessage(
  client: CliClient,
  opts: { channelId: string; content: string; nonce?: string },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = { content: opts.content };
  if (opts.nonce) body.nonce = opts.nonce;
  const res = await client.raw<unknown>(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function listMessages(
  client: CliClient,
  opts: { channelId: string; limit: number; before?: string },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const params = new URLSearchParams({ limit: String(opts.limit) });
  if (opts.before) params.set("before", opts.before);
  const res = await client.raw<unknown>(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/messages?${params.toString()}`,
  );

  // The gateway returns `{ messages: [...], hasMore, firstUnreadMessageId }`
  // — not a bare array. Extract `messages` and be defensive against the
  // legacy bare-array shape.
  let items: unknown[] = [];
  if (Array.isArray(res.data)) {
    items = res.data;
  } else if (res.data && typeof res.data === "object") {
    const maybe = (res.data as { messages?: unknown }).messages;
    if (Array.isArray(maybe)) items = maybe;
  }
  return { data: { items }, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const message = program
    .command("message")
    .description("Post messages and list channel history");

  const sendCmd = message
    .command("send")
    .description("Post a message to a channel")
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .requiredOption("--content <text>", "Message body (1-2000 chars)")
    .option("--nonce <nonce>", "Client dedup nonce")
    .action(
      runHandler<MessageSendOptions>(async (opts, ctx) => {
        if (!opts.content) {
          throw new CliError({
            code: "E_USAGE",
            message: "--content is required",
          });
        }
        const channelId = resolveChannelId(opts.channelId, ctx);
        const result = await sendMessage(ctx.client, {
          channelId,
          content: opts.content,
          ...(opts.nonce ? { nonce: opts.nonce } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(sendCmd, {
    summary: "Post a message to a channel",
    examples: [
      "commune-cli message send --channel-id ch_abc --content 'hello'",
      "commune-cli message send --channel-id ch_abc --content 'hi' --nonce deadbeef",
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  const listCmd = message
    .command("list")
    .description("List recent messages in a channel (NDJSON stream)")
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .option("--limit <n>", "How many messages to return (default: 50)", "50")
    .option("--before <id>", "Return messages older than this message ID")
    .action(
      runHandler<MessageListOptions>(async (opts, ctx) => {
        const channelId = resolveChannelId(opts.channelId, ctx);
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const result = await listMessages(ctx.client, {
          channelId,
          limit,
          ...(opts.before ? { before: opts.before } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );

  withMeta(listCmd, {
    summary: "List recent messages in a channel (NDJSON stream)",
    examples: [
      "commune-cli message list --channel-id ch_abc --limit 20",
      "commune-cli message list --channel-id ch_abc --before msg_xyz",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  withMeta(message, {
    summary: "Post messages and list channel history",
    examples: ["commune-cli message send --channel-id … --content '…'"],
    exitCodes: [0, 1],
  });
}
