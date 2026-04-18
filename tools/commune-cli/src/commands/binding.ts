// F065: `commune-cli agent bind {create,list,delete}` — agent-binding CRUD.
//
// Gateway routes (apps/gateway/src/modules/agents/binding-routes.ts):
//   POST   /api/v1/servers/:serverId/agent-bindings                create
//   GET    /api/v1/servers/:serverId/agent-bindings                list
//   DELETE /api/v1/servers/:serverId/agent-bindings/:bindingId     delete
//
// Auth: JWT / API token with the `agents:manage` scope (enforced by
// `requireScope` on the gateway side). Response shape is the bare
// `AgentBinding` (create) or `AgentBinding[]` (list) — NOT the
// `{ok: true, value: T}` envelope used by artifact routes.

import { Option, type Command } from "commander";

import type { AgentBinding, BindingTargetType } from "@commune/types";

import {
  assertYesOrThrow,
  emitSuccess,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

// F065: widened to include "category" alongside the existing three targets.
// Runtime tuple mirrors `BindingTargetType` in `@commune/types` so commander's
// `.choices(...)` validation matches the shared union.
const BINDING_TARGETS: readonly BindingTargetType[] = [
  "channel",
  "thread",
  "dm",
  "category",
];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface BindCreateOptions {
  serverId?: string;
  agentId?: string;
  target?: string;
  targetId?: string;
  priority?: string;
  enabled?: boolean;
  requireMentionOverride?: boolean;
}

interface BindListOptions {
  serverId?: string;
  agentId?: string;
  target?: string;
  targetId?: string;
}

interface BindDeleteOptions {
  serverId?: string;
  yes?: boolean;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests)
// ---------------------------------------------------------------------------

export async function createBinding(
  client: CliClient,
  opts: {
    serverId: string;
    agentId: string;
    targetType: BindingTargetType;
    targetId: string;
    priority?: number;
    enabled?: boolean;
    requireMentionOverride?: boolean | null;
  },
): Promise<WithRequestId<{ binding: AgentBinding }>> {
  const body: Record<string, unknown> = {
    agentId: opts.agentId,
    targetType: opts.targetType,
    targetId: opts.targetId,
  };
  if (opts.priority !== undefined) body.priority = opts.priority;
  if (opts.enabled !== undefined) body.enabled = opts.enabled;
  if (opts.requireMentionOverride !== undefined) {
    body.requireMentionOverride = opts.requireMentionOverride;
  }
  const res = await client.raw<AgentBinding>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/agent-bindings`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: { binding: res.data }, requestId: res.requestId };
}

export async function listBindings(
  client: CliClient,
  opts: {
    serverId: string;
    agentId?: string;
    targetType?: BindingTargetType;
    targetId?: string;
  },
): Promise<WithRequestId<{ items: AgentBinding[] }>> {
  const params = new URLSearchParams();
  if (opts.agentId) params.set("agentId", opts.agentId);
  if (opts.targetType) params.set("targetType", opts.targetType);
  if (opts.targetId) params.set("targetId", opts.targetId);
  const qs = params.toString();
  const res = await client.raw<AgentBinding[] | { bindings?: AgentBinding[] }>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/agent-bindings${
      qs ? `?${qs}` : ""
    }`,
  );
  // Tolerate both `AgentBinding[]` (current gateway shape) and a future
  // `{bindings: [...]}` wrapper — mirrors the defensive unwrap in
  // `channel.ts::listServerChannels`.
  let items: AgentBinding[] = [];
  if (Array.isArray(res.data)) {
    items = res.data;
  } else if (res.data && typeof res.data === "object") {
    const maybe = (res.data as { bindings?: AgentBinding[] }).bindings;
    if (Array.isArray(maybe)) items = maybe;
  }
  return { data: { items }, requestId: res.requestId };
}

