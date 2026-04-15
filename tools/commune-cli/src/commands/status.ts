// `commune-cli status` — gateway health + current auth
//
// Runs two calls: GET /health (public) and GET /api/v1/users/@me (auth).
// Both are best-effort: failures are folded into the envelope body rather
// than surfaced as a non-zero exit, so agents can read a single JSON
// response to decide whether to proceed.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";
import type { CliClient } from "../lib/client";

// `status` takes no flags beyond the globals, so options is an empty object
// at runtime. We use Record<string, never> to avoid the empty-interface lint.
type StatusOptions = Record<string, never>;

export interface StatusResult {
  apiUrl: string;
  profile: string;
  gateway: { reachable: boolean; body?: unknown };
  auth: { authenticated: boolean; user?: unknown };
}

// ---------------------------------------------------------------------------
// Handler (exported for unit tests; register() wires it to commander)
// ---------------------------------------------------------------------------

export async function getStatus(
  client: CliClient,
  profile: { apiUrl: string; name: string; token?: string },
): Promise<StatusResult> {
  // 1. Gateway health — not in AppType, use raw().
  let gateway: { reachable: boolean; body?: unknown } = { reachable: false };
  try {
    const res = await client.raw<unknown>("/health");
    gateway = { reachable: res.ok, body: res.data };
  } catch (err) {
    if (err instanceof CliError && err.code === "E_NETWORK") {
      gateway = { reachable: false };
    } else {
      throw err;
    }
  }

  // 2. Current user — only if we have a token.
  let auth: { authenticated: boolean; user?: unknown } = {
    authenticated: false,
  };
  if (profile.token) {
    try {
      const res = await client.raw<{ data?: unknown } | unknown>(
        "/api/v1/users/@me",
      );
      // Unwrap the gateway's {data: ...} wrapper (same fix as whoami).
      const user =
        res.data && typeof res.data === "object" && "data" in res.data
          ? (res.data as { data: unknown }).data
          : res.data;
      auth = { authenticated: true, user };
    } catch (err) {
      if (err instanceof CliError && err.code === "E_AUTH") {
        auth = { authenticated: false };
      } else {
        throw err;
      }
    }
  }

  return {
    apiUrl: profile.apiUrl,
    profile: profile.name,
    gateway,
    auth,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const cmd = program
    .command("status")
    .description(
      "Report gateway reachability and the current authenticated user",
    )
    .action(
      runHandler<StatusOptions>(async (_opts, ctx) => {
        const result = await getStatus(ctx.client, {
          apiUrl: ctx.profile.apiUrl,
          name: ctx.profile.name,
          ...(ctx.profile.token ? { token: ctx.profile.token } : {}),
        });
        emitSuccess(result);
      }),
    );

  withMeta(cmd, {
    summary: "Report gateway reachability and the current authenticated user",
    examples: ["commune-cli status", "commune-cli status --json"],
    // Status is informational: it catches network / auth errors internally
    // and reports them in the envelope body (gateway.reachable,
    // auth.authenticated). Always exits 0 unless there's a bug.
    exitCodes: [0],
  });
}
