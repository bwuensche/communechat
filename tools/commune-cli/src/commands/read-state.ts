// `commune-cli read-state {get,mark,unread}` — per-channel read state.
//
// Gateway routes (see apps/gateway/src/modules/read-state/routes.ts):
//   GET  /api/v1/channels/:channelId/read-state       current read state
//   PUT  /api/v1/channels/:channelId/read-state       mark read (optionally up to a messageId)
//   GET  /api/v1/servers/:serverId/unread-counts      per-channel unread + mention counts
//
// All routes gate on VIEW_CHANNELS (or IS_MEMBER for unread-counts) via
// `authMiddleware`. Responses use the result envelope `{ok: true, value: ...}`.

import type { Command } from "commander";

import {
  emitSuccess,
  resolveChannelId,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  unwrapResult,
  withMeta,
  type ResultEnvelope,
} from "./_helpers";
import { writeStream } from "../lib/output";
import type { CliClient, WithRequestId } from "../lib/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ReadStateGetOptions {
  channelId?: string;
}

interface ReadStateMarkOptions {
  channelId?: string;
  upToMessageId?: string;
}

interface ReadStateUnreadOptions {
  serverId?: string;
}

// Minimal gateway shapes — pass through to callers as-is.
interface ReadStateValue {
  channelId: string;
  userId: string;
  lastReadAt: string;
  lastReadMessageId: string | null;
}

interface UnreadCount {
  channelId: string;
  unreadCount: number;
  hasUnread: boolean;
  mentionCount: number;
  hasMention: boolean;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function getReadState(
  client: CliClient,
  opts: { channelId: string },
): Promise<WithRequestId<{ readState: ReadStateValue | null }>> {
  const res = await client.raw<ResultEnvelope<ReadStateValue | null>>(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/read-state`,
  );
  return {
    data: { readState: unwrapResult<ReadStateValue | null>(res.data) },
    requestId: res.requestId,
  };
}

export async function markRead(
  client: CliClient,
  opts: { channelId: string; upToMessageId?: string },
): Promise<WithRequestId<{ readState: ReadStateValue }>> {
  const body = opts.upToMessageId ? { upToMessageId: opts.upToMessageId } : {};
  const res = await client.raw<ResultEnvelope<ReadStateValue>>(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/read-state`,
    {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return {
    data: { readState: unwrapResult<ReadStateValue>(res.data) },
    requestId: res.requestId,
  };
}

export async function listUnreadCounts(
  client: CliClient,
  opts: { serverId: string },
): Promise<WithRequestId<{ items: UnreadCount[] }>> {
  const res = await client.raw<ResultEnvelope<UnreadCount[]>>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/unread-counts`,
  );
  const unwrapped = unwrapResult<unknown>(res.data);
  const items = Array.isArray(unwrapped) ? (unwrapped as UnreadCount[]) : [];
  return { data: { items }, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const rs = program
    .command("read-state")
    .description("Get and update per-channel read state + unread counts");

  // -- get ----------------------------------------------------------------
  const getCmd = rs
    .command("get")
    .description("Get the caller's read state for a channel")
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .action(
      runHandler<ReadStateGetOptions>(async (opts, ctx) => {
        const channelId = resolveChannelId(opts.channelId, ctx);
        const result = await getReadState(ctx.client, { channelId });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(getCmd, {
    summary: "Get the caller's read state for a channel",
    examples: [
      "commune-cli read-state get",
      "commune-cli read-state get --channel-id ch_abc",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  // -- mark ---------------------------------------------------------------
  const markCmd = rs
    .command("mark")
    .description(
      "Mark a channel as read up to a message ID (or up to latest if omitted)",
    )
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .option(
      "--up-to-message-id <id>",
      "Mark read up to this message ID (omit to mark the entire channel read)",
    )
    .action(
      runHandler<ReadStateMarkOptions>(async (opts, ctx) => {
        const channelId = resolveChannelId(opts.channelId, ctx);
        const result = await markRead(ctx.client, {
          channelId,
          ...(opts.upToMessageId ? { upToMessageId: opts.upToMessageId } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(markCmd, {
    summary: "Mark a channel as read",
    examples: [
      "commune-cli read-state mark",
      "commune-cli read-state mark --channel-id ch_abc --up-to-message-id msg_xyz",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  // -- unread -------------------------------------------------------------
  const unreadCmd = rs
    .command("unread")
    .description(
      "List per-channel unread + mention counts for a server (NDJSON stream)",
    )
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .action(
      runHandler<ReadStateUnreadOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await listUnreadCounts(ctx.client, { serverId });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(unreadCmd, {
    summary: "List per-channel unread + mention counts for a server",
    examples: [
      "commune-cli read-state unread",
      "commune-cli read-state unread --server-id srv_abc",
    ],
    exitCodes: [0, 2, 4, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  withMeta(rs, {
    summary: "Per-channel read state and unread counts",
    examples: [
      "commune-cli read-state get",
      "commune-cli read-state mark --up-to-message-id msg_xyz",
      "commune-cli read-state unread",
    ],
    exitCodes: [0, 1],
  });
}
