import { describe, it, expect, vi, beforeEach } from "vitest";
import { promises as fs } from "fs";
import path from "path";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import {
  checkProfile,
  checkToken,
  checkGateway,
  checkAuth,
  checkDevToken,
  checkDefaults,
  checkGitignoreEntry,
  runDoctor,
  maskToken,
} from "./doctor";
import {
  createTempProfileLocation,
  type MonorepoProfileLocation,
  type ProfileLocation,
  type ResolvedProfile,
} from "../lib/profile";

async function writeProfile(loc: ProfileLocation, data: object): Promise<void> {
  await fs.mkdir(loc.dir, { recursive: true });
  await fs.writeFile(loc.file, JSON.stringify(data));
}

const PROFILE: ResolvedProfile = {
  name: "dev",
  apiUrl: "http://localhost:3000",
  token: "cmc_abc1234",
};

// ---------------------------------------------------------------------------
// maskToken
// ---------------------------------------------------------------------------

describe("maskToken", () => {
  it("masks a cmc_ token showing prefix and last 4 chars", () => {
    expect(maskToken("cmc_abcdefgh1234")).toBe("cmc_****1234");
  });

  it("masks a non-cmc token showing only last 4 chars", () => {
    expect(maskToken("jwt.long.token.abcd")).toBe("****abcd");
  });

  it("masks a very short token completely", () => {
    expect(maskToken("ab")).toBe("****");
  });
});

// ---------------------------------------------------------------------------
// checkProfile
// ---------------------------------------------------------------------------

describe("checkProfile", () => {
  let loc: MonorepoProfileLocation;
  beforeEach(async () => {
    loc = await createTempProfileLocation("doctor-test-");
  });

  it("passes when profile file exists and has the active profile entry", async () => {
    await writeProfile(loc, {
      version: 1,
      current: "dev",
      profiles: { dev: { apiUrl: "http://localhost:3000" } },
    });
    const result = await checkProfile(PROFILE, loc);
    expect(result.status).toBe("pass");
    expect(result.detail).toBe("active profile: dev");
  });

  it("warns when profile file exists but lacks the named entry", async () => {
    await writeProfile(loc, {
      version: 1,
      current: "dev",
      profiles: {},
    });
    const result = await checkProfile(PROFILE, loc);
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("no entry for profile");
  });

  it("passes with empty profile file (ENOENT treated as empty)", async () => {
    // No file on disk — readProfileFile returns an empty structure.
    const result = await checkProfile(PROFILE, loc);
    // Empty profile = no entry for "dev" → warn
    expect(result.status).toBe("warn");
  });

  it("fails when profile file is corrupt JSON", async () => {
    await fs.mkdir(loc.dir, { recursive: true });
    await fs.writeFile(loc.file, "NOT JSON AT ALL");
    const result = await checkProfile(PROFILE, loc);
    expect(result.status).toBe("fail");
  });
});

// ---------------------------------------------------------------------------
// checkToken
// ---------------------------------------------------------------------------

describe("checkToken", () => {
  it("passes when token is present and masks it", () => {
    const result = checkToken({ ...PROFILE, token: "cmc_abcdef1234" });
    expect(result.status).toBe("pass");
    expect(result.detail).toBe("cmc_****1234");
    expect(result.detail).not.toContain("abcdef");
  });

  it("warns when no token (not a failure — post-install readiness gate)", () => {
    const result = checkToken({ name: "dev", apiUrl: "http://localhost:3000" });
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("no token configured");
  });
});

// ---------------------------------------------------------------------------
// checkGateway
// ---------------------------------------------------------------------------

