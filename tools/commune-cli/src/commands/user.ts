// `commune-cli user create` — dev-mode user bootstrap.
//
// In the MVP this wraps POST /api/v1/dev/users (env-gated on the gateway
// with DEV_BOOTSTRAP_TOKEN). Public registration is deliberately NOT
// exposed in MVP — add it in phase 2 as `user register` if someone needs it.

import type { Command } from "commander";
import { getClientPasswordHash } from "@commune/utils/password";

import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";

interface UserCreateOptions {
  email?: string;
  username?: string;
  password?: string;
  displayName?: string;
}

export function register(program: Command): void {
  const user = program.command("user").description("Create and inspect users");

  const createCmd = user
    .command("create")
    .description(
      "Create a pre-verified user via the dev bootstrap endpoint (requires DEV_BOOTSTRAP_TOKEN)",
    )
    .requiredOption("--email <email>", "Email address")
    .requiredOption(
      "--username <username>",
      "Username (3-32 chars, [a-zA-Z0-9_])",
    )
    .requiredOption(
      "--password <password>",
      "Plaintext password (hashed client-side)",
    )
    .option("--display-name <name>", "Optional display name")
    .action(
      runHandler<UserCreateOptions>(async (opts, ctx) => {
        if (!ctx.devBootstrapToken) {
          throw new CliError({
            code: "E_AUTH",
            message: "DEV_BOOTSTRAP_TOKEN is required for `user create`",
            hint:
              "Export DEV_BOOTSTRAP_TOKEN on your gateway process and either " +
              "pass --dev-token <value> or set COMMUNE_DEV_BOOTSTRAP_TOKEN.",
          });
        }
        const body: Record<string, unknown> = {
          email: opts.email,
          username: opts.username,
          password: getClientPasswordHash(opts.password ?? ""),
        };
        if (opts.displayName) body.displayName = opts.displayName;

        try {
          const res = await ctx.client.raw<unknown>("/api/v1/dev/users", {
            method: "POST",
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
            useDevBootstrapToken: true,
          });
          emitSuccess(res.data, { requestId: res.requestId });
        } catch (err) {
          // CONFLICT is not a hard failure for idempotent callers — surface
          // the error but include a clearer hint. We re-throw so the exit
          // code is still 6; the `dev bootstrap` state machine catches it
          // explicitly and proceeds.
          if (err instanceof CliError && err.code === "E_CONFLICT") {
            throw new CliError({
              code: "E_CONFLICT",
              message: err.message,
              hint: "A user with that email or username already exists. Use `commune-cli auth login` to reuse it.",
              requestId: err.requestId,
            });
          }
          throw err;
        }
      }),
    );

  withMeta(createCmd, {
    summary:
      "Create a pre-verified dev user (requires DEV_BOOTSTRAP_TOKEN on the gateway)",
    examples: [
      "commune-cli user create --email e2e-agent@test.local --username e2e_agent --password E2eTestPassword123!",
    ],
    exitCodes: [0, 2, 3, 4, 6, 8, 9],
  });

  withMeta(user, {
    summary: "Create and inspect users",
    examples: ["commune-cli user create --email … --username … --password …"],
    exitCodes: [0, 1],
  });
}