export async function deleteBinding(
  client: CliClient,
  opts: { serverId: string; bindingId: string },
): Promise<WithRequestId<{ id: string; deleted: true }>> {
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/agent-bindings/${encodeURIComponent(opts.bindingId)}`,
    { method: "DELETE" },
  );
  return {
    data: { id: opts.bindingId, deleted: true },
    requestId: res.requestId,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(parent: Command): void {
  const bind = parent
    .command("bind")
    .description("Create, list, and delete agent bindings (F060 / F065)");

  // -- create -------------------------------------------------------------
  const createCmd = bind
    .command("create")
    .description("Bind an agent to a target (channel / thread / dm / category)")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--agent-id <id>", "Agent actor ID (the bound agent)")
    .addOption(
      new Option(
        "--target <type>",
        `Binding target type: ${BINDING_TARGETS.join(" | ")}`,
      )
        .choices([...BINDING_TARGETS])
        .makeOptionMandatory(true),
    )
    .requiredOption(
      "--target-id <id>",
      "Target ID (channel / thread / dm conversation / category UUID)",
    )
    .option("--priority <n>", "Binding priority 0-100 (default: 0)")
    .option(
      "--no-enabled",
      "Create the binding but leave it disabled (default: enabled)",
    )
    .option(
      "--require-mention-override",
      "Force mention-only trigger for this binding (overrides the agent default)",
    )
    .option(
      "--no-require-mention-override",
      "Force respond-without-mention for this binding (overrides the agent default)",
    )
    .action(
      runHandler<BindCreateOptions>(async (opts, ctx) => {
        if (!opts.agentId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--agent-id is required",
          });
        }
        if (!opts.target || !opts.targetId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--target and --target-id are required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const targetType = opts.target as BindingTargetType;

        let priority: number | undefined;
        if (opts.priority !== undefined) {
          priority = Number.parseInt(opts.priority, 10);
          if (!Number.isFinite(priority) || priority < 0 || priority > 100) {
            throw new CliError({
              code: "E_USAGE",
              message: "--priority must be an integer in [0, 100]",
            });
          }
        }

        const result = await createBinding(ctx.client, {
          serverId,
          agentId: opts.agentId,
          targetType,
          targetId: opts.targetId,
          ...(priority !== undefined ? { priority } : {}),
          // Commander turns `--no-enabled` into `enabled: false`; omit when
          // undefined so the gateway default (enabled: true) kicks in.
          ...(opts.enabled === false ? { enabled: false } : {}),
          ...(opts.requireMentionOverride !== undefined
            ? { requireMentionOverride: opts.requireMentionOverride }
            : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createCmd, {
    summary: "Bind an agent to a channel / thread / dm / category",
    examples: [
      "commune-cli agent bind create --agent-id u_agent --target channel --target-id ch_abc",
      "commune-cli agent bind create --agent-id u_agent --target category --target-id cat_abc",
    ],
    exitCodes: [0, 2, 3, 4, 5, 6, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- list ---------------------------------------------------------------
  const listCmd = bind
    .command("list")
    .description("List agent bindings on a server (NDJSON stream)")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option("--agent-id <id>", "Filter by agent actor ID")
    .addOption(
      new Option(
        "--target <type>",
        `Filter by target type: ${BINDING_TARGETS.join(" | ")}`,
      ).choices([...BINDING_TARGETS]),
    )
    .option("--target-id <id>", "Filter by exact target ID")
    .action(
      runHandler<BindListOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const targetType = opts.target as BindingTargetType | undefined;
        const result = await listBindings(ctx.client, {
          serverId,
          ...(opts.agentId ? { agentId: opts.agentId } : {}),
          ...(targetType ? { targetType } : {}),
          ...(opts.targetId ? { targetId: opts.targetId } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(listCmd, {
    summary: "List agent bindings on a server",
    examples: [
      "commune-cli agent bind list",
      "commune-cli agent bind list --target category",
    ],
    exitCodes: [0, 4, 5, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- delete -------------------------------------------------------------
  const deleteCmd = bind
    .command("delete")
    .description("Delete an agent binding by ID (destructive — requires --yes)")
    .argument("<bindingId>", "Agent binding ID")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<BindDeleteOptions>(async (opts, ctx, cmd) => {
        const bindingId = cmd.args[0];
        if (!bindingId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<bindingId> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to delete without --yes",
          hint: "`agent bind delete` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli agent bind delete",
        });
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await deleteBinding(ctx.client, {
          serverId,
          bindingId,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(deleteCmd, {
    summary: "Delete an agent binding",
    examples: ["commune-cli agent bind delete bnd_abc --yes"],
    exitCodes: [0, 2, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  withMeta(bind, {
    summary: "Create, list, and delete agent bindings",
    examples: [
      "commune-cli agent bind create --agent-id u_agent --target category --target-id cat_abc",
      "commune-cli agent bind list",
      "commune-cli agent bind delete bnd_abc --yes",
    ],
    exitCodes: [0, 1],
  });
}
