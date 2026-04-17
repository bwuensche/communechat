// `commune-cli token {create,list,revoke}` — API token management (F045b).
//
// Tokens created here are `cmc_*` bearer tokens stored server-side as
// SHA-256 hashes. The raw value is returned exactly once on create — if
// the caller loses it they must revoke + recreate. We surface it in the
// envelope so agents can capture it with jq.

import type { Command } from "commander";
import {
  assertYesOrThrow,
  emitSuccess,
  runHandler,
  withMeta,
} from "./_helpers";
import { CliError } from "../lib/errors";
import { writeStream } from "../lib/output";
import type { CliClient, WithRequestId } from "../lib/client";

interface TokenCreateOptions {
  name?: string;
  scopes?: string;
  expiresDays?: string;
}

interface TokenRevokeOptions {
  yes?: boolean;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function createToken(
  client: CliClient,
  opts: { name: string; scopes: string; expiresDays?: string },
): Promise<WithRequestId<unknown>> {
  const scopeList = (opts.scopes ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (scopeList.length === 0) {
    throw new CliError({
      code: "E_USAGE",
      message: "--scopes must contain at least one scope",
    });
  }
  const body: Record<string, unknown> = {
    name: opts.name,
    scopes: scopeList,
  };
  if (opts.expiresDays) {
    const days = Number.parseInt(opts.expiresDays, 10);
    if (!Number.isFinite(days) || days <= 0) {
      throw new CliError({
        code: "E_USAGE",
        message: "--expires-days must be a positive integer",
      });
    }
    body.expiresInDays = days;
  }
  const res = await client.raw<unknown>("/api/v1/tokens", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  return { data: res.data, requestId: res.requestId };
}

export async function listTokens(
  client: CliClient,
): Promise<WithRequestId<{ items: unknown[] }>> {
  const res = await client.raw<unknown>("/api/v1/tokens");
  const payload = res.data as { value?: unknown };
  const items = Array.isArray(payload?.value)
    ? (payload.value as unknown[])
    : Array.isArray(res.data)
      ? (res.data as unknown[])
      : [];
  return { data: { items }, requestId: res.requestId };
}

export async function revokeToken(
  client: CliClient,
  tokenId: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/tokens/${encodeURIComponent(tokenId)}`,
    { method: "DELETE" },
  );
  return { data: res.data, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const token = program
    .command("token")
    .description("Create, list, and revoke API tokens (cmc_* bearer tokens)");

  const createCmd = token
    .command("create")
    .description("Create a new API token. The raw token is returned only once.")
    .requiredOption("--name <name>", "Human-readable label (1-64 chars)")
    .requiredOption(
      "--scopes <scopes>",
      "Comma-separated scope list (e.g. messages:send,messages:read,ws:connect)",
    )
    .option(
      "--expires-days <days>",
      "Expire the token after N days (omit for no expiry)",
    )
    .action(
      runHandler<TokenCreateOptions>(async (opts, ctx) => {
        const result = await createToken(ctx.client, {
          name: opts.name!,
          scopes: opts.scopes ?? "",
          expiresDays: opts.expiresDays,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(createCmd, {
    summary: "Create a new API token. The raw token is returned only once.",
    examples: [
      "commune-cli token create --name ci-bot --scopes messages:send,messages:read",
      "commune-cli token create --name short-lived --scopes ws:connect --expires-days 7",
    ],
    exitCodes: [0, 2, 3, 4, 7, 8, 9],
  });

  const listCmd = token
    .command("list")
    .description("List all active API tokens for the authenticated user")
    .action(
      runHandler(async (_opts, ctx) => {
        const result = await listTokens(ctx.client);
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );

  withMeta(listCmd, {
    summary: "List all active API tokens for the authenticated user",
    examples: ["commune-cli token list", "commune-cli token list --json"],
    exitCodes: [0, 4, 8, 9],
    streaming: true,
  });

  const revokeCmd = token
    .command("revoke")
    .description("Revoke an API token by ID (soft-deletes it)")
    .argument("<tokenId>", "ID of the token to revoke")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<TokenRevokeOptions>(async (opts, ctx, cmd) => {
        const tokenId = cmd.args[0];
        if (!tokenId) {
          throw new CliError({
            code: "E_USAGE",
            message: "Token ID is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to revoke without --yes",
          hint: "`token revoke` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli token revoke",
        });
        const result = await revokeToken(ctx.client, tokenId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(revokeCmd, {
    summary: "Revoke an API token by ID",
    examples: ["commune-cli token revoke tok_abc123 --yes"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(token, {
    summary: "Create, list, and revoke API tokens",
    examples: [
      "commune-cli token list",
      "commune-cli token create --name x --scopes messages:send",
    ],
    exitCodes: [0, 1],
  });
}