describe("checkGateway", () => {
  it("passes when /health returns 200", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(200, { ok: true }));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkGateway(client, "http://localhost:3000");
    expect(result.status).toBe("pass");
    expect(result.detail).toMatch(/^http:\/\/localhost:3000 \(\d+ms\)$/);
  });

  it("fails when /health returns non-200", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(503, { error: "down" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkGateway(client, "http://localhost:3000");
    expect(result.status).toBe("fail");
    expect(result.detail).toContain("http://localhost:3000:");
  });

  it("fails with 'unreachable' on network error", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkGateway(client, "http://localhost:3000");
    expect(result.status).toBe("fail");
    expect(result.detail).toContain("unreachable");
  });
});

// ---------------------------------------------------------------------------
// checkAuth
// ---------------------------------------------------------------------------

describe("checkAuth", () => {
  it("passes when /users/@me succeeds", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, { data: { email: "test@local" } }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkAuth(client, true, true);
    expect(result.status).toBe("pass");
    expect(result.detail).toBe("user: test@local");
  });

  it("skips with 'skipped (no token)' when hasToken=false", async () => {
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkAuth(client, false, true);
    expect(result.status).toBe("skip");
    expect(result.detail).toBe("skipped (no token)");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips with 'skipped (gateway unreachable)' when gateway down", async () => {
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkAuth(client, true, false);
    expect(result.status).toBe("skip");
    expect(result.detail).toBe("skipped (gateway unreachable)");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails on 401 from /users/@me", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(401, { message: "expired" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await checkAuth(client, true, true);
    expect(result.status).toBe("fail");
    expect(result.detail).toBe("token rejected (401/403)");
  });
});

// ---------------------------------------------------------------------------
// checkDevToken
// ---------------------------------------------------------------------------

describe("checkDevToken", () => {
  it("passes when devBootstrapToken is present", () => {
    const result = checkDevToken("some-secret-value");
    expect(result.status).toBe("pass");
    expect(result.detail).toBe("resolved");
    // Must NOT leak the token value.
    expect(result.detail).not.toContain("some-secret");
  });

  it("warns when devBootstrapToken is undefined", () => {
    const result = checkDevToken(undefined);
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("not found");
  });
});

// ---------------------------------------------------------------------------
// checkGitignoreEntry
// ---------------------------------------------------------------------------

describe("checkGitignoreEntry", () => {
  let loc: MonorepoProfileLocation;
  beforeEach(async () => {
    loc = await createTempProfileLocation("doctor-test-");
  });

  it("passes when .gitignore contains .commune-cli/", async () => {
    await fs.writeFile(
      path.join(loc.repoRoot, ".gitignore"),
      "node_modules/\n.commune-cli/\n",
    );
    const result = await checkGitignoreEntry(loc);
    expect(result.status).toBe("pass");
    expect(result.detail).toBe(".commune-cli/ found in .gitignore");
  });

  it("warns when .gitignore missing the entry", async () => {
    await fs.writeFile(
      path.join(loc.repoRoot, ".gitignore"),
      "node_modules/\n",
    );
    const result = await checkGitignoreEntry(loc);
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("not in");
  });

  it("warns when .gitignore does not exist", async () => {
    const result = await checkGitignoreEntry(loc);
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("Could not read");
  });
});

// ---------------------------------------------------------------------------
// checkDefaults
// ---------------------------------------------------------------------------

describe("checkDefaults", () => {
  it("warns when no defaults are set", () => {
    const result = checkDefaults({});
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("no profile defaults set");
  });

  it("passes when serverId is set", () => {
    const result = checkDefaults({ serverId: "srv_abc" });
    expect(result.status).toBe("pass");
    expect(result.detail).toContain("srv_abc");
  });

  it("passes when channelId is set", () => {
    const result = checkDefaults({ channelId: "ch_abc" });
    expect(result.status).toBe("pass");
    expect(result.detail).toContain("ch_abc");
  });

  it("passes and reports both when both are set", () => {
    const result = checkDefaults({ serverId: "srv_1", channelId: "ch_1" });
    expect(result.status).toBe("pass");
    expect(result.detail).toContain("srv_1");
    expect(result.detail).toContain("ch_1");
  });
});

