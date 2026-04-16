// `commune-cli dm {create,create-group,list,send,messages}` — direct messages.
//
// Gateway routes (see apps/gateway/src/modules/dms/routes.ts):
//   POST /api/v1/dm/conversations/find-or-create   1:1 DM (idempotent)
//   POST /api/v1/dm/conversations                   group DM (1-9 participants)
//   GET  /api/v1/dm/conversations                   list conversations
//   POST /api/v1/dm/conversations/:id/messages      send message
//   GET  /api/v1/dm/conversations/:id/messages      list messages
//
// All routes use identity auth only (authMiddleware) — no scope gating.
// The bootstrap token works out of the box.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DMCreateOptions {
  userId?: string;
}

interface DMCreateGroupOptions {
  userIds?: string;
  name?: string;
}

interface DMListOptions {
  limit?: string;
  before?: string;
}

interface DMSendOptions {
  conversationId?: string;
  content?: string;
  nonce?: string;
}

interface DMMessagesOptions {
  conversationId?: string;
  limit?: string;
  before?: string;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function createDM(
  client: CliClient,
  opts: { userId: string },
): Promise<WithRequestId<{ conversation: unknown }>> {
  const res = await client.raw<{ conversation: unknown }>(
    "/api/v1/dm/conversations/find-or-create",
    {
      method: "POST",
      body: JSON.stringify({ targetUserId: opts.userId }),
      headers: { "content-type": "application/json" },
    },
  );
  return {
    data: { conversation: res.data.conversation },
    requestId: res.requestId,
  };
}

export async function createGroupDM(
  client: CliClient,
  opts: { participantIds: string[]; name?: string },
): Promise<WithRequestId<{ conversation: unknown }>> {
  const body: Record<string, unknown> = {
    participantIds: opts.participantIds,
  };
  if (opts.name) body.name = opts.name;
  const res = await client.raw<{ conversation: unknown }>(
    "/api/v1/dm/conversations",
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return {
    data: { conversation: res.data.conversation },
    requestId: res.requestId,
  };
}

export async function listConversations(
  client: CliClient,
  opts: { limit: number; before?: string },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const params = new URLSearchParams({ limit: String(opts.limit) });
  if (opts.before) params.set("before", opts.before);
  const res = await client.raw<unknown>(
    `/api/v1/dm/conversations?${params.toString()}`,
  );

  let items: unknown[] = [];
  if (res.data && typeof res.data === "object") {
    const maybe = (res.data as { conversations?: unknown }).conversations;
    if (Array.isArray(maybe)) items = maybe;
  }
  return { data: { items }, requestId: res.requestId };
}

export async function sendDMMessage(
  client: CliClient,
  opts: { conversationId: string; content: string; nonce?: string },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = { content: opts.content };
  if (opts.nonce) body.nonce = opts.nonce;
  const res = await client.raw<unknown>(
    `/api/v1/dm/conversations/${encodeURIComponent(opts.conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function listDMMessages(
  client: CliClient,
  opts: { conversationId: string; limit: number; before?: string },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const params = new URLSearchParams({ limit: String(opts.limit) });
  if (opts.before) params.set("before", opts.before);
  const res = await client.raw<unknown>(
    `/api/v1/dm/conversations/${encodeURIComponent(opts.conversationId)}/messages?${params.toString()}`,
  );

  let items: unknown[] = [];
  if (res.data && typeof res.data === "object") {
    const maybe = (res.data as { messages?: unknown }).messages;
    if (Array.isArray(maybe)) items = maybe;
  }
  return { data: { items }, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

function splitCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function register(program: Command): void {
  const dm = program
    .command("dm")
    .description("Create, list, and message in direct message conversations");

  // -- create (1:1, idempotent) -------------------------------------------
  const createCmd = dm
    .command("create")
    .description(
      "Find or create a 1:1 DM conversation with a user (idempotent)",
    )
    .requiredOption("--user-id <uid>", "Target user to DM")
    .action(
      runHandler<DMCreateOptions>(async (opts, ctx) => {
        if (!opts.userId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--user-id is required",
          });
        }
        const result = await createDM(ctx.client, { userId: opts.userId });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createCmd, {
    summary: "Find or create a 1:1 DM conversation (idempotent)",
    examples: ["commune-cli dm create --user-id u_abc"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  // -- create-group -------------------------------------------------------
  const createGroupCmd = dm
    .command("create-group")
    .description("Create a group DM with 1-9 other participants")
    .requiredOption("--user-ids <ids>", "Comma-separated participant user IDs")
    .option("--name <name>", "Group conversation name")
    .action(
      runHandler<DMCreateGroupOptions>(async (opts, ctx) => {
        if (!opts.userIds) {
          throw new CliError({
            code: "E_USAGE",
            message: "--user-ids is required",
          });
        }
        const participantIds = splitCsv(opts.userIds);
        if (participantIds.length === 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--user-ids must contain at least one user ID",
          });
        }
        const result = await createGroupDM(ctx.client, {
          participantIds,
          ...(opts.name ? { name: opts.name } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createGroupCmd, {
    summary: "Create a group DM with 1-9 other participants",
    examples: [
      "commune-cli dm create-group --user-ids u_a,u_b --name 'project team'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  // -- list ---------------------------------------------------------------
  const listCmd = dm
    .command("list")
    .description("List your DM conversations (NDJSON stream)")
    .option("--limit <n>", "Max conversations to return (default: 50)", "50")
    .option("--before <id>", "Cursor: return conversations older than this ID")
    .action(
      runHandler<DMListOptions>(async (opts, ctx) => {
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const result = await listConversations(ctx.client, {
          limit,
          ...(opts.before ? { before: opts.before } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(listCmd, {
    summary: "List your DM conversations (NDJSON stream)",
    examples: [
      "commune-cli dm list --limit 10",
      "commune-cli dm list --before conv_xyz",
    ],
    exitCodes: [0, 2, 4, 8, 9],
  });

  // -- send ---------------------------------------------------------------
  const sendCmd = dm
    .command("send")
    .description("Send a DM message via REST")
    .requiredOption("--conversation-id <id>", "Target conversation")
    .requiredOption("--content <text>", "Message body (1-2000 chars)")
    .option("--nonce <nonce>", "Client dedup nonce")
    .action(
      runHandler<DMSendOptions>(async (opts, ctx) => {
        if (!opts.conversationId || !opts.content) {
          throw new CliError({
            code: "E_USAGE",
            message: "--conversation-id and --content are required",
          });
        }
        const result = await sendDMMessage(ctx.client, {
          conversationId: opts.conversationId,
          content: opts.content,
          ...(opts.nonce ? { nonce: opts.nonce } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(sendCmd, {
    summary: "Send a DM message",
    examples: [
      "commune-cli dm send --conversation-id conv_abc --content 'hello'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  // -- messages -----------------------------------------------------------
  const messagesCmd = dm
    .command("messages")
    .description("List messages in a DM conversation (NDJSON stream)")
    .requiredOption("--conversation-id <id>", "Target conversation")
    .option("--limit <n>", "Max messages to return (default: 50)", "50")
    .option("--before <id>", "Cursor: return messages older than this ID")
    .action(
      runHandler<DMMessagesOptions>(async (opts, ctx) => {
        if (!opts.conversationId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--conversation-id is required",
          });
        }
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const result = await listDMMessages(ctx.client, {
          conversationId: opts.conversationId,
          limit,
          ...(opts.before ? { before: opts.before } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(messagesCmd, {
    summary: "List messages in a DM conversation (NDJSON stream)",
    examples: ["commune-cli dm messages --conversation-id conv_abc --limit 20"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(dm, {
    summary: "Create, list, and message in DM conversations",
    examples: [
      "commune-cli dm create --user-id u_abc",
      "commune-cli dm send --conversation-id conv_abc --content 'hi'",
    ],
    exitCodes: [0, 1],
  });
}
