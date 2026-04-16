// Unit tests for the route-hash handshake (Phase 4.1).
//
// The check is gated on `isStandaloneBuild()` — only compiled binaries
// (where bun --define injects BUILD_ROUTE_HASH) run the handshake. In dev
// the define defaults to "dev", so these tests stub the boundary via a
// spy on version.ts.

import { describe, it, expect, vi, afterEach } from "vitest";
import { CliClient } from "./client";
import { CliError } from "./errors";
import * as versionModule from "./version";

function mockFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Response,
): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(input, init),
  ) as unknown as typeof fetch;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("CliClient route-hash handshake", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    CliClient.__resetDriftBypassWarnedForTests();
  });

  it("skips the handshake entirely in dev (isStandaloneBuild === false)", async () => {
    // Default version.ts has BUILD_ROUTE_HASH_VALUE === "dev" in tsx,
    // which means isStandaloneBuild() returns false. We verify no
    // /meta/version call is made.
    const calls: string[] = [];
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: mockFetch((input) => {
        calls.push(String(input));
        return jsonResponse(200, { data: { ok: true } });
      }),
    });
    await client.raw("/api/v1/users/@me");
    expect(calls).toEqual(["http://localhost:3000/api/v1/users/@me"]);
  });

  it("passes when the gateway hash matches the embedded hash", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue(
      "abc1234567890def",
    );

    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: mockFetch((input) => {
        const url = String(input);
        if (url.endsWith("/api/v1/meta/version")) {
          return jsonResponse(200, {
            commune: "0.1.0",
            routeHash: "abc1234567890def",
          });
        }
        return jsonResponse(200, { data: { ok: true } });
      }),
    });

    const res = await client.raw<{ data: { ok: boolean } }>(
      "/api/v1/users/@me",
    );
    expect(res.data.data.ok).toBe(true);
  });

  it("refuses with E_GATEWAY_VERSION_MISMATCH on hash mismatch (strict default)", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue(
      "embedded-hash",
    );

    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: mockFetch((input) => {
        if (String(input).endsWith("/api/v1/meta/version")) {
          return jsonResponse(200, {
            commune: "0.2.0",
            routeHash: "gateway-hash",
          });
        }
        return jsonResponse(200, {});
      }),
    });

    try {
      await client.raw("/api/v1/users/@me");
      expect.fail("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("E_GATEWAY_VERSION_MISMATCH");
      expect((err as CliError).exitCode).toBe(10);
      expect((err as CliError).hint).toContain("--allow-version-drift");
    }
  });

  it("skips the handshake entirely when allowVersionDrift is true", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue(
      "embedded-hash",
    );

    const metaCalls: string[] = [];
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      allowVersionDrift: true,
      fetch: mockFetch((input) => {
        const url = String(input);
        if (url.endsWith("/api/v1/meta/version")) {
          metaCalls.push(url);
          return jsonResponse(200, { commune: "x", routeHash: "gateway" });
        }
        return jsonResponse(200, { data: { ok: true } });
      }),
    });

    await client.raw("/api/v1/users/@me");
    expect(metaCalls).toEqual([]);
  });

  it("emits a stderr bypass advisory exactly once across multiple calls and clients", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue("embedded");

    const stderrWrite = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    const makeClient = () =>
      new CliClient({
        apiUrl: "http://localhost:3000",
        token: "cmc_test",
        allowVersionDrift: true,
        fetch: mockFetch(() => jsonResponse(200, { data: { ok: true } })),
      });

    const a = makeClient();
    await a.raw("/api/v1/users/@me");
    await a.raw("/api/v1/users/@me");
    const b = makeClient();
    await b.raw("/api/v1/users/@me");

    const driftLines = stderrWrite.mock.calls
      .map((c) => String(c[0]))
      .filter((line) => line.includes("--allow-version-drift"));
    expect(driftLines.length).toBe(1);
    expect(driftLines[0]).toMatch(/^warning:/);
  });

  it("skips the handshake when skipVersionCheck is true (admin client)", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue("hash");

    const metaCalls: string[] = [];
    const client = new CliClient({
      apiUrl: "http://localhost:3005",
      token: "adminkey_x",
      skipVersionCheck: true,
      fetch: mockFetch((input) => {
        const url = String(input);
        if (url.endsWith("/api/v1/meta/version")) {
          metaCalls.push(url);
        }
        return jsonResponse(200, { data: { ok: true } });
      }),
    });

    await client.raw("/api/v1/admin/users");
    expect(metaCalls).toEqual([]);
  });

  it("runs the handshake at most once per process (cached)", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue("hash-x");

    const versionCalls: string[] = [];
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: mockFetch((input) => {
        const url = String(input);
        if (url.endsWith("/api/v1/meta/version")) {
          versionCalls.push(url);
          return jsonResponse(200, { commune: "0.1.0", routeHash: "hash-x" });
        }
        return jsonResponse(200, { data: { ok: true } });
      }),
    });

    await client.raw("/api/v1/users/@me");
    await client.raw("/api/v1/channels/ch_1/messages");
    await client.raw("/api/v1/servers/srv_1");

    expect(versionCalls.length).toBe(1);
  });

  it("treats a 404 from /meta/version as 'gateway predates handshake' and reuses drift path", async () => {
    // An older gateway without the /meta/version endpoint should still fail
    // closed by default — we can't verify compatibility, so we refuse.
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue("some-hash");

    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: mockFetch((input) => {
        if (String(input).endsWith("/api/v1/meta/version")) {
          return new Response("Not found", { status: 404 });
        }
        return jsonResponse(200, {});
      }),
    });

    try {
      await client.raw("/api/v1/users/@me");
      expect.fail("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("E_GATEWAY_VERSION_MISMATCH");
    }
  });

  it("surfaces a network failure during the handshake as E_NETWORK", async () => {
    vi.spyOn(versionModule, "isStandaloneBuild").mockReturnValue(true);
    vi.spyOn(versionModule, "getBuildRouteHash").mockReturnValue("hash");

    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: mockFetch(() => {
        throw new Error("ECONNREFUSED");
      }),
    });

    try {
      await client.raw("/api/v1/users/@me");
      expect.fail("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).code).toBe("E_NETWORK");
    }
  });
});
