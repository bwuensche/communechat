// `commune-cli dev {bootstrap,reset,impersonate}`
//
// The bootstrap subcommand is the headline feature: one command to provision
// an entire e2e environment. See lib/bootstrap.ts for the state machine.

import type { Command } from "commander";
import {
  assertYesOrThrow,
  emitSuccess,
  runHandler,
  withMeta,
} from "./_helpers";
import { CliError } from "../lib/errors";
import type { CliClient } from "../lib/client";
import { runBootstrap, BOOTSTRAP_TOKEN_NAME } from "../lib/bootstrap";
import { DEV_BOOTSTRAP_TOKEN_HINT } from "../lib/dev-secret";
import {
  clearProfile,
  loadProfile,
  type ProfileLocation,
} from "../lib/profile";

interface DevBootstrapOptions {
  fresh?: boolean;
  profile?: string;
  grantArtifacts?: boolean;
  setDefaults?: boolean;
}

interface DevResetOptions {
  profile?: string;
  yes?: boolean;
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
    .option(
      "--grant-artifacts",
      "After provisioning, grant VIEW_ARTIFACTS | UPLOAD_ARTIFACTS to @everyone on the bootstrap server (idempotent)",
    )
    .option(
      "--no-set-defaults",
      "Do NOT mirror bootstrap server/channel IDs into the profile's `defaults` block (leaves any custom defaults untouched)",
    )
    .action(
      runHandler<DevBootstrapOptions>(async (opts, ctx) => {
        if (!ctx.devBootstrapToken) {
          throw new CliError({
            code: "E_AUTH",
            message: "Dev bootstrap token is required for `dev bootstrap`",
            hint: DEV_BOOTSTRAP_TOKEN_HINT,
            nextActions: [
              { command: "commune-cli doctor" },
              { command: "commune-cli dev bootstrap", docsRef: "RECIPE_1" },
            ],
          });
        }
        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        if (opts.fresh) {
          await runResetState(ctx.client, profileName, ctx.profileLocation);
        }
        const result = await runBootstrap({
          devBootstrapToken: ctx.devBootstrapToken,
          apiUrl: ctx.profile.apiUrl,
          profileName,
          fresh: opts.fresh,
          grantArtifacts: opts.grantArtifacts === true,
          setDefaults: opts.setDefaults,
          location: ctx.profileLocation,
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
      "commune-cli dev bootstrap --grant-artifacts",
      "commune-cli dev bootstrap --no-set-defaults",
    ],
    exitCodes: [0, 1, 4, 8, 9],
  });

  const resetCmd = dev
    .command("reset")
    .description(
      "Tear down the bootstrap state (deletes server, revokes bootstrap token, clears profile)",
    )
    .option("--profile <name>", "Profile to reset (default: active)")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<DevResetOptions>(async (opts, ctx) => {
        assertYesOrThrow(opts.yes, {
          message: "refusing to reset bootstrap state without --yes",
          hint: "`dev reset` deletes the bootstrap server and revokes tokens — re-run with --yes to confirm. (`dev bootstrap --fresh` is the idempotent alternative.)",
          commandName: "commune-cli dev reset",
        });
        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        const summary = await runResetState(
          ctx.client,
          profileName,
          ctx.profileLocation,
        );
        emitSuccess(summary);
      }),
    );

  withMeta(resetCmd, {
    summary: "Tear down the bootstrap state and clear the profile",
    examples: ["commune-cli dev reset --yes"],
    exitCodes: [0, 1, 2, 4, 8, 9],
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
 * Best-effort teardown of bootstrap state: delete the server, revoke the
 * bootstrap token(s), clear the profile. Any single failure is swallowed so
 * partial state (e.g. server already gone) still drains cleanly.
 */
export async function runResetState(
  client: CliClient,
  profileName: string,
  location?: ProfileLocation,
): Promise<{
  profile: string;
  deletedServer: string | null;
  revokedTokens: string[];
  cleared: boolean;
}> {
  const loaded = await loadProfile(profileName, location);
  let deletedServer: string | null = null;
  const revokedTokens: string[] = [];

  if (loaded?.entry.bootstrapServerId) {
    try {
      await client.raw<unknown>(
        `/api/v1/servers/${encodeURIComponent(loaded.entry.bootstrapServerId)}`,
        { method: "DELETE" },
      );
      deletedServer = loaded.entry.bootstrapServerId;
    } catch {
      // Non-fatal — server may already be gone.
    }
  }

  if (loaded?.entry.token) {
    try {
      const list = await client.raw<{
        value?: Array<{ id: string; name: string }>;
      }>("/api/v1/tokens");
      const candidates = list.data?.value ?? [];
      for (const t of candidates) {
        if (t.name !== BOOTSTRAP_TOKEN_NAME) continue;
        try {
          await client.raw<unknown>(
            `/api/v1/tokens/${encodeURIComponent(t.id)}`,
            { method: "DELETE" },
          );
          revokedTokens.push(t.id);
        } catch {
          // Non-fatal — token may have already been revoked.
        }
      }
    } catch {
      // No token list access (probably because the stored token was already
      // revoked) — continue to clear the profile.
    }
  }

  await clearProfile(profileName, location);

  return {
    profile: profileName,
    deletedServer,
    revokedTokens,
    cleared: true,
  };
}
