// Unit tests for CSRF double-submit header injection in CliClient.
//
// The gateway's CSRF middleware requires Cookie + X-CSRF-Token headers
// to match on POST/PUT/PATCH/DELETE. The CLI injects these when using
// JWT auth (not cmc_* tokens or devBootstrapToken, which are exempt).

import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "../commands/_test-helpers";

const CSRF_TOKEN = "a".repeat(64);

function assertCsrfHeaders(init: RequestInit | undefined) {
  const headers = new Headers(init?.headers);
  expect(headers.get("x-csrf-token")).toBe(CSRF_TOKEN);
  expect(headers.get("cookie")).toBe(`csrf_token=${CSRF_TOKEN}`);
}

function assertNoCsrfHeaders(init: RequestInit | undefined) {
  const headers = new Headers(init?.headers);
  expect(headers.get("x-csrf-token")).toBeNull();
  expect(headers.get("cookie")).toBeNull();
}

describe("CSRF header injection", () => {
  it("injects X-CSRF-Token and Cookie on POST with JWT + csrfToken", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assertCsrfHeaders(init);
        return makeJsonResponse(200, { ok: true });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "eyJhbGciOiJIUzI1NiJ9.jwt-token",
      csrfToken: CSRF_TOKEN,
    });
    await client.raw("/api/v1/tokens", {
      method: "POST",
      body: JSON.stringify({ name: "t" }),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["PUT", "PATCH", "DELETE"] as const)(
    "injects CSRF headers on %s",
    async (method) => {
      const fetchMock = vi.fn(
        async (_input: RequestInfo | URL, init?: RequestInit) => {
          assertCsrfHeaders(init);
          return makeJsonResponse(200, { ok: true });
        },
      );
      const client = makeClient(fetchMock as unknown as typeof fetch, {
        token: "jwt_xxx",
        csrfToken: CSRF_TOKEN,
      });
      await client.raw("/api/v1/resource", {
        method,
        body: method === "DELETE" ? undefined : "{}",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("does NOT inject CSRF headers on GET", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assertNoCsrfHeaders(init);
        return makeJsonResponse(200, { user: { id: "u1" } });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "jwt_xxx",
      csrfToken: CSRF_TOKEN,
    });
    await client.raw("/api/v1/users/@me");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT inject CSRF headers when token starts with cmc_", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assertNoCsrfHeaders(init);
        return makeJsonResponse(200, { ok: true });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_apitoken123",
      csrfToken: CSRF_TOKEN,
    });
    await client.raw("/api/v1/tokens", { method: "POST", body: "{}" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT inject CSRF headers when no csrfToken is set", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assertNoCsrfHeaders(init);
        return makeJsonResponse(200, { ok: true });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "jwt_xxx",
    });
    await client.raw("/api/v1/tokens", { method: "POST", body: "{}" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does NOT inject CSRF headers when useDevBootstrapToken is set", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assertNoCsrfHeaders(init);
        return makeJsonResponse(201, { user: { id: "u1" } });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "jwt_xxx",
      csrfToken: CSRF_TOKEN,
      devBootstrapToken: "dev-secret-123",
    });
    await client.raw("/api/v1/dev/users", {
      method: "POST",
      body: "{}",
      useDevBootstrapToken: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("appends csrf_token to existing Cookie header", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("cookie")).toBe(
          `session=abc123; csrf_token=${CSRF_TOKEN}`,
        );
        expect(headers.get("x-csrf-token")).toBe(CSRF_TOKEN);
        return makeJsonResponse(200, { ok: true });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "jwt_xxx",
      csrfToken: CSRF_TOKEN,
    });
    await client.raw("/api/v1/something", {
      method: "POST",
      headers: { cookie: "session=abc123" },
      body: "{}",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
