// Read-only accessor for the shared dev-bootstrap secret file.
//
// The gateway (apps/gateway/src/platform/dev-secret.ts) writes this file on
// startup when `DEV_BOOTSTRAP_TOKEN` is unset, giving us a single source of
// truth that both processes can consult without hand-synchronized env vars.
//
// The CLI never creates the file. If it's missing, we return `undefined` and
// let the caller fall through to the next precedence level (or fail with a
// hint pointing at `pnpm dev`).

import { readFileSync } from "fs";
import path from "path";

const SECRET_FILE_NAME = "dev-secret";
const MIN_SECRET_LENGTH = 16;

/**
 * Canonical hint string shown whenever a command needs the dev bootstrap
 * token but can't find one. Kept in one place so all error paths stay in
 * sync as the resolution flow evolves.
 */
export const DEV_BOOTSTRAP_TOKEN_HINT =
  "Start the gateway with `pnpm dev` (it writes `.commune-cli/dev-secret` automatically), or pass --dev-token <value> / export COMMUNE_DEV_BOOTSTRAP_TOKEN.";

/**
 * Read the dev-bootstrap secret file sitting alongside `profile.json`.
 * `profileDir` is the `.commune-cli/` directory from `ProfileLocation.dir`.
 * Returns `undefined` on ENOENT or when the file is suspiciously short.
 */
export function readDevSecretFile(profileDir: string): string | undefined {
  const filePath = path.join(profileDir, SECRET_FILE_NAME);
  try {
    const value = readFileSync(filePath, "utf8").trim();
    return value.length >= MIN_SECRET_LENGTH ? value : undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}
