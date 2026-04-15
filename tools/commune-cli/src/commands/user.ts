// `commune-cli user create` — dev-mode user bootstrap.
//
// In the MVP this wraps POST /api/v1/dev/users (env-gated on the gateway
// via DEV_BOOTSTRAP_TOKEN or the auto-generated `.commune-cli/dev-secret`
// file). Public registration is deliberately NOT exposed in MVP — add it
// in phase 2 as `user register` if someone needs it.

import type { Command } from "commander";
import { getClientPasswordHash } from "@commune/utils/password";

import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { DEV_BOOTSTRAP_TOKEN_HINT } from "../lib/dev-secret";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

interface UserCreateOptions {
  email?: string;
  username?: string;
  password?: string;
  displayName?: string;
}

// ---------------------------------------------------------------------------
// Handler (exported for unit tests; register() wires it to commander)
// ---------------------------------------------------------------------------

export async function createDevUser(
  client: CliClient,
  opts: {
    email: string;
    username: string;
    /** Already SHA-256 hashed. register() runs getClientPasswordHash. */
    passwordHash: string;
    displayName?: string;
  },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = {
    email: opts.email,
    username: opts.username,
    password: opts.passwordHash,
  };
  if (opts.displayName) body.displayName = opts.displayName;

  try {
    const res = await client.raw<unknown>("/api/v1/dev/users", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      useDevBootstrapToken: true,
    });
    return { data: res.data, requestId: res.requestId };
  } catch (err) {
    // CONFLICT is not a hard failure for idempotent callers — surface the
    // error but include a clearer hint. The `dev bootstrap` state machine
    // catches E_CONFLICT explicitly and proceeds.
    if (err instanceof CliError && err.code === "E_CONFLICT") {
      throw new CliError({
        code: "E_CONFLICT",
        message: err.message,
        hint: "A user with that email or username already exists. Use `commune-cli auth login` to reuse it.",
        ...(err.requestId ? { requestId: err.requestId } : {}),
      });
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const user = program.command("user").description("Create and inspect users");

  const createCmd = user
    .command("create")
    .description(
      "Create a pre-verified user via the dev bootstrap endpoint (requires a dev bootstrap token — flag, env, or .commune-cli/dev-secret)",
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
            message: "Dev bootstrap token is required for `user create`",
            hint: DEV_BOOTSTRAP_TOKEN_HINT,
          });
        }
        if (!opts.email || !opts.username || !opts.password) {
          throw new CliError({
            code: "E_USAGE",
            message: "--email, --username, and --password are required",
          });
        }
        const result = await createDevUser(ctx.client, {
          email: opts.email,
          username: opts.username,
          passwordHash: getClientPasswordHash(opts.password),
          ...(opts.displayName ? { displayName: opts.displayName } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(createCmd, {
    summary:
      "Create a pre-verified dev user (requires a dev bootstrap token — flag, env, or .commune-cli/dev-secret)",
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
