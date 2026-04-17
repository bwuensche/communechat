// `commune-cli doctor` — diagnostic health check.
//
// Runs a checklist of independent checks (profile, token, gateway, auth,
// dev-token, gitignore) and reports results as a single JSON envelope.
// Each check is self-contained — a failure in one does not short-circuit
// the others, so a user running doctor for the first time sees exactly
// which pieces are missing.
//
// Status semantics:
//   pass  — the check ran and the subsystem is healthy.
//   warn  — the check ran, found something the user will want to fix,
//           but it's not a broken state (e.g. "no token configured" on a
//           freshly-cloned repo).
//   skip  — the check could not run because a precondition wasn't met
//           (e.g. auth can't be verified without a token or a reachable
//           gateway). Skip is not failure — don't break readiness gates
//           on it.
//   fail  — the check ran and the subsystem is broken (corrupt profile,
//           unreachable gateway, rejected token, …).
//
// Exit code: 0 if summary.fail === 0, 1 otherwise. pass/warn/skip all
// contribute to exit 0 so `commune-cli doctor` is a usable post-install
// readiness gate.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";
import type { CliClient } from "../lib/client";
import {
  checkGitignore,
  readProfileFile,
  type ProfileLocation,
  type ResolvedProfile,
} from "../lib/profile";

type DoctorOptions = Record<string, never>;

export type CheckStatus = "pass" | "warn" | "skip" | "fail";

export interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface DoctorResult {
  checks: CheckResult[];
  summary: { pass: number; warn: number; skip: number; fail: number };
}

// ---------------------------------------------------------------------------
// Token masking: show only last 4 chars.
// ---------------------------------------------------------------------------

export function maskToken(token: string): string {
  if (token.length <= 4) return "****";
  const prefix = token.startsWith("cmc_") ? "cmc_" : "";
  const suffix = token.slice(-4);
  return `${prefix}****${suffix}`;
}

// ---------------------------------------------------------------------------
// Individual checks (exported for unit tests).
// ---------------------------------------------------------------------------

export async function checkProfile(
  profile: ResolvedProfile,
  profileLocation: ProfileLocation,
): Promise<CheckResult> {
  try {
    const file = await readProfileFile(profileLocation);
    const entry = file.profiles[profile.name];
    if (!entry) {
      return {
        name: "profile",
        status: "warn",
        detail: `no entry for profile "${profile.name}" in ${profileLocation.file}`,
      };
    }
    return {
      name: "profile",
      status: "pass",
      detail: `active profile: ${profile.name}`,
    };
  } catch (err) {
    if (err instanceof CliError) {
      return { name: "profile", status: "fail", detail: err.message };
    }
    return {
      name: "profile",
      status: "fail",
      detail: (err as Error).message || "unknown error",
    };
  }
}

export function checkToken(profile: ResolvedProfile): CheckResult {
  if (!profile.token) {
    return {
      name: "token",
      status: "warn",
      detail:
        "no token configured (run `commune-cli dev bootstrap` or `commune-cli auth login`)",
    };
  }
  return {
    name: "token",
    status: "pass",
    detail: maskToken(profile.token),
  };
}

export async function checkGateway(
  client: CliClient,
  apiUrl: string,
): Promise<CheckResult> {
  const start = Date.now();
  try {
    await client.raw<unknown>("/health");
    const ms = Date.now() - start;
    return {
      name: "gateway",
      status: "pass",
      detail: `${apiUrl} (${ms}ms)`,
    };
  } catch (err) {
    if (err instanceof CliError && err.code === "E_NETWORK") {
      return {
        name: "gateway",
        status: "fail",
        detail: `${apiUrl} unreachable`,
      };
    }
    if (err instanceof CliError) {
      return {
        name: "gateway",
        status: "fail",
        detail: `${apiUrl}: ${err.message}`,
      };
    }
    return {
      name: "gateway",
      status: "fail",
      detail: `${apiUrl}: ${(err as Error).message}`,
    };
  }
}

export async function checkAuth(
  client: CliClient,
  hasToken: boolean,
  gatewayReachable: boolean,
): Promise<CheckResult> {
  const skipReason = !hasToken
    ? "no token"
    : !gatewayReachable
      ? "gateway unreachable"
      : null;
  if (skipReason) {
    return { name: "auth", status: "skip", detail: `skipped (${skipReason})` };
  }
  try {
    const res = await client.raw<{ data: { email?: string } }>(
      "/api/v1/users/@me",
    );
    const email = res.data?.data?.email ?? "unknown";
    return {
      name: "auth",
      status: "pass",
      detail: `user: ${email}`,
    };
  } catch (err) {
    if (err instanceof CliError && err.code === "E_AUTH") {
      return {
        name: "auth",
        status: "fail",
        detail: "token rejected (401/403)",
      };
    }
    return {
      name: "auth",
      status: "fail",
      detail: (err as Error).message || "unknown error",
    };
  }
}

