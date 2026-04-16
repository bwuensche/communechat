// Repo-local profile store for commune-cli.
//
// In the monorepo, profile files live at `.commune-cli/profile.json` at the
// repo root so:
//   - Multiple checkouts of the repo can hold independent profiles.
//   - `git clean -fdx` wipes dev credentials cleanly.
//   - The monorepo-invoked use case (`pnpm commune-cli …`) is the primary
//     path, and we don't pollute the user's home directory.
//
// For standalone-binary users (Phase 4.1, no monorepo), the CLI falls back
// to `$XDG_CONFIG_HOME/commune-cli/` (default `~/.config/commune-cli/`).
//
// Resolution precedence (profile directory):
//   1. --profile-dir flag
//   2. COMMUNE_CLI_PROFILE_DIR env var
//   3. Walk up from cwd for `pnpm-workspace.yaml` (monorepo mode)
//   4. XDG fallback: $XDG_CONFIG_HOME ?? ~/.config → `<base>/commune-cli/`
//
// Invariants (all tiers):
//   - The directory is created with mode 0700 and the file with mode 0600.
//   - Writes go through an atomic temp-file + rename.
//   - Every write is protected by a `proper-lockfile` lock on the directory.
//   - On read, the JSON is parsed through a Zod schema; corrupt files throw.
//   - Monorepo mode: `.commune-cli/` MUST be in the repo `.gitignore` —
//     self-tested at bootstrap startup. Standalone mode skips the check
//     (the config lives outside any git tree by construction).
//
// Override precedence (for token/URL resolution inside a profile):
//   1. Explicit CLI flag (--token, --url, --profile)
//   2. Environment variable (COMMUNE_TOKEN, COMMUNE_API_URL)
//   3. Active profile file entry
//   4. Hard-coded defaults (http://localhost:3000)

import { promises as fs, existsSync } from "fs";
import path from "path";
import os from "os";
import properLockfile from "proper-lockfile";
import { z } from "zod";

import { CliError } from "./errors";

const PROFILE_DIR_NAME = ".commune-cli";
const PROFILE_FILE_NAME = "profile.json";
const STANDALONE_SUBDIR = "commune-cli";

// Defaults used when the profile is missing and no env/flag override exists.
export const DEFAULT_API_URL = "http://localhost:3000";
export const DEFAULT_ADMIN_URL = "http://localhost:3005";

/**
 * Zod schema for the on-disk profile format. Mirrors the TypeScript interface
 * below but validates at runtime so corrupt files fail loudly.
 */
const profileEntrySchema = z.object({
  apiUrl: z
    .url()
    .refine(
      (url) => url.startsWith("https://") || url.startsWith("http://"),
      "API URL must use http or https",
    ),
  adminUrl: z
    .url()
    .refine(
      (url) => url.startsWith("https://") || url.startsWith("http://"),
      "Admin URL must use http or https",
    )
    .optional(),
  token: z.string().optional(),
  csrfToken: z
    .string()
    .regex(/^[0-9a-f]{64}$/, "csrfToken must be 64 hex characters")
    .optional(),
  adminApiKey: z
    .string()
    .min(32, "adminApiKey must be at least 32 characters (server requirement)")
    .optional(),
  userId: z.string().optional(),
  email: z.string().optional(),
  bootstrapServerId: z.string().optional(),
  bootstrapChannelId: z.string().optional(),
  // Runtime defaults used by `resolveServerId` / `resolveChannelId` when the
  // corresponding --server-id / --channel-id flag is omitted. Edited via
  // `commune-cli config defaults set|show|clear`. Separate from
  // bootstrap*Id fields so `dev bootstrap` idempotency reasoning is
  // unaffected. Both keys optional — empty object is valid.
  defaults: z
    .object({
      serverId: z.string().optional(),
      channelId: z.string().optional(),
    })
    .optional(),
});

const profileFileSchema = z.object({
  version: z.literal(1),
  current: z.string(),
  profiles: z.record(z.string(), profileEntrySchema),
});

export type ProfileEntry = z.infer<typeof profileEntrySchema>;
export type ProfileFile = z.infer<typeof profileFileSchema>;

export type ProfileDirSource = "flag" | "env" | "monorepo" | "xdg";

/**
 * ProfileLocation narrowed to the monorepo tier. Used by tests that build
 * a throwaway repo via `createTempProfileLocation` and want to clean up
 * `loc.repoRoot` without a non-null assertion.
 */
