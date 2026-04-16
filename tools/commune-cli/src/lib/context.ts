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
  getProfileLocation,
  resolveProfile,
  type ResolvedProfile,
  type ResolveOptions,
} from "./profile";

export interface GlobalFlags {
  json?: boolean;
  quiet?: boolean;
  token?: string;
  url?: string;
  adminUrl?: string;
  adminKey?: string;
  profile?: string;
  devToken?: string;
}

export interface CommandContext {
  profile: ResolvedProfile;
  client: CliClient;
  /** Admin gateway client (port 3005). Uses API key auth (adminkey_ prefix). */
  adminClient: CliClient;
  flags: GlobalFlags;
  /** DEV_BOOTSTRAP_TOKEN resolved from --dev-token or the environment. */
  devBootstrapToken?: string;
}

export async function buildContext(
  flags: GlobalFlags,
): Promise<CommandContext> {
  const resolveOpts: ResolveOptions = {
    ...(flags.profile ? { profileName: flags.profile } : {}),
    ...(flags.token ? { tokenFlag: flags.token } : {}),
    ...(flags.url ? { urlFlag: flags.url } : {}),
    ...(flags.adminUrl ? { adminUrlFlag: flags.adminUrl } : {}),
  };

  const profile = await resolveProfile(resolveOpts);

  // Dev bootstrap token precedence: flag > env > .commune-cli/dev-secret file.
  // The file is written by the gateway on first dev startup (see
  // apps/gateway/src/platform/dev-secret.ts) so a fresh checkout needs no
  // hand-synchronized env vars — just run `pnpm dev` then bootstrap.
  let devBootstrapToken =
    flags.devToken ?? process.env.COMMUNE_DEV_BOOTSTRAP_TOKEN;
  if (!devBootstrapToken) {
    try {
      devBootstrapToken = readDevSecretFile(getProfileLocation().dir);
    } catch {
      // Ignore — findRepoRoot or a read error is non-fatal here; callers
      // still get the normal "missing token" error from downstream code.
    }
  }

  const client = new CliClient({
    apiUrl: profile.apiUrl,
    ...(profile.token ? { token: profile.token } : {}),
    ...(devBootstrapToken ? { devBootstrapToken } : {}),
  });

  // Admin client: API key auth (adminkey_ prefix) against admin gateway.
  // Key precedence: --admin-key flag > COMMUNE_ADMIN_API_KEY env > profile field.
  const adminApiKey =
    flags.adminKey ??
    process.env.COMMUNE_ADMIN_API_KEY ??
    profile.entry?.adminApiKey;
  const adminToken = adminApiKey ? `adminkey_${adminApiKey}` : undefined;
  const adminClient = new CliClient({
    apiUrl: profile.adminUrl ?? DEFAULT_ADMIN_URL,
    ...(adminToken ? { token: adminToken } : {}),
  });

  return {
    profile,
    client,
    adminClient,
    flags,
    ...(devBootstrapToken ? { devBootstrapToken } : {}),
  };
}
