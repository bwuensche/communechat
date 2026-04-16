import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createToken, listTokens, revokeToken } from "./token";

// ===========================================================================
// createToken
// ===========================================================================

describe("createToken", () => {
  it("POSTs name + scopes to /api/v1/tokens and returns the token data", async () => {
    const captured: { url?: string; method?: string; body?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body as string;
        return makeJsonResponse(
          201,
          { id: "tok_1", name: "ci-bot", token: "cmc_secret" },
          { "x-request-id": "req_create_tok" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createToken(client, {
      name: "ci-bot",
      scopes: "messages:send, messages:read",
    });

    expect(captured.url).toBe("http://localhost:3000/api/v1/tokens");
    expect(captured.method).toBe("POST");
    expect(JSON.parse(captured.body ?? "")).toEqual({
      name: "ci-bot",
      scopes: ["messages:send", "messages:read"],
    });
    expect(result.requestId).toBe("req_create_tok");
    expect(result.data).toMatchObject({ id: "tok_1", token: "cmc_secret" });
  });

  it("includes expiresInDays when expiresDays is provided", async () => {
    let capturedBody: string | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as string;
        return makeJsonResponse(201, { id: "tok_2" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createToken(client, {
      name: "short-lived",
      scopes: "ws:connect",
      expiresDays: "7",
    });
    expect(JSON.parse(capturedBody ?? "")).toEqual({
      name: "short-lived",
      scopes: ["ws:connect"],
      expiresInDays: 7,
    });
  });

  it("throws E_USAGE (exit 2) when scopes is empty", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(201, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createToken(client, { name: "bad", scopes: "" }),
    ).rejects.toMatchObject({
      code: "E_USAGE",
      exitCode: 2,
      message: expect.stringContaining("must contain at least one scope"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws E_USAGE (exit 2) when expiresDays is not a positive integer", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse(201, {}));
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createToken(client, {
        name: "bad",
        scopes: "messages:send",
        expiresDays: "abc",
      }),
    ).rejects.toMatchObject({
      code: "E_USAGE",
      exitCode: 2,
      message: expect.stringContaining("must be a positive integer"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        createToken(client, { name: "test", scopes: "messages:send" }),
      ).rejects.toMatchObject({ code: expectedCode, exitCode: expectedExit });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createToken(client, { name: "test", scopes: "messages:send" }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});

// ===========================================================================
// listTokens
// ===========================================================================

describe("listTokens", () => {
  it("GETs /api/v1/tokens and returns items from { value: [...] } shape", async () => {
    let capturedUrl: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return makeJsonResponse(
        200,
        {
          value: [
            { id: "tok_1", name: "ci-bot" },
            { id: "tok_2", name: "deploy" },
          ],
        },
        { "x-request-id": "req_list_tok" },
      );
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listTokens(client);

    expect(capturedUrl).toBe("http://localhost:3000/api/v1/tokens");
    expect(result.data.items).toHaveLength(2);
    expect(result.requestId).toBe("req_list_tok");
  });

  it("falls back to bare-array response shape", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, [{ id: "tok_1" }, { id: "tok_2" }]),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listTokens(client);
    expect(result.data.items).toHaveLength(2);
  });

  it.each([
    [401, "E_AUTH", 4],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(listTokens(client)).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(listTokens(client)).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// revokeToken
// ===========================================================================

describe("revokeToken", () => {
  it("DELETEs /api/v1/tokens/:id and returns success", async () => {
    let capturedUrl: string | undefined;
    let capturedMethod: string | undefined;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedMethod = init?.method;
        return makeJsonResponse(
          200,
          { ok: true },
          { "x-request-id": "req_revoke" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await revokeToken(client, "tok_abc123");

    expect(capturedUrl).toBe("http://localhost:3000/api/v1/tokens/tok_abc123");
    expect(capturedMethod).toBe("DELETE");
    expect(result.requestId).toBe("req_revoke");
    expect(result.data).toMatchObject({ ok: true });
  });

  it.each([
    [401, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(revokeToken(client, "tok_xyz")).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExit,
      });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(revokeToken(client, "tok_xyz")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});