export type MonorepoProfileLocation = ProfileLocation & { repoRoot: string };

export interface ProfileLocation {
  /** Which precedence tier produced this location. */
  source: ProfileDirSource;
  /**
   * Monorepo root when `source === "monorepo"`, undefined otherwise. Used
   * only by `checkGitignore()` — a standalone binary outside any repo has
   * nothing to check.
   */
  repoRoot?: string;
  /** The `.commune-cli/` (monorepo) or `commune-cli/` (standalone) directory. */
  dir: string;
  /** Absolute path to profile.json inside `dir`. */
  file: string;
}

/**
 * Locate the repo root by walking upward from `startDir` until we find a
 * `pnpm-workspace.yaml` file. Returns undefined (not an error) when the
 * marker is not found — the XDG fallback handles the non-monorepo case.
 */
export function findRepoRoot(
  startDir: string = process.cwd(),
): string | undefined {
  let dir = path.resolve(startDir);
  const root = path.parse(dir).root;
  while (true) {
    const marker = path.join(dir, "pnpm-workspace.yaml");
    if (existsSync(marker)) {
      return dir;
    }
    if (dir === root) {
      return undefined;
    }
    dir = path.dirname(dir);
  }
}

function xdgConfigHome(env: NodeJS.ProcessEnv): string {
  return env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.length > 0
    ? env.XDG_CONFIG_HOME
    : path.join(os.homedir(), ".config");
}

export interface ResolveProfileDirOptions {
  /** --profile-dir <dir> flag value, if the user passed one. */
  flagDir?: string;
  /** Process environment, for testing. Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Cwd for the monorepo walk. Defaults to process.cwd(). */
  startDir?: string;
}

/**
 * Resolve the profile directory according to the 4-tier precedence. Pure
 * (no I/O) — returns the computed location without creating anything on
 * disk. `writeProfileFile()` creates the directory lazily on first write
 * with the required 0700 mode.
 */
export function resolveProfileLocation(
  opts: ResolveProfileDirOptions = {},
): ProfileLocation {
  const env = opts.env ?? process.env;
  const startDir = opts.startDir ?? process.cwd();

  if (opts.flagDir && opts.flagDir.length > 0) {
    const dir = path.resolve(opts.flagDir);
    return {
      source: "flag",
      dir,
      file: path.join(dir, PROFILE_FILE_NAME),
    };
  }

  const envDir = env.COMMUNE_CLI_PROFILE_DIR;
  if (envDir && envDir.length > 0) {
    const dir = path.resolve(envDir);
    return {
      source: "env",
      dir,
      file: path.join(dir, PROFILE_FILE_NAME),
    };
  }

  const repoRoot = findRepoRoot(startDir);
  if (repoRoot) {
    const dir = path.join(repoRoot, PROFILE_DIR_NAME);
    return {
      source: "monorepo",
      repoRoot,
      dir,
      file: path.join(dir, PROFILE_FILE_NAME),
    };
  }

  const dir = path.join(xdgConfigHome(env), STANDALONE_SUBDIR);
  return {
    source: "xdg",
    dir,
    file: path.join(dir, PROFILE_FILE_NAME),
  };
}

/**
 * Legacy wrapper preserved for existing callers that pass a `startDir`
 * string (tests, dev-secret resolver). New code should call
 * `resolveProfileLocation({ flagDir, env })` directly so the flag and env
 * tiers are honored.
 */
export function getProfileLocation(
  startDir: string = process.cwd(),
): ProfileLocation {
  return resolveProfileLocation({ startDir });
}

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  // Belt and suspenders: mkdir({ recursive: true }) ignores mode on existing
  // dirs. Chmod to tighten it if someone created it with looser perms.
  try {
    await fs.chmod(dir, 0o700);
  } catch {
    // best-effort — on some filesystems chmod is a no-op
  }
}

function emptyProfileFile(): ProfileFile {
  return {
    version: 1,
    current: "dev",
    profiles: {},
  };
}

/**
 * Read the profile file. Returns an empty profile structure if the file
 * does not exist yet — callers can treat "no profile" as a normal state.
 * Throws CliError if the file is present but corrupt.
 */