export function checkDevToken(devBootstrapToken?: string): CheckResult {
  if (!devBootstrapToken) {
    return {
      name: "dev-token",
      status: "warn",
      detail:
        "not found (check .commune-cli/dev-secret or COMMUNE_DEV_BOOTSTRAP_TOKEN)",
    };
  }
  return {
    name: "dev-token",
    status: "pass",
    detail: "resolved",
  };
}

export async function checkGitignoreEntry(
  profileLocation: ProfileLocation,
): Promise<CheckResult> {
  // Outside a monorepo there is nothing to gitignore — profile lives in
  // the user's config dir (XDG fallback). Report pass with a clear detail.
  if (!profileLocation.repoRoot) {
    return {
      name: "gitignore",
      status: "pass",
      detail: `skipped (profile outside any repo: ${profileLocation.dir})`,
    };
  }
  const warning = await checkGitignore(profileLocation);
  if (warning) {
    return {
      name: "gitignore",
      status: "warn",
      detail: warning,
    };
  }
  return {
    name: "gitignore",
    status: "pass",
    detail: ".commune-cli/ found in .gitignore",
  };
}

/**
 * Report which precedence tier produced the resolved profile directory,
 * so agents debugging on remote boxes can see whether the flag, env,
 * monorepo walk, or XDG fallback is in effect.
 */
export function checkProfileDir(profileLocation: ProfileLocation): CheckResult {
  const source = profileLocation.source;
  const tier =
    source === "flag"
      ? "--profile-dir flag"
      : source === "env"
        ? "COMMUNE_CLI_PROFILE_DIR env"
        : source === "monorepo"
          ? "monorepo walk (pnpm-workspace.yaml)"
          : "XDG fallback";
  return {
    name: "profile-dir",
    status: "pass",
    detail: `${tier}: ${profileLocation.dir}`,
  };
}

export function checkDefaults(defaults: {
  serverId?: string;
  channelId?: string;
}): CheckResult {
  const parts: string[] = [];
  if (defaults.serverId) parts.push(`serverId=${defaults.serverId}`);
  if (defaults.channelId) parts.push(`channelId=${defaults.channelId}`);
  if (parts.length === 0) {
    return {
      name: "defaults",
      status: "warn",
      detail:
        "no profile defaults set (run `commune-cli config defaults set --channel-id <id>`)",
    };
  }
  return {
    name: "defaults",
    status: "pass",
    detail: parts.join(", "),
  };
}

// ---------------------------------------------------------------------------
// Orchestrator (exported for unit tests).
// ---------------------------------------------------------------------------

export interface DoctorDeps {
  client: CliClient;
  profile: ResolvedProfile;
  profileLocation: ProfileLocation;
  devBootstrapToken?: string;
  defaults: { serverId?: string; channelId?: string };
}

export async function runDoctor(deps: DoctorDeps): Promise<DoctorResult> {
  // Run independent checks in parallel. Only checkAuth depends on prior
  // results (token + gateway), so it runs after the first batch.
  const tokenCheck = checkToken(deps.profile);
  const defaultsCheck = checkDefaults(deps.defaults);
  const profileDirCheck = checkProfileDir(deps.profileLocation);
  const [profileCheck, gatewayCheck, devTokenCheck, gitignoreCheck] =
    await Promise.all([
      checkProfile(deps.profile, deps.profileLocation),
      checkGateway(deps.client, deps.profile.apiUrl),
      Promise.resolve(checkDevToken(deps.devBootstrapToken)),
      checkGitignoreEntry(deps.profileLocation),
    ]);

  const authCheck = await checkAuth(
    deps.client,
    tokenCheck.status === "pass",
    gatewayCheck.status === "pass",
  );

  // Preserve stable output order regardless of resolution order.
  const checks: CheckResult[] = [
    profileDirCheck,
    profileCheck,
    tokenCheck,
    gatewayCheck,
    authCheck,
    devTokenCheck,
    gitignoreCheck,
    defaultsCheck,
  ];

  const summary = { pass: 0, warn: 0, skip: 0, fail: 0 };
  for (const c of checks) {
    summary[c.status]++;
  }

  return { checks, summary };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const cmd = program
    .command("doctor")
    .description(
      "Run diagnostic checks: profile-dir, profile, token, gateway, auth, dev-token, gitignore, defaults",
    )
    .action(
      runHandler<DoctorOptions>(async (_opts, ctx) => {
        const result = await runDoctor({
          client: ctx.client,
          profile: ctx.profile,
          profileLocation: ctx.profileLocation,
          devBootstrapToken: ctx.devBootstrapToken,
          defaults: ctx.defaults,
        });

        emitSuccess(result);

        // Exit 1 if any check failed.
        if (result.summary.fail > 0) {
          process.exitCode = 1;
        }
      }),
    );

  withMeta(cmd, {
    summary:
      "Run diagnostic checks: profile-dir, profile, token, gateway, auth, dev-token, gitignore, defaults",
    examples: [
      "commune-cli doctor",
      "commune-cli doctor --json",
      "commune-cli doctor --url http://staging.example.com:3000",
      "commune-cli doctor --profile-dir /tmp/commune-cli",
    ],
    // 0 = all checks pass/warn, 1 = at least one check failed.
    exitCodes: [0, 1],
  });
}
