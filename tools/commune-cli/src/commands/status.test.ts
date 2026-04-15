import { describe, it, expect, vi } from "vitest";

import { CliClient } from "../lib/client";
import { getStatus } from "./status";

function makeJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function makeClient(
  fetchMock: typeof fetch,
  opts: { token?: string } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3000",
    fetch: fetchMock,
    ...(opts.token ? { token: opts.token } : {}),
  });
}

const PROFILE = { apiUrl: "http://localhost:3000", name: "dev" };

describe("getStatus", () => {
  it("reports both reachable and authenticated on the happy path", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return makeJsonResponse(200, { ok: true });
      }
      if (url.endsWith("/api/v1/users/@me")) {
        return makeJsonResponse(200, {
          data: { id: "u_1", email: "me@test.local" },
        });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_test",
    });
    const result = await getStatus(client, { ...PROFILE, token: "cmc_test" });
    expect(result.gateway.reachable).toBe(true);
    expect(result.gateway.body).toEqual({ ok: true });
    expect(result.auth.authenticated).toBe(true);
    expect(result.auth.user).toEqual({ id: "u_1", email: "me@test.local" });
    expect(result.apiUrl).toBe("http://localhost:3000");
    expect(result.profile).toBe("dev");
  });

  it("marks gateway unreachable when /health network-fails, without throwing", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed"); // undici-style network error
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await getStatus(client, PROFILE);
    expect(result.gateway.reachable).toBe(false);
    expect(result.auth.authenticated).toBe(false);
  });

  it("skips /users/@me entirely when no token is in the profile", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, { ok: true }, {}),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await getStatus(client, PROFILE);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(result.auth.authenticated).toBe(false);
    expect(result.auth.user).toBeUndefined();
  });

  it("folds a 401 from /users/@me into auth.authenticated=false", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/health")) {
        return makeJsonResponse(200, { ok: true });
      }
      return makeJsonResponse(401, { message: "token expired" });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_expired",
    });
    const result = await getStatus(client, {
      ...PROFILE,
      token: "cmc_expired",
    });
    expect(result.gateway.reachable).toBe(true);
    expect(result.auth.authenticated).toBe(false);
  });
});
