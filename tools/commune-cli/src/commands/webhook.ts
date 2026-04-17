// `commune-cli webhook {create,list,rotate,test,deliveries}` — manage inbound webhooks.
//
// Gateway routes (see apps/gateway/src/modules/webhooks/routes.ts):
//   POST /api/v1/servers/:serverId/webhooks                           create
//   GET  /api/v1/servers/:serverId/webhooks                           list
//   POST /api/v1/servers/:serverId/webhooks/:webhookId/regenerate     rotate
//   POST /api/v1/servers/:serverId/webhooks/:webhookId/test           test
//   GET  /api/v1/servers/:serverId/webhooks/:webhookId/deliveries     deliveries
//
// Auth: MANAGE_SERVER permission bit (not scope-gated). The bootstrap
// user owns the server and has full permissions.
//
// IMPORTANT: `webhook create` and `webhook rotate` return the raw token
// ONCE. The gateway stores only the hash — the token is never recoverable.

import { Option, type Command } from "commander";
import {
  assertYesOrThrow,
  emitSuccess,
  resolveChannelId,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WebhookCreateOptions {
  serverId?: string;
  channelId?: string;
  name?: string;
  type?: string;
}

interface WebhookListOptions {
  serverId?: string;
}

interface WebhookIdOptions {
  serverId?: string;
  webhookId?: string;
}

interface WebhookRotateOptions extends WebhookIdOptions {
  yes?: boolean;
}

interface WebhookDeliveriesOptions {
  serverId?: string;
  webhookId?: string;
  limit?: string;
  offset?: string;
}

const VALID_TYPES = [
  "generic",
  "alertmanager",
  "grafana",
  "github",
  "gitlab",
] as const;

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function createWebhook(
  client: CliClient,
  opts: {
    serverId: string;
    channelId: string;
    name: string;
    webhookType?: string;
  },
): Promise<WithRequestId<{ webhook: unknown; token: string; url: string }>> {
  const body: Record<string, unknown> = {
    name: opts.name,
    channelId: opts.channelId,
  };
  if (opts.webhookType) body.webhookType = opts.webhookType;
  const res = await client.raw<{
    webhook: unknown;
    token: string;
    url: string;
  }>(`/api/v1/servers/${encodeURIComponent(opts.serverId)}/webhooks`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  return {
    data: {
      webhook: res.data.webhook,
      token: res.data.token,
      url: res.data.url,
    },
    requestId: res.requestId,
  };
}

export async function listWebhooks(
  client: CliClient,
  opts: { serverId: string },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/webhooks`,
  );
  const items = Array.isArray(res.data) ? res.data : [];
  return { data: { items }, requestId: res.requestId };
}

export async function rotateWebhook(
  client: CliClient,
  opts: { serverId: string; webhookId: string },
): Promise<WithRequestId<{ token: string; url: string }>> {
  const res = await client.raw<{ token: string; url: string }>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/webhooks/${encodeURIComponent(opts.webhookId)}/regenerate`,
    { method: "POST" },
  );
  return {
    data: { token: res.data.token, url: res.data.url },
    requestId: res.requestId,
  };
}

export async function testWebhook(
  client: CliClient,
  opts: { serverId: string; webhookId: string },
): Promise<WithRequestId<{ messageId: string }>> {
  const res = await client.raw<{ messageId: string }>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/webhooks/${encodeURIComponent(opts.webhookId)}/test`,
    { method: "POST" },
  );
  return {
    data: { messageId: res.data.messageId },
    requestId: res.requestId,
  };
}

export async function listDeliveries(
  client: CliClient,
  opts: { serverId: string; webhookId: string; limit: number; offset?: number },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const params = new URLSearchParams({ limit: String(opts.limit) });
  if (opts.offset !== undefined && opts.offset > 0) {
    params.set("offset", String(opts.offset));
  }
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/webhooks/${encodeURIComponent(opts.webhookId)}/deliveries?${params.toString()}`,
  );
  const items = Array.isArray(res.data) ? res.data : [];
  return { data: { items }, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const webhook = program
    .command("webhook")
    .description("Create, inspect, and test inbound webhooks");

  // -- create -------------------------------------------------------------
  const createCmd = webhook
    .command("create")
    .description(
      "Create a webhook for a channel. The raw token is shown ONCE — save it immediately.",
    )
    .option(
      "--server-id <id>",
      "Server to create the webhook in (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option(
      "--channel-id <id>",
      "Channel to post webhook messages to (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .requiredOption("--name <name>", "Webhook name (1-64 chars)")
    .addOption(
      new Option(
        "--type <type>",
        `Webhook type: ${VALID_TYPES.join(" | ")} (default: generic)`,
      ).choices([...VALID_TYPES]),
    )
    .action(
      runHandler<WebhookCreateOptions>(async (opts, ctx) => {
        if (!opts.name) {
          throw new CliError({
            code: "E_USAGE",
            message: "--name is required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const channelId = resolveChannelId(opts.channelId, ctx);
        const result = await createWebhook(ctx.client, {
          serverId,
          channelId,
          name: opts.name,
          ...(opts.type ? { webhookType: opts.type } : {}),
        });
        emitSuccess(result.data, {
          requestId: result.requestId,
          warnings: [
            "The raw token is shown ONCE. Save it now — it cannot be recovered later.",
          ],
        });
      }),
    );
  withMeta(createCmd, {
    summary: "Create a webhook (token shown ONCE — save immediately)",
    examples: [
      "commune-cli webhook create --server-id srv_abc --channel-id ch_1 --name alerts",
      "commune-cli webhook create --server-id srv_abc --channel-id ch_1 --name grafana-hook --type grafana",
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id", "--channel-id"]),
  });

  // -- list ---------------------------------------------------------------
  const listCmd = webhook
    .command("list")
    .description("List all webhooks in a server (NDJSON stream)")
    .option(
      "--server-id <id>",
      "Server to list webhooks for (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .action(
      runHandler<WebhookListOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await listWebhooks(ctx.client, { serverId });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(listCmd, {
    summary: "List all webhooks in a server (NDJSON stream)",
    examples: ["commune-cli webhook list --server-id srv_abc"],
    exitCodes: [0, 2, 4, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- rotate -------------------------------------------------------------
  const rotateCmd = webhook
    .command("rotate")
    .description(
      "Regenerate the webhook secret. Old token is invalidated immediately. New token shown ONCE.",
    )
    .option(
      "--server-id <id>",
      "Server containing the webhook (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--webhook-id <id>", "Webhook to rotate")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<WebhookRotateOptions>(async (opts, ctx) => {
        if (!opts.webhookId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--webhook-id is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to rotate the webhook secret without --yes",
          hint: "`webhook rotate` invalidates the current token immediately — re-run with --yes to confirm.",
          commandName: "commune-cli webhook rotate",
        });
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await rotateWebhook(ctx.client, {
          serverId,
          webhookId: opts.webhookId,
        });
        emitSuccess(result.data, {
          requestId: result.requestId,
          warnings: [
            "The old token is now invalid. Save the new token — it cannot be recovered later.",
          ],
        });
      }),
    );
  withMeta(rotateCmd, {
    summary: "Regenerate the webhook secret (new token shown ONCE)",
    examples: [
      "commune-cli webhook rotate --server-id srv_abc --webhook-id wh_1 --yes",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- test ---------------------------------------------------------------
  const testCmd = webhook
    .command("test")
    .description(
      "Send a test payload through the webhook pipeline (creates a real message)",
    )
    .option(
      "--server-id <id>",
      "Server containing the webhook (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--webhook-id <id>", "Webhook to test")
    .action(
      runHandler<WebhookIdOptions>(async (opts, ctx) => {
        if (!opts.webhookId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--webhook-id is required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await testWebhook(ctx.client, {
          serverId,
          webhookId: opts.webhookId,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(testCmd, {
    summary: "Send a test payload through the webhook (creates a real message)",
    examples: [
      "commune-cli webhook test --server-id srv_abc --webhook-id wh_1",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- deliveries ---------------------------------------------------------
  const deliveriesCmd = webhook
    .command("deliveries")
    .description("List delivery history for a webhook (NDJSON stream)")
    .option(
      "--server-id <id>",
      "Server containing the webhook (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--webhook-id <id>", "Webhook to inspect")
    .option("--limit <n>", "Max deliveries to return (default: 50)", "50")
    .option("--offset <n>", "Skip this many deliveries (default: 0)", "0")
    .action(
      runHandler<WebhookDeliveriesOptions>(async (opts, ctx) => {
        if (!opts.webhookId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--webhook-id is required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const offset = Number.parseInt(opts.offset ?? "0", 10);
        if (!Number.isFinite(offset) || offset < 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--offset must be a non-negative integer",
          });
        }
        const result = await listDeliveries(ctx.client, {
          serverId,
          webhookId: opts.webhookId,
          limit,
          ...(offset > 0 ? { offset } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(deliveriesCmd, {
    summary: "List delivery history for a webhook (NDJSON stream)",
    examples: [
      "commune-cli webhook deliveries --server-id srv_abc --webhook-id wh_1 --limit 10",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  withMeta(webhook, {
    summary: "Create, inspect, and test inbound webhooks",
    examples: [
      "commune-cli webhook create --server-id srv_abc --channel-id ch_1 --name alerts",
      "commune-cli webhook list --server-id srv_abc",
    ],
    exitCodes: [0, 1],
  });
}
