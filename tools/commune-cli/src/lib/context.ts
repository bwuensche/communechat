// Command execution context.
//
// Every command handler receives a `CommandContext` that carries the
// resolved profile, the pre-built CliClient, and the output preferences.
// The top-level dispatcher constructs this once per invocation so handlers
// never have to wire up profile resolution themselves.

import { CliClient } from "./client";
import { readDevSecretFile } from "./dev-secret";
import {
  DEFAULT_ADMIN_URL,
  resolveProfile,
  resolveProfileLocation,
  type ProfileLocation,
  type ResolvedProfile,
  type ResolveOptions,
} from "./profile";

export interface GlobalFlags {
  json?: boolean;
  quiet?: boolean;
  debug?: boolean;
  trace?: boolean;
  token?: string;
  url?: string;
  adminUrl?: string;
  adminKey?: string;
  profile?: string;
  devToken?: string;
  /**
   * Override the profile directory. Lets agents on remote boxes point at a
   * custom path without relying on XDG or a monorepo walk.
   */
  profileDir?: string;
  /**
   * Skip the runtime route-hash handshake against the gateway. Only makes
   * sense for standalone binaries — dev (tsx) builds bypass the check
   * unconditionally. Also honored via COMMUNE_ALLOW_VERSION_DRIFT=1.
   */
  allowVersionDrift?: boolean;
}

export interface CommandContext {
  profile: ResolvedProfile;
  client: CliClient;
  /** Lazy admin gateway client (port 3005). Constructed on first access. */
  adminClient: CliClient;
  flags: GlobalFlags;
  /** Resolved profile directory (with source tier — surfaced by `doctor`). */
  profileLocation: ProfileLocation;
  /** DEV_BOOTSTRAP_TOKEN resolved from --dev-token or the environment. */
  devBootstrapToken?: string;
  /**
   * Profile-scoped defaults for `--server-id` / `--channel-id`. Consulted by
   * `resolveServerId` / `resolveChannelId` when the flag is omitted. Edited
   * via `commune-cli config defaults set|show|clear`.
   */
  defaults: { serverId?: string; channelId?: string };
}

export async function buildContext(
  flags: GlobalFlags,
): Promise<CommandContext> {
  const profileLocation = resolveProfileLocation({
    ...(flags.profileDir ? { flagDir: flags.profileDir } : {}),
  });

  const resolveOpts: ResolveOptions = {
    location: profileLocation,
    ...(flags.profile ? { profileName: flags.profile } : {}),
    ...(flags.token ? { tokenFlag: flags.token } : {}),
    ...(flags.url ? { urlFlag: flags.url } : {}),
    ...(flags.adminUrl ? { adminUrlFlag: flags.adminUrl } : {}),
  };

  const profile = await resolveProfile(resolveOpts);

  // Dev bootstrap token precedence: flag > env > .commune-cli/dev-secret file.
  // The file is written by the gateway on first dev startup (see
  // apps/gateway/src/platform/dev-secret.ts) so a fresh checkout needs no
  // hand-synchronized env vars — just run `pnpm dev` then bootstrap. Outside
  // the monorepo the file is unlikely to exist, so this falls through to the
  // usual "missing token" error with a hint if an operator needs it.
  let devBootstrapToken =
    flags.devToken ?? process.env.COMMUNE_DEV_BOOTSTRAP_TOKEN;
  if (!devBootstrapToken) {
    try {
      devBootstrapToken = readDevSecretFile(profileLocation.dir);
    } catch {
      // Non-fatal; downstream callers surface the missing-token error
      // with the standard hint.
    }
  }

  const allowVersionDrift =
    flags.allowVersionDrift === true ||
    process.env.COMMUNE_ALLOW_VERSION_DRIFT === "1";

  const client = new CliClient({
    apiUrl: profile.apiUrl,
    ...(profile.token ? { token: profile.token } : {}),
    ...(profile.entry?.csrfToken ? { csrfToken: profile.entry.csrfToken } : {}),
    ...(devBootstrapToken ? { devBootstrapToken } : {}),
    ...(flags.debug ? { debug: true } : {}),
    ...(flags.trace ? { trace: true } : {}),
    allowVersionDrift,
  });

  // Lazy: only constructed when a handler accesses ctx.adminClient.
  // Key precedence: --admin-key flag > COMMUNE_ADMIN_API_KEY env > profile field.
  let _adminClient: CliClient | undefined;

  const defaults: { serverId?: string; channelId?: string } = {
    ...(profile.entry?.defaults?.serverId
      ? { serverId: profile.entry.defaults.serverId }
      : {}),
    ...(profile.entry?.defaults?.channelId
      ? { channelId: profile.entry.defaults.channelId }
      : {}),
  };

  const ctx: CommandContext = {
    profile,
    profileLocation,
    client,
    get adminClient(): CliClient {
      if (!_adminClient) {
        const adminApiKey =
          flags.adminKey ??
          process.env.COMMUNE_ADMIN_API_KEY ??
          profile.entry?.adminApiKey;
        const adminToken = adminApiKey ? `adminkey_${adminApiKey}` : undefined;
        _adminClient = new CliClient({
          apiUrl: profile.adminUrl ?? DEFAULT_ADMIN_URL,
          ...(adminToken ? { token: adminToken } : {}),
          // Admin gateway has its own route set; the embedded
          // BUILD_ROUTE_HASH is computed against the main gateway and
          // would spuriously fail on /meta/version here.
          skipVersionCheck: true,
        });
      }
      return _adminClient;
    },
    flags,
    defaults,
    ...(devBootstrapToken ? { devBootstrapToken } : {}),
  };

  return ctx;
}
