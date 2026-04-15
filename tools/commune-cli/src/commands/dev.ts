// `commune-cli dev {bootstrap,reset,impersonate}`
//
// The bootstrap subcommand is the headline feature: one command to provision
// an entire e2e environment. See lib/bootstrap.ts for the state machine.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";
import { runBootstrap, BOOTSTRAP_TOKEN_NAME } from "../lib/bootstrap";
import { clearProfile, loadProfile } from "../lib/profile";

interface DevBootstrapOptions {
  fresh?: boolean;
  profile?: string;
}

interface DevResetOptions {
  profile?: string;
}

export function register(program: Command): void {
  const dev = program
    .command("dev")
    .description(
      "Developer workflows: bootstrap an environment, reset, impersonate",
    );

  const bootstrapCmd = dev
    .command("bootstrap")
    .description(
      "Provision a full e2e environment (users, token, server, channel). Idempotent.",
    )
    .option("--fresh", "Run `dev reset` first to wipe any prior state")
    .option(
      "--profile <name>",
      "Profile to write credentials into (default: dev)",
    )
    .action(
      runHandler<DevBootstrapOptions>(async (opts, ctx) => {
        if (!ctx.devBootstrapToken) {
          throw new CliError({
            code: "E_AUTH",
            message: "DEV_BOOTSTRAP_TOKEN is required for `dev bootstrap`",
            hint: "Export DEV_BOOTSTRAP_TOKEN on your gateway AND set COMMUNE_DEV_BOOTSTRAP_TOKEN (or pass --dev-token) for the CLI.",
          });
        }
        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        if (opts.fresh) {
          await runResetState(ctx, profileName);
        }
        const result = await runBootstrap({
          devBootstrapToken: ctx.devBootstrapToken,
          apiUrl: ctx.profile.apiUrl,
          profileName,
          fresh: opts.fresh,
        });
        emitSuccess(result);
      }),
    );

  withMeta(bootstrapCmd, {
    summary:
      "Provision a full e2e environment (users, token, server, channel). Idempotent.",
    examples: [
      "commune-cli dev bootstrap",
      "commune-cli dev bootstrap --fresh",
    ],
    exitCodes: [0, 1, 4, 8, 9],
  });

  const resetCmd = dev
    .command("reset")
    .description(
      "Tear down the bootstrap state (deletes server, revokes bootstrap token, clears profile)",
    )
    .option("--profile <name>", "Profile to reset (default: active)")
    .action(
      runHandler<DevResetOptions>(async (opts, ctx) => {
        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        const summary = await runResetState(ctx, profileName);
        emitSuccess(summary);
      }),
    );

  withMeta(resetCmd, {
    summary: "Tear down the bootstrap state and clear the profile",
    examples: ["commune-cli dev reset"],
    exitCodes: [0, 1, 4, 8, 9],
  });

  const impersonateCmd = dev
    .command("impersonate")
    .description(
      "Print profile snippet for the named user (requires session auth)",
    )
    .argument("<emailOrUsername>", "Email or username to impersonate")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const target = cmd.args[0];
        if (!target) {
          throw new CliError({
            code: "E_USAGE",
            message: "emailOrUsername argument is required",
          });
        }
        // MVP: this is a hint-only output — the gateway doesn't expose a real
        // impersonation endpoint today. Surface a copy-paste profile block so
        // the human can fill in the token themselves after logging in.
        emitSuccess({
          target,
          note: "Impersonation is not implemented in MVP. Run `commune-cli auth login --email <target> --password <password> --profile <name>` manually to create a profile for this user.",
          template: {
            profile: "custom",
            apiUrl: ctx.profile.apiUrl,
            userId: "<fill in after login>",
            email: target,
            token: "<cmc_... or JWT from login>",
          },
        });
      }),
    );

  withMeta(impersonateCmd, {
    summary: "Print a profile template for the named user",
    examples: ["commune-cli dev impersonate e2e-human@test.local"],
    exitCodes: [0, 2],
  });

  withMeta(dev, {
    summary: "Developer workflows: bootstrap, reset, impersonate",
    examples: ["commune-cli dev bootstrap"],
    exitCodes: [0, 1],
  });
}

/**
 * Best-effort teardown of bootstrap state. We:
 *   1. Look up the bootstrap server in the profile and DELETE it if found.
 *   2. Revoke any `commune-cli-bootstrap` API token.
 *   3. Clear the profile entry so subsequent commands default to anon.
 *
 * None of these steps are fatal individually — if the server is already
 * gone, we continue.
 */
async function runResetState(
  ctx: {
    client: import("../lib/client").CliClient;
    profile: { apiUrl: string };
  },
  profileName: string,
): Promise<{
  profile: string;
  deletedServer: string | null;
  revokedTokens: string[];
  cleared: boolean;
}> {
  const loaded = await loadProfile(profileName);
  let deletedServer: string | null = null;
  const revokedTokens: string[] = [];

  if (loaded?.entry.bootstrapServerId) {
    try {
      await ctx.client.raw<unknown>(
        `/api/v1/servers/${encodeURIComponent(loaded.entry.bootstrapServerId)}`,
        { method: "DELETE" },
      );
      deletedServer = loaded.entry.bootstrapServerId;
    } catch (err) {
      if (!(err instanceof CliError && err.code === "E_NOT_FOUND")) {
        // Non-fatal — continue.
      }
    }
  }

  // Revoke any matching API token.
  if (loaded?.entry.token) {
    try {
      const list = await ctx.client.raw<{
        value?: Array<{ id: string; name: string }>;
      }>("/api/v1/tokens");
      const candidates = list.data?.value ?? [];
      for (const t of candidates) {
        if (t.name === BOOTSTRAP_TOKEN_NAME) {
          try {
            await ctx.client.raw<unknown>(
              `/api/v1/tokens/${encodeURIComponent(t.id)}`,
              { method: "DELETE" },
            );
            revokedTokens.push(t.id);
          } catch {
            // Non-fatal
          }
        }
      }
    } catch {
      // No token list access (probably because the stored token was
      // already revoked) — continue to clear the profile.
    }
  }

  // Clear the profile entirely.
  await clearProfile(profileName);

  return {
    profile: profileName,
    deletedServer,
    revokedTokens,
    cleared: true,
  };
}
