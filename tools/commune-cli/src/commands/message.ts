// `commune-cli message {send,list,edit,delete,react,unreact,reactions}` —
// post, retrieve, and moderate channel messages.
//
// `blockUpdates` (a JSON-patch-style array for GenUI blocks) is intentionally
// NOT surfaced on `edit` — the wire shape is an agent-ergonomics rabbit hole
// and agents can always fall back to a full `--components` replace. File an
// ADR if that stance changes.

import type { Command } from "commander";
import {
  assertYesOrThrow,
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

interface MessageEditOptions {
  content?: string;
  components?: string;
}

interface MessageDeleteOptions {
  yes?: boolean;
}

interface MessageUnreactOptions {
  userId?: string;
  yes?: boolean;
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

export async function editMessage(
  client: CliClient,
  opts: { messageId: string; content: string; components?: unknown },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = { content: opts.content };
  if (opts.components !== undefined) body.components = opts.components;
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(opts.messageId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function deleteMessage(
  client: CliClient,
  messageId: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function reactMessage(
  client: CliClient,
  opts: { messageId: string; emoji: string },
): Promise<WithRequestId<unknown>> {
  // The gateway decodes the emoji path segment with `decodeURIComponent`, so
  // pre-encode here to keep Unicode codepoints and shortcode punctuation safe
  // in the URL.
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(opts.messageId)}/reactions/${encodeURIComponent(opts.emoji)}`,
    { method: "PUT" },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function unreactMessage(
  client: CliClient,
  opts: { messageId: string; emoji: string; userId?: string },
): Promise<WithRequestId<unknown>> {
  const query = opts.userId
    ? `?${new URLSearchParams({ userId: opts.userId }).toString()}`
    : "";
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(opts.messageId)}/reactions/${encodeURIComponent(opts.emoji)}${query}`,
    { method: "DELETE" },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function listReactions(
  client: CliClient,
  messageId: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(messageId)}/reactions`,
  );
  return { data: res.data, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

function parseComponentsFlag(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError({
      code: "E_VALIDATION",
      message: "--components is not valid JSON",
      hint: "Pass a JSON-encoded component array (or use a shell heredoc).",
      cause: err,
    });
  }
}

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

  const editCmd = message
    .command("edit")
    .description("Edit a message's content (author-only)")
    .argument("<messageId>", "Message ID to update")
    .requiredOption("--content <text>", "Replacement content (1-2000 chars)")
    .option(
      "--components <json>",
      "Replacement GenUI components, JSON-encoded array",
    )
    .action(
      runHandler<MessageEditOptions>(async (opts, ctx, cmd) => {
        const messageId = cmd.args[0];
        if (!messageId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<messageId> is required",
          });
        }
        if (!opts.content) {
          throw new CliError({
            code: "E_USAGE",
            message: "--content is required",
          });
        }
        const components =
          opts.components !== undefined
            ? parseComponentsFlag(opts.components)
            : undefined;
        const result = await editMessage(ctx.client, {
          messageId,
          content: opts.content,
          ...(components !== undefined ? { components } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(editCmd, {
    summary: "Edit a message's content (author-only)",
    examples: [
      "commune-cli message edit msg_abc --content 'updated body'",
      "commune-cli message edit msg_abc --content 'x' --components '[]'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  const deleteCmd = message
    .command("delete")
    .description("Delete a message (author or MANAGE_MESSAGES)")
    .argument("<messageId>", "Message ID to delete")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<MessageDeleteOptions>(async (opts, ctx, cmd) => {
        const messageId = cmd.args[0];
        if (!messageId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<messageId> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to delete without --yes",
          hint: "`message delete` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli message delete",
        });
        const result = await deleteMessage(ctx.client, messageId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(deleteCmd, {
    summary: "Delete a message (author or MANAGE_MESSAGES)",
    examples: ["commune-cli message delete msg_abc --yes"],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  const reactCmd = message
    .command("react")
    .description("Add a reaction to a message (idempotent)")
    .argument("<messageId>", "Target message ID")
    .argument("<emoji>", "Emoji character or shortcode (e.g. 👍 or :thumbsup:)")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const messageId = cmd.args[0];
        const emoji = cmd.args[1];
        if (!messageId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<messageId> is required",
          });
        }
        if (!emoji) {
          throw new CliError({
            code: "E_USAGE",
            message: "<emoji> is required",
          });
        }
        const result = await reactMessage(ctx.client, { messageId, emoji });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(reactCmd, {
    summary: "Add a reaction to a message (idempotent)",
    examples: [
      "commune-cli message react msg_abc 👍",
      "commune-cli message react msg_abc :thumbsup:",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  const unreactCmd = message
    .command("unreact")
    .description("Remove a reaction from a message")
    .argument("<messageId>", "Target message ID")
    .argument("<emoji>", "Emoji character or shortcode")
    .option(
      "--user-id <id>",
      "Remove another user's reaction (requires MANAGE_MESSAGES)",
    )
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<MessageUnreactOptions>(async (opts, ctx, cmd) => {
        const messageId = cmd.args[0];
        const emoji = cmd.args[1];
        if (!messageId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<messageId> is required",
          });
        }
        if (!emoji) {
          throw new CliError({
            code: "E_USAGE",
            message: "<emoji> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to remove a reaction without --yes",
          hint: "`message unreact` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli message unreact",
        });
        const result = await unreactMessage(ctx.client, {
          messageId,
          emoji,
          ...(opts.userId ? { userId: opts.userId } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(unreactCmd, {
    summary: "Remove a reaction from a message",
    examples: [
      "commune-cli message unreact msg_abc 👍 --yes",
      "commune-cli message unreact msg_abc 👍 --user-id u_target --yes",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  const reactionsCmd = message
    .command("reactions")
    .description("List all reactions on a message, grouped by emoji")
    .argument("<messageId>", "Target message ID")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const messageId = cmd.args[0];
        if (!messageId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<messageId> is required",
          });
        }
        const result = await listReactions(ctx.client, messageId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(reactionsCmd, {
    summary: "List all reactions on a message, grouped by emoji",
    examples: ["commune-cli message reactions msg_abc"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(message, {
    summary: "Post, list, edit, delete, and react to messages",
    examples: [
      "commune-cli message send --channel-id … --content '…'",
      "commune-cli message edit msg_abc --content 'fixed'",
      "commune-cli message react msg_abc 👍",
    ],
    exitCodes: [0, 1],
  });
}
