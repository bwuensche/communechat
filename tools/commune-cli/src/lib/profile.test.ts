import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import path from "path";

import {
  createTempProfileLocation,
  saveProfile,
  loadProfile,
  clearProfile,
  readProfileFile,
  listProfiles,
  checkGitignore,
  writeProfileFile,
  type MonorepoProfileLocation,
} from "./profile";

describe("profile store", () => {
  let loc: MonorepoProfileLocation;

  beforeEach(async () => {
    loc = await createTempProfileLocation();
  });

  afterEach(async () => {
    await fs.rm(loc.repoRoot, { recursive: true, force: true });
  });

  it("returns an empty profile structure when file is absent", async () => {
    const file = await readProfileFile(loc);
    expect(file.version).toBe(1);
    expect(file.profiles).toEqual({});
  });

  it("saveProfile persists a new entry atomically", async () => {
    const entry = await saveProfile(
      "dev",
      { apiUrl: "http://localhost:3000", token: "cmc_test" },
      loc,
    );
    expect(entry.apiUrl).toBe("http://localhost:3000");
    expect(entry.token).toBe("cmc_test");

    const roundtrip = await loadProfile("dev", loc);
    expect(roundtrip?.entry.token).toBe("cmc_test");
  });

  it("saveProfile merges with existing entries", async () => {
    await saveProfile(
      "dev",
      { apiUrl: "http://localhost:3000", token: "cmc_first" },
      loc,
    );
    await saveProfile(
      "dev",
      { apiUrl: "http://localhost:3000", userId: "usr_1" },
      loc,
    );
    const loaded = await loadProfile("dev", loc);
    expect(loaded?.entry.token).toBe("cmc_first");
    expect(loaded?.entry.userId).toBe("usr_1");
  });

  it("clearProfile removes the entry and updates current", async () => {
    await saveProfile("dev", { apiUrl: "http://localhost:3000" }, loc);
    await clearProfile("dev", loc);
    const after = await loadProfile("dev", loc);
    expect(after).toBeNull();
  });

  it("writes the file with 0600 permissions", async () => {
    await saveProfile("dev", { apiUrl: "http://localhost:3000" }, loc);
    const stat = await fs.stat(loc.file);
    // Mask out the file type bits and check the permission bits.
    const perms = stat.mode & 0o777;
    expect(perms).toBe(0o600);
  });

  it("creates the directory with 0700 permissions", async () => {
    await saveProfile("dev", { apiUrl: "http://localhost:3000" }, loc);
    const stat = await fs.stat(loc.dir);
    const perms = stat.mode & 0o777;
    expect(perms).toBe(0o700);
  });

  it("rejects malformed profile files loudly", async () => {
    await fs.mkdir(loc.dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(loc.file, "{ not valid json", { mode: 0o600 });
    await expect(readProfileFile(loc)).rejects.toThrow();
  });

  it("listProfiles returns a summary", async () => {
    await saveProfile("dev", { apiUrl: "http://localhost:3000" }, loc);
    await saveProfile("prod", { apiUrl: "https://commune.example" }, loc);
    const { current, names } = await listProfiles(loc);
    expect(names.sort()).toEqual(["dev", "prod"]);
    expect(current).toBeTruthy();
  });

  it("checkGitignore warns when .commune-cli/ rule is missing", async () => {
    // Temp repo has no .gitignore at all — warning expected.
    const warning = await checkGitignore(loc);
    expect(warning).not.toBeNull();
  });

  it("checkGitignore passes when the rule is present", async () => {
    await fs.writeFile(
      path.join(loc.repoRoot, ".gitignore"),
      "node_modules/\n.commune-cli/\n",
    );
    const warning = await checkGitignore(loc);
    expect(warning).toBeNull();
  });

  it("accepts an optional `defaults` block with serverId/channelId", async () => {
    const entry = await saveProfile(
      "dev",
      {
        apiUrl: "http://localhost:3000",
        defaults: { serverId: "srv_abc", channelId: "ch_xyz" },
      },
      loc,
    );
    expect(entry.defaults?.serverId).toBe("srv_abc");
    expect(entry.defaults?.channelId).toBe("ch_xyz");

    const loaded = await loadProfile("dev", loc);
    expect(loaded?.entry.defaults).toEqual({
      serverId: "srv_abc",
      channelId: "ch_xyz",
    });
  });

  it("treats a profile without a `defaults` block as valid (backward compat)", async () => {
    // Hand-write a profile file with no defaults field — mirrors what an
    // older CLI version would have written.
    await fs.mkdir(loc.dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(
      loc.file,
      JSON.stringify({
        version: 1,
        current: "dev",
        profiles: {
          dev: { apiUrl: "http://localhost:3000", token: "cmc_x" },
        },
      }),
      { mode: 0o600 },
    );
    const loaded = await loadProfile("dev", loc);
    expect(loaded?.entry.defaults).toBeUndefined();
    expect(loaded?.entry.token).toBe("cmc_x");
  });

  it("rejects a malformed `defaults` block (non-string field)", async () => {
    await fs.mkdir(loc.dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(
      loc.file,
      JSON.stringify({
        version: 1,
        current: "dev",
        profiles: {
          dev: {
            apiUrl: "http://localhost:3000",
            defaults: { serverId: 42 },
          },
        },
      }),
      { mode: 0o600 },
    );
    await expect(readProfileFile(loc)).rejects.toThrow();
  });

  it("writeProfileFile survives concurrent writes under lock", async () => {
    // Prime the file so proper-lockfile has something to lock against.
    await writeProfileFile({ version: 1, current: "dev", profiles: {} }, loc);
    const n = 4;
    // Fire several saves concurrently; the lock should serialize them.
    await Promise.all(
      Array.from({ length: n }, (_, i) =>
        saveProfile(
          "dev",
          { apiUrl: "http://localhost:3000", userId: `usr_${i}` },
          loc,
        ),
      ),
    );
    const loaded = await loadProfile("dev", loc);
    expect(loaded?.entry.userId).toMatch(/^usr_\d$/);
  });
});
