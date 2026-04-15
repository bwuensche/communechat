// `commune-cli status` — gateway health + current auth
//
// Runs two calls: GET /health (public) and GET /api/v1/users/@me (auth).
// The auth call is best-effort: if we don't have a token, we report it as
// "anonymous" rather than failing the whole command.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";

// `status` takes no flags beyond the globals, so options is an empty object
// at runtime. We use Record<string, never> to avoid the empty-interface lint.
type StatusOptions = Record<string, never>;

export function register(program: Command): void {
  const cmd = program
    .command("status")
    .description(
      "Report gateway reachability and the current authenticated user",
    )
    .action(
      runHandler<StatusOptions>(async (_opts, ctx) => {
        // 1. Gateway health — not in AppType, use raw().
        let gateway: { reachable: boolean; body?: unknown } = {
          reachable: false,
        };
        try {
          const res = await ctx.client.raw<unknown>("/health");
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
        if (ctx.profile.token) {
          try {
            const res = await ctx.client.raw<{ data?: unknown } | unknown>(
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

        emitSuccess({
          apiUrl: ctx.profile.apiUrl,
          profile: ctx.profile.name,
          gateway,
          auth,
        });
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
