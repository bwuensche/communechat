// `commune-cli auth {login,logout,whoami}`
//
// Login flow:
//   1. Client SHA-256 hashes the password (see @commune/utils/password).
//   2. POSTs to /api/v1/auth/login. The gateway sets httpOnly cookies and
//      returns `{ user, expiresIn }` — it does NOT echo the access token
//      in the JSON body.
//   3. We read Set-Cookie off the response, extract `access_token`, and
//      store it as a Bearer token in the profile. The gateway accepts
//      `Authorization: Bearer <jwt>` equivalently to the cookie.
//
// This is NOT the final auth model — for long-lived CLI sessions the
// recommended path is `token create` to mint a `cmc_*` API token. Login
// exists so `dev bootstrap` can issue the first-ever token.
//
// whoami:
//   GET /api/v1/users/@me with whatever bearer we currently have.
//
// logout:
//   Clears the profile's token field (we don't call /auth/logout because
//   the bearer may outlive the server session; we just stop using it).

import type { Command } from "commander";
import { getClientPasswordHash } from "@commune/utils/password";

import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { saveProfile } from "../lib/profile";
import { CliError } from "../lib/errors";

interface LoginOptions {
  email?: string;
  password?: string;
  profile?: string;
}

interface LogoutOptions {
  profile?: string;
}

export function register(program: Command): void {
  const auth = program
    .command("auth")
    .description("Authenticate against the gateway and inspect current auth");

  const loginCmd = auth
    .command("login")
    .description(
      "Log in with email/password and store the token in the profile",
    )
    .requiredOption("--email <email>", "Email address")
    .requiredOption(
      "--password <password>",
      "Plaintext password (hashed client-side before sending)",
    )
    .option(
      "--profile <name>",
      "Profile to store the token under (defaults to the active profile)",
    )
    .action(
      runHandler<LoginOptions>(async (opts, ctx) => {
        if (!opts.email || !opts.password) {
          throw new CliError({
            code: "E_USAGE",
            message: "--email and --password are required",
          });
        }
        const hashed = getClientPasswordHash(opts.password);
        const response = await ctx.client.rawResponse("/api/v1/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: opts.email, password: hashed }),
        });

        const setCookies = extractSetCookies(response);
        const text = await response.text();
        let body: Record<string, unknown> | null = null;
        if (text.length > 0) {
          try {
            body = JSON.parse(text) as Record<string, unknown>;
          } catch {
            body = { raw: text };
          }
        }

        if (!response.ok) {
          throw new CliError({
            code: mapAuthStatus(response.status),
            message:
              (body?.message as string | undefined) ??
              `Login failed with status ${response.status}`,
          });
        }

        const accessToken = extractCookie(setCookies, "access_token");
        if (!accessToken) {
          throw new CliError({
            code: "E_GENERIC",
            message:
              "Login succeeded but gateway did not return an access_token cookie",
            hint: "Check gateway configuration — the CLI relies on access_token being set.",
          });
        }

        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        const user = (body as { user?: { id?: string; email?: string } } | null)
          ?.user;
        await saveProfile(profileName, {
          apiUrl: ctx.profile.apiUrl,
          token: accessToken,
          ...(user?.id ? { userId: user.id } : {}),
          ...(user?.email ? { email: user.email } : {}),
        });

        emitSuccess({
          profile: profileName,
          user,
          tokenStored: true,
          note: "Access token (JWT) stored. For long-lived CLI use, run `commune-cli token create`.",
        });
      }),
    );

  withMeta(loginCmd, {
    summary: "Log in with email/password and store the token in the profile",
    examples: [
      "commune-cli auth login --email e2e-agent@test.local --password E2eTestPassword123!",
      "commune-cli auth login --email me@example.com --password hunter2 --profile dev",
    ],
    exitCodes: [0, 2, 3, 4, 7, 8, 9],
  });

  const logoutCmd = auth
    .command("logout")
    .description("Clear the stored token from the active profile")
    .option("--profile <name>", "Profile to clear the token from")
    .action(
      runHandler<LogoutOptions>(async (opts, ctx) => {
        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        await saveProfile(profileName, {
          apiUrl: ctx.profile.apiUrl,
          token: undefined,
        });
        emitSuccess({ profile: profileName, tokenCleared: true });
      }),
    );

  withMeta(logoutCmd, {
    summary: "Clear the stored token from the active profile",
    examples: [
      "commune-cli auth logout",
      "commune-cli auth logout --profile dev",
    ],
    exitCodes: [0, 1],
  });

  const whoamiCmd = auth
    .command("whoami")
    .description("Show the current authenticated user (from GET /users/@me)")
    .action(
      runHandler(async (_opts, ctx) => {
        if (!ctx.profile.token) {
          throw new CliError({
            code: "E_AUTH",
            message: "No token in the active profile",
          });
        }
        const res = await ctx.client.raw<{ data?: unknown } | unknown>(
          "/api/v1/users/@me",
        );
        // Gateway wraps the user payload in `{ data: ... }`. Unwrap so agents
        // see `envelope.data.email` instead of `envelope.data.data.email`.
        const payload =
          res.data && typeof res.data === "object" && "data" in res.data
            ? (res.data as { data: unknown }).data
            : res.data;
        emitSuccess(payload, { requestId: res.requestId });
      }),
    );

  withMeta(whoamiCmd, {
    summary: "Show the current authenticated user",
    examples: ["commune-cli auth whoami"],
    exitCodes: [0, 4, 8],
  });

  withMeta(auth, {
    summary: "Authenticate against the gateway and inspect current auth",
    examples: [
      "commune-cli auth login --email … --password …",
      "commune-cli auth whoami",
    ],
    exitCodes: [0, 1],
  });
}

// ---------------------------------------------------------------------------
// Internal helpers for parsing Set-Cookie headers from the login response.
// ---------------------------------------------------------------------------

function extractSetCookies(response: Response): string[] {
  // node's fetch / undici: getSetCookie() returns an array.
  const typed = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof typed.getSetCookie === "function") {
    return typed.getSetCookie();
  }
  // Fallback: concat the single header value.
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

function extractCookie(setCookies: string[], name: string): string | undefined {
  for (const raw of setCookies) {
    // A Set-Cookie looks like: "access_token=eyJ…; Path=/; HttpOnly; SameSite=Strict"
    const firstSegment = raw.split(";")[0] ?? "";
    const eq = firstSegment.indexOf("=");
    if (eq === -1) continue;
    const key = firstSegment.slice(0, eq).trim();
    const value = firstSegment.slice(eq + 1).trim();
    if (key === name) return value;
  }
  return undefined;
}

function mapAuthStatus(status: number) {
  if (status === 401 || status === 403) return "E_AUTH" as const;
  if (status === 429) return "E_RATE_LIMITED" as const;
  if (status >= 500) return "E_SERVER" as const;
  if (status === 404) return "E_NOT_FOUND" as const;
  return "E_VALIDATION" as const;
}
