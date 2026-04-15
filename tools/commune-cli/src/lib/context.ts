// Command execution context.
//
// Every command handler receives a `CommandContext` that carries the
// resolved profile, the pre-built CliClient, and the output preferences.
// The top-level dispatcher constructs this once per invocation so handlers
// never have to wire up profile resolution themselves.

import { CliClient } from "./client";
import {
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
  profile?: string;
  devToken?: string;
}

export interface CommandContext {
  profile: ResolvedProfile;
  client: CliClient;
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
  const devBootstrapToken =
    flags.devToken ?? process.env.COMMUNE_DEV_BOOTSTRAP_TOKEN;

  const client = new CliClient({
    apiUrl: profile.apiUrl,
    ...(profile.token ? { token: profile.token } : {}),
    ...(devBootstrapToken ? { devBootstrapToken } : {}),
  });

  return {
    profile,
    client,
    flags,
    ...(devBootstrapToken ? { devBootstrapToken } : {}),
  };
}
