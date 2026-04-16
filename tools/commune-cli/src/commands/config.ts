// `commune-cli config defaults {set,show,clear}` — manage profile-scoped
// runtime defaults for --server-id / --channel-id.
//
// Defaults are stored in the active profile entry under the `defaults` key
// (see lib/profile.ts profileEntrySchema). They are consulted by the
// resolveServerId / resolveChannelId helpers in commands/_helpers.ts when the
// corresponding flag is omitted.
//
// No HTTP — purely local profile I/O. Exit codes: 0 (ok), 1 (generic I/O /
// corrupt profile), 2 (usage).

import type { Command } from "commander";

import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";
import {
  getProfileLocation,
  readProfileFile,
  writeProfileFile,
  type ProfileLocation,
} from "../lib/profile";

interface SetOptions {
  serverId?: string;
  channelId?: string;
}

interface ClearOptions {
  serverId?: boolean;
  channelId?: boolean;
  all?: boolean;
}

type ShowOptions = Record<string, never>;

interface DefaultsView {
  profile: string;
  defaults: { serverId: string | null; channelId: string | null };
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests)
// ---------------------------------------------------------------------------

export async function setDefaults(
  profileName: string,
  patch: { serverId?: string; channelId?: string },
  location: ProfileLocation = getProfileLocation(),
): Promise<DefaultsView> {
  if (!patch.serverId && !patch.channelId) {
    throw new CliError({
      code: "E_USAGE",
      message:
        "`config defaults set` requires at least one of --server-id or --channel-id",
    });
  }
  const file = await readProfileFile(location);
  const existing = file.profiles[profileName];
  if (!existing) {
    throw new CliError({
      code: "E_USAGE",
      message: `Profile "${profileName}" does not exist`,
      hint: "Run `commune-cli dev bootstrap` or `commune-cli auth login` first.",
    });
  }
  const nextDefaults = {
    ...(existing.defaults ?? {}),
    ...(patch.serverId ? { serverId: patch.serverId } : {}),
    ...(patch.channelId ? { channelId: patch.channelId } : {}),
  };
  const nextEntry = { ...existing, defaults: nextDefaults };
  await writeProfileFile(
    {
      ...file,
      profiles: { ...file.profiles, [profileName]: nextEntry },
    },
    location,
  );
  return viewFromEntry(profileName, nextDefaults);
}

export async function showDefaults(
  profileName: string,
  location: ProfileLocation = getProfileLocation(),
): Promise<DefaultsView> {
  const file = await readProfileFile(location);
  const entry = file.profiles[profileName];
  return viewFromEntry(profileName, entry?.defaults);
}

export async function clearDefaults(
  profileName: string,
  which: { serverId?: boolean; channelId?: boolean; all?: boolean },
  location: ProfileLocation = getProfileLocation(),
): Promise<DefaultsView> {
  const clearServer = Boolean(which.all || which.serverId);
  const clearChannel = Boolean(which.all || which.channelId);
  if (!clearServer && !clearChannel) {
    throw new CliError({
      code: "E_USAGE",
      message:
        "`config defaults clear` requires --server-id, --channel-id, or --all",
    });
  }
  const file = await readProfileFile(location);
  const existing = file.profiles[profileName];
  if (!existing) {
    // Nothing to clear — treat as a no-op success so scripts are idempotent.
    return viewFromEntry(profileName, undefined);
  }
  const currentDefaults = existing.defaults ?? {};
  const nextDefaults: { serverId?: string; channelId?: string } = {};
  if (!clearServer && currentDefaults.serverId) {
    nextDefaults.serverId = currentDefaults.serverId;
  }
  if (!clearChannel && currentDefaults.channelId) {
    nextDefaults.channelId = currentDefaults.channelId;
  }
  const nextEntry = { ...existing };
  if (Object.keys(nextDefaults).length === 0) {
    delete nextEntry.defaults;
  } else {
    nextEntry.defaults = nextDefaults;
  }
  await writeProfileFile(
    {
      ...file,
      profiles: { ...file.profiles, [profileName]: nextEntry },
    },
    location,
  );
  return viewFromEntry(profileName, nextEntry.defaults);
}