// ---------------------------------------------------------------------------
// runDoctor (orchestrator)
// ---------------------------------------------------------------------------

describe("runDoctor", () => {
  it("returns all-pass when everything is healthy", async () => {
    const loc = await createTempProfileLocation("doctor-test-");
    await writeProfile(loc, {
      version: 1,
      current: "dev",
      profiles: { dev: { apiUrl: "http://localhost:3000" } },
    });
    await fs.writeFile(
      path.join(loc.repoRoot, ".gitignore"),
      ".commune-cli/\n",
    );

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return makeJsonResponse(200, { ok: true });
      }
      if (url.endsWith("/api/v1/users/@me")) {
        return makeJsonResponse(200, {
          data: { id: "u1", email: "test@local" },
        });
      }
      throw new Error(`unexpected: ${url}`);
    });

    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_test1234",
    });
    const result = await runDoctor({
      client,
      profile: { ...PROFILE, token: "cmc_test1234" },
      profileLocation: loc,
      devBootstrapToken: "dev-secret-val",
      defaults: { serverId: "srv_1", channelId: "ch_1" },
    });

    expect(result.checks).toHaveLength(8);
    expect(result.summary).toEqual({ pass: 8, warn: 0, skip: 0, fail: 0 });
    for (const c of result.checks) {
      expect(c.status).toBe("pass");
    }
    // Profile-dir check now leads the output, reporting the resolution tier.
    expect(result.checks[0]?.name).toBe("profile-dir");
    expect(result.checks[0]?.detail).toContain("monorepo walk");
  });

  it("reports independent failures without short-circuiting", async () => {
    const loc = await createTempProfileLocation("doctor-test-");
    // No profile file, no gitignore, no dev token

    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });

    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: undefined,
    });
    const result = await runDoctor({
      client,
      profile: { name: "dev", apiUrl: "http://localhost:3000" },
      profileLocation: loc,
      devBootstrapToken: undefined,
      defaults: {},
    });

    expect(result.checks).toHaveLength(8);
    // All 8 checks should have run — none short-circuited
    const names = result.checks.map((c) => c.name);
    expect(names).toEqual([
      "profile-dir",
      "profile",
      "token",
      "gateway",
      "auth",
      "dev-token",
      "gitignore",
      "defaults",
    ]);

    // profile-dir: pass, profile: warn, token: warn, gateway: fail,
    // auth: skip (no token), dev-token: warn, gitignore: warn, defaults: warn
    expect(result.summary.pass).toBe(1);
    expect(result.summary.warn).toBe(5);
    expect(result.summary.skip).toBe(1);
    expect(result.summary.fail).toBe(1);
  });

  it("fresh-clone readiness: exit 0 when gateway is reachable but no token", async () => {
    // The motivating scenario for the "skip" status: a user who just
    // installed the CLI and pointed it at a running gateway should be able
    // to use `doctor` as a post-install smoke test without it falsely
    // claiming failure.
    const loc = await createTempProfileLocation("doctor-test-");
    const fetchMock = vi.fn(async () => makeJsonResponse(200, { ok: true }));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runDoctor({
      client,
      profile: { name: "dev", apiUrl: "http://localhost:3000" },
      profileLocation: loc,
      defaults: {},
    });
    // No token → token warns, auth skips (precondition missing).
    expect(result.summary.fail).toBe(0);
    expect(result.summary.skip).toBeGreaterThan(0);
  });

  it("exit code 1 scenario: gateway unreachable produces a fail", async () => {
    const loc = await createTempProfileLocation("doctor-test-");
    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_test1234",
    });
    const result = await runDoctor({
      client,
      profile: {
        name: "dev",
        apiUrl: "http://localhost:3000",
        token: "cmc_test1234",
      },
      profileLocation: loc,
      defaults: {},
    });
    expect(result.summary.fail).toBeGreaterThan(0);
  });
});
