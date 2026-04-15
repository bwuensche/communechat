import { describe, it, expect, vi } from "vitest";
import { CliClient } from "./client";
import { CliError } from "./errors";

function makeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("CliClient", () => {
  it("injects Authorization: Bearer on raw requests", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe("Bearer cmc_test");
        expect(String(input)).toBe("http://localhost:3000/api/v1/users/@me");
        return makeResponse(200, { user: { id: "usr_1" } });
      },
    );
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_test",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const res = await client.raw<{ user: { id: string } }>("/api/v1/users/@me");
    expect(res.ok).toBe(true);
    expect(res.data.user.id).toBe("usr_1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses devBootstrapToken when useDevBootstrapToken=true", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe("Bearer DEV_TOKEN");
        return makeResponse(201, { user: { id: "usr_dev" } });
      },
    );
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      token: "cmc_user",
      devBootstrapToken: "DEV_TOKEN",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await client.raw("/api/v1/dev/users", {
      method: "POST",
      body: "{}",
      useDevBootstrapToken: true,
    });
  });

  it("throws CliError with mapped code for 401", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(401, { code: "TOKEN_INVALID", message: "bad token" }),
    );
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await expect(client.raw("/api/v1/users/@me")).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
  });

  it("maps 429 → E_RATE_LIMITED", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(429, { code: "RATE_LIMITED", message: "slow down" }),
    );
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await expect(client.raw("/api/v1/tokens")).rejects.toMatchObject({
      code: "E_RATE_LIMITED",
      exitCode: 7,
    });
  });

  it("wraps network failures in E_NETWORK", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await expect(client.raw("/anything")).rejects.toBeInstanceOf(CliError);
    try {
      await client.raw("/anything");
    } catch (err) {
      expect((err as CliError).code).toBe("E_NETWORK");
      expect((err as CliError).exitCode).toBe(8);
    }
  });

  it("extracts request id from x-request-id header", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { hi: true }, { "x-request-id": "req_abc" }),
    );
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const res = await client.raw("/foo");
    expect(res.requestId).toBe("req_abc");
  });

  it("generates a request id when the gateway does not echo one", async () => {
    const fetchMock = vi.fn(async () => makeResponse(200, { hi: true }));
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const res = await client.raw("/foo");
    expect(res.requestId).toMatch(/^req_/);
  });
});
