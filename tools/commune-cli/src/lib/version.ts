// Single source of truth for the CLI version string and build-time defines.
// Bump CLI_VERSION alongside `tools/commune-cli/package.json`. The schema
// dump embeds it, and `commune-cli --version` reads it.
//
// BUILD_ROUTE_HASH / BUILD_COMMIT are populated by `bun build --compile
// --define BUILD_ROUTE_HASH="<hash>" --define BUILD_COMMIT="<sha>"` when
// producing a standalone binary (see .github/workflows/commune-cli-release.yml
// and tools/commune-cli/install.sh). In dev (`tsx` / `pnpm commune-cli`)
// they stay "dev", which the runtime drift check treats as an opt-out —
// dev drift is covered by the live-gateway integration tests instead (see
// DESIGN §P7).
//
// We expose the values as functions rather than constants so tests can
// `vi.spyOn(module, "getBuildRouteHash")` without fighting ES module live-
// binding semantics. Bun's --define string replacement works inside
// function bodies the same as at module top-level.

export const CLI_VERSION = "0.1.0";

declare const BUILD_ROUTE_HASH: string | undefined;
declare const BUILD_COMMIT: string | undefined;

export function getBuildRouteHash(): string {
  return typeof BUILD_ROUTE_HASH === "string" ? BUILD_ROUTE_HASH : "dev";
}

export function getBuildCommit(): string {
  return typeof BUILD_COMMIT === "string" ? BUILD_COMMIT : "dev";
}

/**
 * Whether this binary embeds a real build-time route hash. Dev (`tsx`) runs
 * return false; compiled standalone binaries return true. The runtime drift
 * check only runs when this is true.
 */
export function isStandaloneBuild(): boolean {
  return getBuildRouteHash() !== "dev";
}
