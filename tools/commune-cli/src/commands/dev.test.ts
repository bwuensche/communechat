import { describe, it, expect, vi } from "vitest";
import { makeJsonResponse, makeClient } from "./_test-helpers";
import { runResetState } from "./dev";
import * as profile from "../lib/profile";

// Mock profile module — we control what loadProfile returns and verify
// clearProfile is called, without touching the real filesystem.
vi.mock("../lib/profile", async () => {
  const actual = await vi.importActual("../lib/profile");
  return {
    ...actual,
    loadProfile: vi.fn(),
    clearProfile: vi.fn(),
  };
});

// ===========================================================================
// runResetState — exit codes: [0, 1, 4, 8, 9] (declared)
//
// In practice runResetState always returns exit 0 because it swallows all
// HTTP/network errors. The 1/4/8/9 codes are declared on the `dev reset`
// commander entry because the runHandler wrapper can still throw if the
// context resolution fails (e.g. profile file corrupt → 1, missing auth
// in future → 4). The tests below verify the resilience.
// ===========================================================================

describe("runResetState", () => {
  it("returns a clean summary when profile has no bootstrapServerId or token (exit 0)", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue(null);
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    const fetchMock = vi.fn();
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "dev");

    expect(result.profile).toBe("dev");
    expect(result.cleared).toBe(true);
    expect(result.deletedServer).toBeNull();
    expect(result.revokedTokens).toEqual([]);
    // fetch should never be called when there is nothing to tear down
    expect(fetchMock).not.toHaveBeenCalled();
    expect(profile.clearProfile).toHaveBeenCalledWith("dev", undefined);
  });

  it("deletes server and revokes bootstrap tokens when profile has full state (exit 0)", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue({
      name: "dev",
      entry: {
        apiUrl: "http://localhost:3000",
        token: "cmc_test_token",
        bootstrapServerId: "srv_abc",
      },
    });
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      // DELETE /api/v1/servers/:id
      if (url.includes("/servers/srv_abc")) {
        return makeJsonResponse(
          200,
          { deleted: true },
          { "x-request-id": "req_del_srv" },
        );
      }
      // GET /api/v1/tokens (list)
      if (url.includes("/tokens") && !url.includes("/tokens/")) {
        return makeJsonResponse(
          200,
          {
            value: [
              { id: "tok_1", name: "commune-cli-bootstrap" },
              { id: "tok_2", name: "other-token" },
            ],
          },
          { "x-request-id": "req_list_tok" },
        );
      }
      // DELETE /api/v1/tokens/:id (revoke)
      if (url.includes("/tokens/tok_1")) {
        return makeJsonResponse(
          200,
          { revoked: true },
          { "x-request-id": "req_rev_tok" },
        );
      }
      throw new Error(`unexpected url: ${url}`);
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "dev");

    expect(result.deletedServer).toBe("srv_abc");
    expect(result.revokedTokens).toEqual(["tok_1"]);
    // "other-token" should NOT be revoked (name filter)
    expect(result.revokedTokens).not.toContain("tok_2");
    expect(result.cleared).toBe(true);
    expect(profile.clearProfile).toHaveBeenCalledWith("dev", undefined);
  });

  it("swallows server deletion failure — still returns exit 0", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue({
      name: "dev",
      entry: {
        apiUrl: "http://localhost:3000",
        bootstrapServerId: "srv_gone",
      },
    });
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "dev");

    expect(result.deletedServer).toBeNull();
    expect(result.revokedTokens).toEqual([]);
    expect(result.cleared).toBe(true);
  });

  it("swallows 404 from server deletion (already deleted)", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue({
      name: "dev",
      entry: {
        apiUrl: "http://localhost:3000",
        bootstrapServerId: "srv_already_gone",
      },
    });
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    // client.raw() throws CliError on non-2xx, which is caught by the
    // try/catch in runResetState
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(404, { message: "not found" }),
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "dev");

    expect(result.deletedServer).toBeNull();
    expect(result.cleared).toBe(true);
  });

  it("swallows token list failure when stored token is already revoked", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue({
      name: "dev",
      entry: {
        apiUrl: "http://localhost:3000",
        token: "cmc_stale",
      },
    });
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "dev");

    expect(result.revokedTokens).toEqual([]);
    expect(result.cleared).toBe(true);
  });

  it("swallows individual token revocation failures", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue({
      name: "dev",
      entry: {
        apiUrl: "http://localhost:3000",
        token: "cmc_valid",
      },
    });
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/tokens") && !url.includes("/tokens/")) {
        return makeJsonResponse(
          200,
          { value: [{ id: "tok_stale", name: "commune-cli-bootstrap" }] },
          { "x-request-id": "req_list" },
        );
      }
      // DELETE of the specific token fails (e.g. 500)
      if (url.includes("/tokens/tok_stale")) {
        return makeJsonResponse(500, { message: "db error" });
      }
      throw new Error(`unexpected url: ${url}`);
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "dev");

    // Token revocation failed — should NOT appear in revokedTokens
    expect(result.revokedTokens).toEqual([]);
    expect(result.cleared).toBe(true);
  });

  it("handles profile with both bootstrapServerId and token, server ok but tokens fail", async () => {
    vi.mocked(profile.loadProfile).mockResolvedValue({
      name: "staging",
      entry: {
        apiUrl: "http://localhost:3000",
        token: "cmc_staging",
        bootstrapServerId: "srv_staging",
      },
    });
    vi.mocked(profile.clearProfile).mockResolvedValue(undefined);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/servers/srv_staging")) {
        return makeJsonResponse(
          200,
          { deleted: true },
          { "x-request-id": "req_1" },
        );
      }
      // Token list returns 401 (token already revoked)
      if (url.includes("/tokens")) {
        return makeJsonResponse(401, { message: "unauthorized" });
      }
      throw new Error(`unexpected url: ${url}`);
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await runResetState(client, "staging");

    expect(result.profile).toBe("staging");
    expect(result.deletedServer).toBe("srv_staging");
    expect(result.revokedTokens).toEqual([]);
    expect(result.cleared).toBe(true);
    expect(profile.clearProfile).toHaveBeenCalledWith("staging", undefined);
  });
});