export async function readProfileFile(
  location: ProfileLocation = getProfileLocation(),
): Promise<ProfileFile> {
  try {
    const raw = await fs.readFile(location.file, "utf8");
    const parsed = JSON.parse(raw);
    const validated = profileFileSchema.safeParse(parsed);
    if (!validated.success) {
      throw new CliError({
        code: "E_GENERIC",
        message: `Profile file at ${location.file} is malformed: ${validated.error.message}`,
        hint: `Delete ${location.file} and re-run \`commune-cli dev bootstrap\` to recreate it.`,
      });
    }
    return validated.data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return emptyProfileFile();
    }
    if (err instanceof CliError) throw err;
    throw new CliError({
      code: "E_GENERIC",
      message: `Failed to read profile file: ${(err as Error).message}`,
      cause: err,
    });
  }
}

/**
 * Atomically write the profile file: lock the directory, write to a .tmp
 * sibling, fsync, rename into place, release the lock.
 *
 * On fresh install the target directory may not exist yet — we create it
 * with mode 0700 first. The file itself is created with mode 0600.
 */
export async function writeProfileFile(
  profile: ProfileFile,
  location: ProfileLocation = getProfileLocation(),
): Promise<void> {
  await ensureDir(location.dir);

  // proper-lockfile requires the resource to exist before locking.
  // Create an empty file if needed so we have something to lock against.
  try {
    await fs.access(location.file);
  } catch {
    await fs.writeFile(location.file, "", { mode: 0o600 });
  }

  const release = await properLockfile.lock(location.file, {
    retries: { retries: 5, minTimeout: 50, maxTimeout: 200 },
    stale: 10_000,
  });
  try {
    const tmp = `${location.file}.${process.pid}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(profile, null, 2) + "\n";
    const handle = await fs.open(tmp, "w", 0o600);
    try {
      await handle.writeFile(serialized);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, location.file);
    // Tighten perms in case umask loosened them.
    try {
      await fs.chmod(location.file, 0o600);
    } catch {
      // best-effort
    }
  } finally {
    await release();
  }
}

/**
 * Load a profile entry by name (or the `current` entry if name is omitted).
 * Returns `null` if the profile file is empty (no bootstrap has run yet) or
 * the requested name doesn't exist.
 */
export async function loadProfile(
  name?: string,
  location?: ProfileLocation,
): Promise<{ name: string; entry: ProfileEntry } | null> {
  const file = await readProfileFile(location);
  const resolvedName = name ?? file.current;
  const entry = file.profiles[resolvedName];
  if (!entry) return null;
  return { name: resolvedName, entry };
}

/**
 * Save (upsert) a named profile. Any missing fields on the new entry
 * default to the existing entry's values — this is the primary helper the
 * bootstrap state machine uses to write profile state incrementally.
 */
export async function saveProfile(
  name: string,
  entry: Partial<ProfileEntry>,
  location: ProfileLocation = getProfileLocation(),
): Promise<ProfileEntry> {
  const file = await readProfileFile(location);
  const existing = file.profiles[name] ?? { apiUrl: DEFAULT_API_URL };
  const merged: ProfileEntry = { ...existing, ...entry };
  // Require apiUrl to exist after merge — it's the only non-optional field.
  if (!merged.apiUrl) merged.apiUrl = DEFAULT_API_URL;

  const next: ProfileFile = {
    ...file,
    current: file.current || name,
    profiles: { ...file.profiles, [name]: merged },
  };
  await writeProfileFile(next, location);
  return merged;
}

export async function setCurrentProfile(
  name: string,
  location: ProfileLocation = getProfileLocation(),
): Promise<void> {
  const file = await readProfileFile(location);
  if (!file.profiles[name]) {
    throw new CliError({
      code: "E_NOT_FOUND",
      message: `Profile "${name}" does not exist`,
      hint: "Create it first: `commune-cli auth login --profile " + name + "`",
    });
  }
  await writeProfileFile({ ...file, current: name }, location);
}

export async function clearProfile(
  name: string,
  location: ProfileLocation = getProfileLocation(),
): Promise<void> {
  const file = await readProfileFile(location);
  if (!file.profiles[name]) return; // noop
  const rest = { ...file.profiles };
  delete rest[name];
  const next: ProfileFile = {
    ...file,
    profiles: rest,
    current:
      file.current === name ? (Object.keys(rest)[0] ?? "dev") : file.current,
  };
  await writeProfileFile(next, location);
}

export async function listProfiles(
  location?: ProfileLocation,
): Promise<{ current: string; names: string[] }> {
  const file = await readProfileFile(location);
  return { current: file.current, names: Object.keys(file.profiles) };
}

/**
 * Combined "what should I use as apiUrl + token?" resolver. Implements the
 * override precedence documented at the top of this file. Returns a partial
 * ProfileEntry — callers treat missing fields as "use default" or error out
 * if the field is required.
 */
export interface ResolveOptions {
  profileName?: string;
  tokenFlag?: string;
  urlFlag?: string;
  adminUrlFlag?: string;
  env?: NodeJS.ProcessEnv;
  location?: ProfileLocation;
}

export interface ResolvedProfile {
  name: string;
  apiUrl: string;
  adminUrl?: string;
  token?: string;
  entry?: ProfileEntry;
}

export async function resolveProfile(
  opts: ResolveOptions = {},
): Promise<ResolvedProfile> {
  const env = opts.env ?? process.env;
  const loaded = await loadProfile(opts.profileName, opts.location);

  const apiUrl =
    opts.urlFlag ??
    env.COMMUNE_API_URL ??
    loaded?.entry.apiUrl ??
    DEFAULT_API_URL;

  const adminUrl =
    opts.adminUrlFlag ?? env.COMMUNE_ADMIN_URL ?? loaded?.entry.adminUrl;

  const token = opts.tokenFlag ?? env.COMMUNE_TOKEN ?? loaded?.entry.token;

  return {
    name: loaded?.name ?? opts.profileName ?? "dev",
    apiUrl,
    ...(adminUrl ? { adminUrl } : {}),
    ...(token ? { token } : {}),
    ...(loaded?.entry ? { entry: loaded.entry } : {}),
  };
}

/**
 * Self-test: verify that `.commune-cli/` is in the repo `.gitignore`. Called
 * on `dev bootstrap` entry so that agents never accidentally commit a profile
 * containing their API token. Returns a warning string when misconfigured;
 * returns null when all good or when the check is not applicable (standalone
 * binary mode, not inside a monorepo). Deliberately non-fatal.
 */
export async function checkGitignore(
  location: ProfileLocation = getProfileLocation(),
): Promise<string | null> {
  if (!location.repoRoot) {
    // Not in a monorepo — profile is stored under XDG, nothing to gitignore.
    return null;
  }
  const gitignorePath = path.join(location.repoRoot, ".gitignore");
  try {
    const contents = await fs.readFile(gitignorePath, "utf8");
    const lines = contents.split("\n").map((l) => l.trim());
    const hasRule = lines.some(
      (l) =>
        l === ".commune-cli/" || l === ".commune-cli" || l === "/.commune-cli/",
    );
    if (hasRule) return null;
    return `.commune-cli/ is not in ${gitignorePath}. Your profile may get committed. Add \`.commune-cli/\` to .gitignore.`;
  } catch {
    return `Could not read ${gitignorePath} to verify .commune-cli/ is gitignored.`;
  }
}

