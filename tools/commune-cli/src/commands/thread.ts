// `commune-cli thread {create,get,reply,messages,patch-reply,delete-reply}` — threaded replies.
//
// Gateway routes (see apps/gateway/src/modules/threads/routes.ts + messages/routes.ts):
//   POST   /api/v1/messages/:messageId/thread  create thread from a parent message
//   GET    /api/v1/threads/:threadId           get thread metadata + preview
//   GET    /api/v1/threads/:threadId/messages  list replies (cursor-paginated)
//   POST   /api/v1/threads/:threadId/messages  post a reply (nonce-idempotent)
//   PATCH  /api/v1/messages/:messageId         edit a reply (own or MANAGE_MESSAGES)
//   DELETE /api/v1/messages/:messageId         delete a reply (own or MANAGE_MESSAGES)
//
// Reply PATCH/DELETE reuses the generic message endpoints — thread replies
// are regular messages addressable by their own ID. The `--thread-id` flag
// on `patch-reply` / `delete-reply` is kept for command-level clarity but
// doesn't participate in the URL.
//
// Auth: JWT with VIEW_CHANNELS and reply permissions on the parent channel.
// Unlike agent routes, thread responses are bare shapes (`{thread}`,
// `{messages, hasMore}`) — no `{ok: true, value: ...}` envelope on the
// success path.

import type { Command } from "commander";