function viewFromEntry(
  profileName: string,
  defaults: { serverId?: string; channelId?: string } | undefined,
): DefaultsView {
  return {
    profile: profileName,
    defaults: {
      serverId: defaults?.serverId ?? null,
      channelId: defaults?.channelId ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const config = program
    .command("config")
    .description("Manage profile-scoped CLI configuration (local, no HTTP)");

  const defaults = config
    .command("defaults")
    .description(
      "Manage runtime defaults for --server-id / --channel-id on the active profile",
    );

  // -- set ----------------------------------------------------------------
  const setCmd = defaults
    .command("set")
    .description(
      "Set default --server-id and/or --channel-id on the active profile",
    )
    .option("--server-id <id>", "Default server id for commands that need one")
    .option(
      "--channel-id <id>",
      "Default channel id for commands that need one",
    )
    .action(
      runHandler<SetOptions>(async (opts, ctx) => {
        const result = await setDefaults(
          ctx.profile.name,
          {
            ...(opts.serverId ? { serverId: opts.serverId } : {}),
            ...(opts.channelId ? { channelId: opts.channelId } : {}),
          },
          ctx.profileLocation,
        );
        emitSuccess(result);
      }),
    );
  withMeta(setCmd, {
    summary:
      "Set default --server-id / --channel-id on the active profile (local only, no HTTP)",
    examples: [
      "commune-cli config defaults set --channel-id ch_abc",
      "commune-cli config defaults set --server-id srv_abc --channel-id ch_abc",
    ],
    exitCodes: [0, 1, 2],
  });

  // -- show ---------------------------------------------------------------
  const showCmd = defaults
    .command("show")
    .description("Show the current defaults for the active profile")
    .action(
      runHandler<ShowOptions>(async (_opts, ctx) => {
        const result = await showDefaults(
          ctx.profile.name,
          ctx.profileLocation,
        );
        emitSuccess(result);
      }),
    );
  withMeta(showCmd, {
    summary: "Show default --server-id / --channel-id for the active profile",
    examples: ["commune-cli config defaults show"],
    exitCodes: [0, 1],
  });

  // -- clear --------------------------------------------------------------
  const clearCmd = defaults
    .command("clear")
    .description("Remove one or both defaults from the active profile")
    .option("--server-id", "Clear only the default server id")
    .option("--channel-id", "Clear only the default channel id")
    .option("--all", "Clear both defaults")
    .action(
      runHandler<ClearOptions>(async (opts, ctx) => {
        const result = await clearDefaults(
          ctx.profile.name,
          {
            ...(opts.serverId ? { serverId: true } : {}),
            ...(opts.channelId ? { channelId: true } : {}),
            ...(opts.all ? { all: true } : {}),
          },
          ctx.profileLocation,
        );
        emitSuccess(result);
      }),
    );
  withMeta(clearCmd, {
    summary: "Remove one or both defaults from the active profile",
    examples: [
      "commune-cli config defaults clear --channel-id",
      "commune-cli config defaults clear --all",
    ],
    exitCodes: [0, 1, 2],
  });

  withMeta(defaults, {
    summary:
      "Manage runtime defaults for --server-id / --channel-id on the active profile",
    examples: [
      "commune-cli config defaults set --channel-id ch_abc",
      "commune-cli config defaults show",
      "commune-cli config defaults clear --all",
    ],
    exitCodes: [0, 1],
  });

  withMeta(config, {
    summary: "Manage profile-scoped CLI configuration (local, no HTTP)",
    examples: [
      "commune-cli config defaults show",
      "commune-cli config defaults set --channel-id ch_abc",
    ],
    exitCodes: [0, 1],
  });
}
