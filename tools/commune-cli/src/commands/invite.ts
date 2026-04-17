// `commune-cli invite {preview,join,create}` — invite lifecycle.
//
// Closes the F001 17-curl chain's invite leg (DESIGN §1): multi-user
// bootstraps no longer need hand-rolled curl. `preview` hits the public
// lookup route and therefore tolerates a missing bearer token; `join` and
// `create` both require auth. No destructive ops in this noun — an invite
// carries no user state, so joining/creating are additive and skip I10.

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

// `preview` and `join` take only a positional `<code>` — `runHandler<O>()`
// still needs an object shape, so we reuse a single empty record type.
type NoOpts = Record<string, never>;

interface InviteCreateOptions {
  serverId?: string;
  maxUses?: string;
  expiresIn?: string;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function previewInvite(
  client: CliClient,
  code: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/invites/${encodeURIComponent(code)}`,
  );
  return { data: res.data, requestId: res.requestId };
}

export async function joinInvite(
  client: CliClient,
  code: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/invites/${encodeURIComponent(code)}/join`,
    { method: "POST" },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function createInvite(
  client: CliClient,
  opts: { serverId: string; maxUses?: number; expiresIn?: number },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = {};
  if (opts.maxUses !== undefined) body.maxUses = opts.maxUses;
  if (opts.expiresIn !== undefined) body.expiresIn = opts.expiresIn;
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/invites`,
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

function parsePositiveInt(raw: string, flagName: string): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new CliError({
      code: "E_USAGE",
      message: `${flagName} must be a positive integer`,
    });
  }
  return n;
}

export function register(program: Command): void {
  const invite = program
    .command("invite")
    .description("Preview, join, and create server invites");

  const previewCmd = invite
    .command("preview")
    .description(
      "Look up an invite's server + expiry (public, no auth required)",
    )
    .argument("<code>", "Invite code to inspect")
    .action(
      runHandler<NoOpts>(async (_opts, ctx, cmd) => {
        const code = cmd.args[0];
        if (!code) {
          throw new CliError({
            code: "E_USAGE",
            message: "Invite code is required",
          });
        }
        const result = await previewInvite(ctx.client, code);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(previewCmd, {
    summary: "Look up an invite's server + expiry (public, no auth required)",
    examples: [
      "commune-cli invite preview abc123",
      "commune-cli invite preview abc123 --json",
    ],
    // 4 (E_AUTH) is absent: the route is public via markPublic(). 6
    // (E_CONFLICT) absent: preview never writes. 3 covers both
    // INVITE_EXPIRED and INVITE_EXHAUSTED (gateway returns 400).
    exitCodes: [0, 2, 3, 5, 7, 8, 9],
  });

  const joinCmd = invite
    .command("join")
    .description("Join a server using an invite code")
    .argument("<code>", "Invite code to redeem")
    .action(
      runHandler<NoOpts>(async (_opts, ctx, cmd) => {
        const code = cmd.args[0];
        if (!code) {
          throw new CliError({
            code: "E_USAGE",
            message: "Invite code is required",
          });
        }
        const result = await joinInvite(ctx.client, code);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(joinCmd, {
    summary: "Join a server using an invite code",
    // 6 (E_CONFLICT) covers ALREADY_MEMBER; 3 covers INVITE_EXPIRED /
    // INVITE_EXHAUSTED; 7 is possible via the gateway's generic limiter.
    examples: ["commune-cli invite join abc123"],
    exitCodes: [0, 2, 3, 4, 5, 6, 7, 8, 9],
  });

  const createCmd = invite
    .command("create")
    .description("Mint a new invite code for a server you are a member of")
    .option(
      "--server-id <id>",
      "Server to create the invite for (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option(
      "--max-uses <n>",
      "Maximum number of times the invite can be redeemed (omit for unlimited)",
    )
    .option(
      "--expires-in <seconds>",
      "Seconds until the invite expires (1-604800, i.e. up to 7 days; omit for no expiry)",
    )
    .action(
      runHandler<InviteCreateOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const maxUses =
          opts.maxUses !== undefined
            ? parsePositiveInt(opts.maxUses, "--max-uses")
            : undefined;
        const expiresIn =
          opts.expiresIn !== undefined
            ? parsePositiveInt(opts.expiresIn, "--expires-in")
            : undefined;
        const result = await createInvite(ctx.client, {
          serverId,
          ...(maxUses !== undefined ? { maxUses } : {}),
          ...(expiresIn !== undefined ? { expiresIn } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(createCmd, {
    summary: "Mint a new invite code for a server",
    examples: [
      "commune-cli invite create --server-id srv_abc",
      "commune-cli invite create --server-id srv_abc --max-uses 10 --expires-in 86400",
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  withMeta(invite, {
    summary: "Preview, join, and create server invites",
    examples: [
      "commune-cli invite preview abc123",
      "commune-cli invite create --server-id srv_abc --max-uses 5",
    ],
    exitCodes: [0, 1],
  });
}
