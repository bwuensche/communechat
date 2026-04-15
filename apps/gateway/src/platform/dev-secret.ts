// Shared dev-bootstrap secret file — coordinated with commune-cli.
//
// The gateway and commune-cli need to agree on a bearer-equal value used to
// unlock env-gated dev routes (`/api/v1/dev/*`). Historically, users had to
// export `DEV_BOOTSTRAP_TOKEN` on the gateway process AND
// `COMMUNE_DEV_BOOTSTRAP_TOKEN` in the CLI shell, keeping the two in sync
// manually. This helper removes that dance for local dev:
//
//   1. If `DEV_BOOTSTRAP_TOKEN` is already set in the env, use it (respects
//      existing CI/staging workflows unchanged).
//   2. Otherwise, in non-production, read `<repo>/.commune-cli/dev-secret` if
//      it exists. This is the file the CLI (via `context.ts`) also reads as
//      its file-backed fallback for the dev token.
//   3. Otherwise, generate 256 bits of random entropy, write the file atomically
//      with mode 0600, and use that.
//
// The file is gitignored (`.commune-cli/` at repo root) and deliberately
// local-only. In production (`NODE_ENV === 'production'`) this function
// short-circuits to `undefined` and touches nothing on disk — dev routes
// stay unmounted unless an operator explicitly sets the env var.

import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Logger } from "@commune/utils/logger";

const MIN_SECRET_LENGTH = 16;
const SECRET_DIR_NAME = ".commune-cli";
const SECRET_FILE_NAME = "dev-secret";

// Walk up from this source file until we find `pnpm-workspace.yaml`. Using
// `import.meta.url` (not `process.cwd()`) is deterministic regardless of how
// the gateway is launched (turbo, bun directly, docker bind-mount).
function findRepoRoot(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  let dir = here;
  const root = path.parse(dir).root;
  while (dir !== root) {
    // Path derived from compiled source location, not user input.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

export function getDevSecretPath(repoRoot: string): string {
  return path.join(repoRoot, SECRET_DIR_NAME, SECRET_FILE_NAME);
}

// Paths below are derived from the gateway's repo root + fixed filenames,
// never from user input — safe to disable the non-literal fs filename check.
/* eslint-disable security/detect-non-literal-fs-filename */

function readSecretFile(filePath: string): string | undefined {
  try {
    const value = readFileSync(filePath, "utf8").trim();
    return value.length >= MIN_SECRET_LENGTH ? value : undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

function writeSecretFile(filePath: string, value: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, value, { mode: 0o600 });
  renameSync(tmp, filePath);
}

/* eslint-enable security/detect-non-literal-fs-filename */

export interface ResolveOptions {
  /** Override repo-root detection (used by tests). */
  repoRoot?: string;
  /** Override env source (used by tests). */
  env?: NodeJS.ProcessEnv;
  /** Override RNG (used by tests). */
  generate?: () => string;
}

export interface ResolvedDevSecret {
  value: string;
  source: "env" | "file" | "generated";
  path?: string;
}

/**
 * Resolve the dev-bootstrap secret using env > file > generated, with a hard
 * production short-circuit. Returns `undefined` when no secret can be
 * produced (production, or non-production without a repo root).
 */
export function resolveDevBootstrapSecret(
  logger: Logger,
  opts: ResolveOptions = {},
): ResolvedDevSecret | undefined {
  const env = opts.env ?? process.env;

  if (env.NODE_ENV === "production") return undefined;

  if (env.DEV_BOOTSTRAP_TOKEN && env.DEV_BOOTSTRAP_TOKEN.length > 0) {
    logger.info(
      "Dev bootstrap secret: using DEV_BOOTSTRAP_TOKEN from environment",
    );
    return { value: env.DEV_BOOTSTRAP_TOKEN, source: "env" };
  }

  const repoRoot = opts.repoRoot ?? findRepoRoot();
  if (!repoRoot) {
    logger.warn(
      "Dev bootstrap secret: could not locate repo root (no pnpm-workspace.yaml). Dev routes disabled.",
    );
    return undefined;
  }

  const secretPath = getDevSecretPath(repoRoot);

  const existing = readSecretFile(secretPath);
  if (existing) {
    logger.info(
      `Dev bootstrap secret: loaded from ${path.relative(repoRoot, secretPath)}`,
    );
    return { value: existing, source: "file", path: secretPath };
  }

  const generated = opts.generate
    ? opts.generate()
    : randomBytes(32).toString("base64url");
  writeSecretFile(secretPath, generated);
  logger.info(
    `Dev bootstrap secret: generated at ${path.relative(repoRoot, secretPath)} (mode 0600)`,
  );
  return { value: generated, source: "generated", path: secretPath };
}
