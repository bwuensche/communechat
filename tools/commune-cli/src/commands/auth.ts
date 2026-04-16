// `commune-cli auth {login,logout,whoami}`
//
// Login flow:
//   1. Client SHA-256 hashes the password (see @commune/utils/password).
//   2. POSTs to /api/v1/auth/login. The gateway sets httpOnly cookies and
//      returns `{ user, expiresIn }` — it does NOT echo the access token
//      in the JSON body.
//   3. We read Set-Cookie off the response, extract `access_token` AND
//      `csrf_token`, and store both in the profile. The gateway accepts
//      `Authorization: Bearer <jwt>` equivalently to the cookie.
//   4. CliClient.customFetch injects the csrf_token as both a Cookie header
//      and X-CSRF-Token header on POST/PUT/PATCH/DELETE requests when using
//      JWT auth. This satisfies the gateway's CSRF double-submit validation.
//
// For long-lived CLI sessions the recommended path is `token create` to
// mint a `cmc_*` API token (CSRF-exempt). Login exists so `dev bootstrap`
// can issue the first-ever token, and for interactive use.
//
// whoami:
//   GET /api/v1/users/@me with whatever bearer we currently have.
//
// logout:
//   Clears the profile's token AND csrfToken fields (we don't call
//   /auth/logout because the bearer may outlive the server session).

import type { Command } from "commander";
import { getClientPasswordHash } from "@commune/utils/password";

import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { saveProfile } from "../lib/profile";
import { CliError } from "../lib/errors";
import type { CliClient } from "../lib/client";
import {
  cliErrorFromResponse,
  parseResponseBody,
  requestIdFromResponse,
} from "../lib/client";

interface LoginOptions {
  email?: string;
  password?: string;
  profile?: string;
}

interface LogoutOptions {
  profile?: string;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export interface LoginResult {
  user: { id?: string; email?: string } | undefined;
  accessToken: string;
  csrfToken?: string;
  requestId: string;
}

/**
 * Authenticate via email/password and extract tokens from the response.
 * Does NOT save to profile — the register() wrapper handles persistence.
 */
export async function login(
  client: CliClient,
  opts: { email: string; password: string },
): Promise<LoginResult> {
  const hashed = getClientPasswordHash(opts.password);
  const response = await client.rawResponse("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: opts.email, password: hashed }),
  });

  const setCookies = extractSetCookies(response);
  const requestId = requestIdFromResponse(response);
  const body = (await parseResponseBody(response)) as Record<
    string,
    unknown
  > | null;

  if (!response.ok) {
    throw cliErrorFromResponse(response.status, body, requestId);
  }

  // Try prefixed name first (production), fall back to unprefixed (dev)
  const accessToken =
    extractCookie(setCookies, "__Host-access_token") ??
    extractCookie(setCookies, "access_token");
  if (!accessToken) {
    throw new CliError({
      code: "E_GENERIC",
      message:
        "Login succeeded but gateway did not return an access_token cookie",
      hint: "Check gateway configuration — the CLI relies on access_token being set.",
    });
  }

  const csrfToken =
    extractCookie(setCookies, "__Secure-csrf_token") ??
    extractCookie(setCookies, "csrf_token");
  const user =
    (body as { user?: { id?: string; email?: string } } | null)?.user ??
    undefined;

  return { user, accessToken, csrfToken, requestId };
}

export async function whoami(
  client: CliClient,
  token: string | undefined,
): Promise<{ data: unknown; requestId: string }> {
  if (!token) {
    throw new CliError({
      code: "E_AUTH",
      message: "No token in the active profile",
    });
  }
  const res = await client.raw<{ data?: unknown } | unknown>(
    "/api/v1/users/@me",
  );
  const payload =
    res.data && typeof res.data === "object" && "data" in res.data
      ? (res.data as { data: unknown }).data
      : res.data;
  return { data: payload, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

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
        const result = await login(ctx.client, {
          email: opts.email,
          password: opts.password,
        });

        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        await saveProfile(
          profileName,
          {
            apiUrl: ctx.profile.apiUrl,
            token: result.accessToken,
            ...(result.csrfToken ? { csrfToken: result.csrfToken } : {}),
            ...(result.user?.id ? { userId: result.user.id } : {}),
            ...(result.user?.email ? { email: result.user.email } : {}),
          },
          ctx.profileLocation,
        );

        emitSuccess(
          {
            profile: profileName,
            user: result.user,
            tokenStored: true,
            note: "Access token (JWT) stored. For long-lived CLI use, run `commune-cli token create`.",
          },
          { requestId: result.requestId },
        );
      }),
    );

  withMeta(loginCmd, {
    summary: "Log in with email/password and store the token in the profile",
    examples: [
      "commune-cli auth login --email e2e-agent@test.local --password E2eTestPassword123!",
      "commune-cli auth login --email me@example.com --password hunter2 --profile dev",
    ],
    exitCodes: [0, 1, 2, 3, 4, 7, 8, 9],
  });

  const logoutCmd = auth
    .command("logout")
    .description("Clear the stored token from the active profile")
    .option("--profile <name>", "Profile to clear the token from")
    .action(
      runHandler<LogoutOptions>(async (opts, ctx) => {
        const profileName = opts.profile ?? ctx.profile.name ?? "dev";
        await saveProfile(
          profileName,
          {
            apiUrl: ctx.profile.apiUrl,
            token: undefined,
            csrfToken: undefined,
          },
          ctx.profileLocation,
        );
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
        const result = await whoami(ctx.client, ctx.profile.token);
        emitSuccess(result.data, { requestId: result.requestId });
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
// Helpers for parsing Set-Cookie headers from the login response.
// Exported for unit testing (auth.test.ts).
// ---------------------------------------------------------------------------

export function extractSetCookies(response: Response): string[] {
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

export function extractCookie(
  setCookies: string[],
  name: string,
): string | undefined {
  for (const raw of setCookies) {
    const firstSegment = raw.split(";")[0] ?? "";
    // indexOf("=") instead of split("=") to handle values containing "="
    const eq = firstSegment.indexOf("=");
    if (eq === -1) continue;
    const key = firstSegment.slice(0, eq).trim();
    const value = firstSegment.slice(eq + 1).trim();
    if (key === name) {
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return undefined;
}
