// Unit tests for `resolveProfileLocation` — the 4-tier precedence resolver
// added in Phase 4.1 so standalone-binary users (no monorepo) still get a
// sensible profile directory.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import path from "path";
import os from "os";

import { resolveProfileLocation } from "./profile";

async function mkTemp(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe("resolveProfileLocation", () => {
  let repoLike: string;
  let xdgBase: string;
  let nonRepoCwd: string;

  beforeEach(async () => {
    // A directory that looks like the monorepo root (pnpm-workspace.yaml).
    repoLike = await mkTemp("profile-resolve-repo-");
    await fs.writeFile(
      path.join(repoLike, "pnpm-workspace.yaml"),
      "packages: []\n",
    );

    // A directory that stands in for $XDG_CONFIG_HOME.
    xdgBase = await mkTemp("profile-resolve-xdg-");

    // A cwd that is NOT a monorepo.
    nonRepoCwd = await mkTemp("profile-resolve-non-repo-");
  });

  afterEach(async () => {
    await Promise.all([
      fs.rm(repoLike, { recursive: true, force: true }),
      fs.rm(xdgBase, { recursive: true, force: true }),
      fs.rm(nonRepoCwd, { recursive: true, force: true }),
    ]);
  });

  it("tier 1: --profile-dir flag wins even when other tiers are present", () => {
    const flagDir = path.join(xdgBase, "custom");
    const loc = resolveProfileLocation({
      flagDir,
      env: { COMMUNE_CLI_PROFILE_DIR: "/ignored", XDG_CONFIG_HOME: xdgBase },
      startDir: repoLike, // would otherwise be "monorepo"
    });
    expect(loc.source).toBe("flag");
    expect(loc.dir).toBe(flagDir);
    expect(loc.file).toBe(path.join(flagDir, "profile.json"));
    expect(loc.repoRoot).toBeUndefined();
  });

  it("tier 2: COMMUNE_CLI_PROFILE_DIR env var wins over monorepo/xdg", () => {
    const envDir = path.join(xdgBase, "from-env");
    const loc = resolveProfileLocation({
      env: { COMMUNE_CLI_PROFILE_DIR: envDir, XDG_CONFIG_HOME: xdgBase },
      startDir: repoLike,
    });
    expect(loc.source).toBe("env");
    expect(loc.dir).toBe(envDir);
  });

  it("tier 3: monorepo walk finds pnpm-workspace.yaml", () => {
    const loc = resolveProfileLocation({
      env: { XDG_CONFIG_HOME: xdgBase },
      startDir: repoLike,
    });
    expect(loc.source).toBe("monorepo");
    expect(loc.repoRoot).toBe(repoLike);
    expect(loc.dir).toBe(path.join(repoLike, ".commune-cli"));
  });

  it("tier 3: monorepo walk works from a nested subdirectory", async () => {
    const nested = path.join(repoLike, "a", "b", "c");
    await fs.mkdir(nested, { recursive: true });
    const loc = resolveProfileLocation({
      env: { XDG_CONFIG_HOME: xdgBase },
      startDir: nested,
    });
    expect(loc.source).toBe("monorepo");
    expect(loc.repoRoot).toBe(repoLike);
  });

  it("tier 4: XDG fallback when outside any monorepo", () => {
    const loc = resolveProfileLocation({
      env: { XDG_CONFIG_HOME: xdgBase },
      startDir: nonRepoCwd,
    });
    expect(loc.source).toBe("xdg");
    expect(loc.dir).toBe(path.join(xdgBase, "commune-cli"));
    expect(loc.repoRoot).toBeUndefined();
  });

  it("tier 4: XDG fallback defaults to ~/.config/commune-cli when XDG_CONFIG_HOME unset", () => {
    const loc = resolveProfileLocation({
      env: {},
      startDir: nonRepoCwd,
    });
    expect(loc.source).toBe("xdg");
    expect(loc.dir).toBe(path.join(os.homedir(), ".config", "commune-cli"));
  });

  it("resolves --profile-dir to an absolute path", () => {
    const loc = resolveProfileLocation({
      flagDir: "./relative/path",
      env: {},
    });
    expect(path.isAbsolute(loc.dir)).toBe(true);
  });
});