import {
  assertYesOrThrow,
  emitSuccess,
  runHandler,
  splitCsv,
  withMeta,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ThreadCreateOptions {
  messageId?: string;
  content?: string;
  name?: string;
  fileIds?: string;
}

interface ThreadGetOptions {
  threadId?: string;
}

interface ThreadMessagesOptions {
  threadId?: string;
  limit?: string;
  before?: string;
  after?: string;
}

interface ThreadReplyOptions {
  threadId?: string;
  content?: string;
  fileIds?: string;
  nonce?: string;
}

interface ThreadPatchReplyOptions {
  threadId?: string;
  messageId?: string;
  content?: string;
}

interface ThreadDeleteReplyOptions {
  threadId?: string;
  messageId?: string;
  yes?: boolean;
}

interface ThreadCreateResponse {
  thread: unknown;
  firstReply: unknown;
}

interface ThreadMessagesResponse {
  messages: unknown[];
  hasMore: boolean;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function createThread(
  client: CliClient,
  opts: {
    messageId: string;
    content: string;
    name?: string;
    fileIds?: string[];
  },
): Promise<WithRequestId<ThreadCreateResponse>> {
  const body: Record<string, unknown> = { content: opts.content };
  if (opts.name) body.name = opts.name;
  if (opts.fileIds && opts.fileIds.length > 0) body.fileIds = opts.fileIds;
  const res = await client.raw<ThreadCreateResponse>(
    `/api/v1/messages/${encodeURIComponent(opts.messageId)}/thread`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function getThread(
  client: CliClient,
  threadId: string,
): Promise<WithRequestId<{ thread: unknown }>> {
  const res = await client.raw<{ thread: unknown }>(
    `/api/v1/threads/${encodeURIComponent(threadId)}`,
  );
  return { data: res.data, requestId: res.requestId };
}

export async function listThreadMessages(
  client: CliClient,
  opts: { threadId: string; limit: number; before?: string; after?: string },
): Promise<WithRequestId<{ items: unknown[]; hasMore: boolean }>> {
  const params = new URLSearchParams({ limit: String(opts.limit) });
  if (opts.before) params.set("before", opts.before);
  if (opts.after) params.set("after", opts.after);
  const res = await client.raw<ThreadMessagesResponse>(
    `/api/v1/threads/${encodeURIComponent(opts.threadId)}/messages?${params.toString()}`,
  );
  return {
    data: {
      items: res.data.messages ?? [],
      hasMore: Boolean(res.data.hasMore),
    },
    requestId: res.requestId,
  };
}

export async function replyToThread(
  client: CliClient,
  opts: {
    threadId: string;
    content: string;
    fileIds?: string[];
    nonce?: string;
  },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = { content: opts.content };
  if (opts.fileIds && opts.fileIds.length > 0) body.fileIds = opts.fileIds;
  if (opts.nonce) body.nonce = opts.nonce;
  const res = await client.raw<unknown>(
    `/api/v1/threads/${encodeURIComponent(opts.threadId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function patchThreadReply(
  client: CliClient,
  opts: { threadId: string; messageId: string; content: string },
): Promise<WithRequestId<unknown>> {
  // threadId isn't in the URL — kept in the signature for command-level clarity.
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(opts.messageId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ content: opts.content }),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function deleteThreadReply(
  client: CliClient,
  opts: { threadId: string; messageId: string },
): Promise<
  WithRequestId<{ threadId: string; messageId: string; deleted: true }>
> {
  const res = await client.raw<unknown>(
    `/api/v1/messages/${encodeURIComponent(opts.messageId)}`,
    { method: "DELETE" },
  );
  return {
    data: {
      threadId: opts.threadId,
      messageId: opts.messageId,
      deleted: true,
    },
    requestId: res.requestId,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const thread = program
    .command("thread")
    .description("Create and manage threaded replies");

  // -- create -------------------------------------------------------------
  const createCmd = thread
    .command("create")
    .description("Create a thread from a parent message")
    .requiredOption("--message-id <id>", "Parent message ID")
    .requiredOption("--content <text>", "First reply content (1-2000 chars)")
    .option("--name <name>", "Thread name (max 100 chars)")
    .option("--file-ids <ids>", "Comma-separated attachment file IDs (max 10)")
    .action(
      runHandler<ThreadCreateOptions>(async (opts, ctx) => {
        if (!opts.messageId || !opts.content) {
          throw new CliError({
            code: "E_USAGE",
            message: "--message-id and --content are required",
          });
        }
        const fileIds = splitCsv(opts.fileIds);
        const result = await createThread(ctx.client, {
          messageId: opts.messageId,
          content: opts.content,
          ...(opts.name ? { name: opts.name } : {}),
          ...(fileIds.length > 0 ? { fileIds } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createCmd, {
    summary: "Create a thread from a parent message",
    examples: [
      "commune-cli thread create --message-id msg_abc --content 'start here' --name 'bugfix discussion'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 6, 8, 9],
  });

  // -- get ----------------------------------------------------------------
  const getCmd = thread
    .command("get")
    .description("Fetch thread metadata + preview")
    .requiredOption("--thread-id <id>", "Thread ID")
    .action(
      runHandler<ThreadGetOptions>(async (opts, ctx) => {
        if (!opts.threadId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--thread-id is required",
          });
        }
        const result = await getThread(ctx.client, opts.threadId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(getCmd, {
    summary: "Fetch thread metadata",
    examples: ["commune-cli thread get --thread-id th_abc"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  // -- messages -----------------------------------------------------------
  const messagesCmd = thread
    .command("messages")
    .description("List replies in a thread (NDJSON stream)")
    .requiredOption("--thread-id <id>", "Thread ID")
    .option("--limit <n>", "Max replies to return (default: 50, max 100)", "50")
    .option("--before <id>", "Cursor: return replies older than this ID")
    .option("--after <id>", "Cursor: return replies newer than this ID")
    .action(
      runHandler<ThreadMessagesOptions>(async (opts, ctx) => {
        if (!opts.threadId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--thread-id is required",
          });
        }
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const result = await listThreadMessages(ctx.client, {
          threadId: opts.threadId,
          limit,
          ...(opts.before ? { before: opts.before } : {}),
          ...(opts.after ? { after: opts.after } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(messagesCmd, {
    summary: "List replies in a thread (NDJSON stream)",
    examples: ["commune-cli thread messages --thread-id th_abc --limit 20"],
    exitCodes: [0, 2, 4, 5, 8, 9],
    streaming: true,
  });

  // -- reply --------------------------------------------------------------
  const replyCmd = thread
    .command("reply")
    .description("Post a reply to an existing thread")
    .requiredOption("--thread-id <id>", "Thread ID")
    .requiredOption("--content <text>", "Reply body (max 2000 chars)")
    .option("--file-ids <ids>", "Comma-separated attachment file IDs (max 10)")
    .option("--nonce <nonce>", "Client dedup nonce (max 64 chars)")
    .action(
      runHandler<ThreadReplyOptions>(async (opts, ctx) => {
        if (!opts.threadId || !opts.content) {
          throw new CliError({
            code: "E_USAGE",
            message: "--thread-id and --content are required",
          });
        }
        const fileIds = splitCsv(opts.fileIds);
        const result = await replyToThread(ctx.client, {
          threadId: opts.threadId,
          content: opts.content,
          ...(fileIds.length > 0 ? { fileIds } : {}),
          ...(opts.nonce ? { nonce: opts.nonce } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(replyCmd, {
    summary: "Post a reply to an existing thread",
    examples: [
      "commune-cli thread reply --thread-id th_abc --content 'good point'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  // -- patch-reply --------------------------------------------------------
  const patchReplyCmd = thread
    .command("patch-reply")
    .description("Edit a thread reply (own reply or MANAGE_MESSAGES)")
    .requiredOption("--thread-id <id>", "Thread ID")
    .requiredOption("--message-id <id>", "Reply message ID to edit")
    .requiredOption("--content <text>", "New content (max 2000 chars)")
    .action(
      runHandler<ThreadPatchReplyOptions>(async (opts, ctx) => {
        if (!opts.threadId || !opts.messageId || !opts.content) {
          throw new CliError({
            code: "E_USAGE",
            message:
              "--thread-id, --message-id, and --content are all required",
          });
        }
        const result = await patchThreadReply(ctx.client, {
          threadId: opts.threadId,
          messageId: opts.messageId,
          content: opts.content,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(patchReplyCmd, {
    summary: "Edit a thread reply",
    examples: [
      "commune-cli thread patch-reply --thread-id th_abc --message-id msg_xyz --content 'updated'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  // -- delete-reply -------------------------------------------------------
  const deleteReplyCmd = thread
    .command("delete-reply")
    .description("Delete a thread reply (own reply or MANAGE_MESSAGES)")
    .requiredOption("--thread-id <id>", "Thread ID")
    .requiredOption("--message-id <id>", "Reply message ID to delete")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<ThreadDeleteReplyOptions>(async (opts, ctx) => {
        if (!opts.threadId || !opts.messageId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--thread-id and --message-id are required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to delete without --yes",
          hint: "`thread delete-reply` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli thread delete-reply",
        });
        const result = await deleteThreadReply(ctx.client, {
          threadId: opts.threadId,
          messageId: opts.messageId,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(deleteReplyCmd, {
    summary: "Delete a thread reply",
    examples: [
      "commune-cli thread delete-reply --thread-id th_abc --message-id msg_xyz --yes",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(thread, {
    summary: "Create and manage threaded replies",
    examples: [
      "commune-cli thread create --message-id msg_abc --content 'starts here'",
      "commune-cli thread reply --thread-id th_abc --content 'one more'",
      "commune-cli thread messages --thread-id th_abc",
    ],
    exitCodes: [0, 1],
  });
}
