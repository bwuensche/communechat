// Gateway runtime-version metadata served at GET /api/v1/meta/version.
//
// Used by commune-cli to detect route drift between a standalone binary
// (which embeds a build-time routeHash) and the gateway it is talking to.
// If the binary's embedded hash does not match the gateway's current hash,
// some (method, path) pair has been added, removed, or renamed — the CLI
// refuses the call to preserve the P7 "types are the API" guarantee.
//
// routeHash: stable hash of sorted "METHOD PATH" pairs over the Hono
// route registry. 16 hex chars (first 16 of sha256).
// commune: gateway package version (process.env.npm_package_version).
// gitCommit: short git SHA if available, for debuggability only — the CLI
// never uses it for matching.

export interface MetaVersionResponse {
  commune: string;
  routeHash: string;
  gitCommit?: string;
}

/**
 * Canonical path for the gateway's route-drift handshake endpoint. Exported
 * so the gateway mount and the CLI client reference the same string and a
 * rename cannot silently diverge.
 */
export const META_VERSION_PATH = "/api/v1/meta/version";