/**
 * For tests: build a ProfileLocation rooted at a temp directory. The caller
 * is responsible for cleanup. Returns a narrowed type that guarantees
 * `repoRoot` is defined, so tests can `fs.rm(loc.repoRoot, …)` without
 * asserting.
 */
export async function createTempProfileLocation(
  prefix = "commune-cli-test-",
): Promise<ProfileLocation & { repoRoot: string }> {
  const repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  // Fake a pnpm-workspace.yaml so findRepoRoot can locate it if needed.
  await fs.writeFile(
    path.join(repoRoot, "pnpm-workspace.yaml"),
    "packages: []\n",
  );
  const dir = path.join(repoRoot, PROFILE_DIR_NAME);
  const file = path.join(dir, PROFILE_FILE_NAME);
  return { source: "monorepo", repoRoot, dir, file };
}

/**
 * For tests: build a standalone-mode ProfileLocation (simulates the XDG
 * fallback when running outside the monorepo). The caller is responsible
 * for cleanup.
 */
export async function createTempXdgProfileLocation(
  prefix = "commune-cli-test-xdg-",
): Promise<ProfileLocation> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const dir = path.join(base, STANDALONE_SUBDIR);
  const file = path.join(dir, PROFILE_FILE_NAME);
  return { source: "xdg", dir, file };
}
