// Unit tests for auth command helpers, CSRF token handling, and handler
// functions (login, whoami).
//
// Declared exit codes per subcommand:
//   auth login  [0, 2, 3, 4, 7, 8, 9]
//   auth logout [0, 1]
//   auth whoami [0, 4, 8]
//
// E_USAGE (2) for login is enforced by the commander --requiredOption guard
// and the inline check in register(); it is not reachable from the exported
// login() function. auth logout is trivial (profile write only) and tested
// via the profile persistence section below.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "fs";

import { extractSetCookies, extractCookie, login, whoami } from "./auth";
import { makeJsonResponse, makeClient } from "./_test-helpers";
import {
  createTempProfileLocation,
  saveProfile,
  readProfileFile,
  type MonorepoProfileLocation,
} from "../lib/profile";

// ---------------------------------------------------------------------------
// extractSetCookies
// ---------------------------------------------------------------------------

describe("extractSetCookies", () => {
  it("returns array from getSetCookie() when available", () => {
    const headers = new Headers();
    // Simulate node's fetch/undici which has getSetCookie()
    const response = new Response("", { headers });
    const result = extractSetCookies(response);
    // Response without Set-Cookie returns empty array
    expect(result).toEqual([]);
  });

  it("falls back to get('set-cookie') when getSetCookie is unavailable", () => {
    const headers = new Headers();
    headers.set("set-cookie", "access_token=jwt123; Path=/; HttpOnly");
    const response = new Response("", { headers });
    // Remove getSetCookie to test fallback path

    delete (response.headers as any).getSetCookie;
    const result = extractSetCookies(response);
    expect(result).toEqual(["access_token=jwt123; Path=/; HttpOnly"]);
  });
});

// ---------------------------------------------------------------------------
// extractCookie
// ---------------------------------------------------------------------------

describe("extractCookie", () => {
  it("extracts access_token from Set-Cookie headers", () => {
    const cookies = [
      "access_token=eyJhbGciOiJIUzI1NiJ9.payload; Path=/; HttpOnly; SameSite=Lax",
      "refresh_token=ref_abc; Path=/api/v1/auth; HttpOnly",
      "csrf_token=abcdef1234567890; Path=/; SameSite=Lax",
    ];
    expect(extractCookie(cookies, "access_token")).toBe(
      "eyJhbGciOiJIUzI1NiJ9.payload",
    );
  });

  it("extracts csrf_token from Set-Cookie headers", () => {
    const cookies = [
      "access_token=jwt123; Path=/; HttpOnly",
      "csrf_token=a1b2c3d4e5f6; Path=/; SameSite=Lax",
    ];
    expect(extractCookie(cookies, "csrf_token")).toBe("a1b2c3d4e5f6");
  });

  it("returns undefined when the cookie is not present", () => {
    const cookies = ["access_token=jwt123; Path=/; HttpOnly"];
    expect(extractCookie(cookies, "csrf_token")).toBeUndefined();
  });

  it("returns undefined for empty Set-Cookie array", () => {
    expect(extractCookie([], "csrf_token")).toBeUndefined();
  });

  it("handles cookie values containing = signs", () => {
    const cookies = ["access_token=eyJ0eXA=.pay=load; Path=/"];
    expect(extractCookie(cookies, "access_token")).toBe("eyJ0eXA=.pay=load");
  });

  it("decodes URL-encoded cookie values", () => {
    const cookies = ["csrf_token=hello%20world; Path=/"];
    expect(extractCookie(cookies, "csrf_token")).toBe("hello world");
  });

  it("returns raw value when decodeURIComponent fails", () => {
    const cookies = ["csrf_token=%E0%A4%A; Path=/"];
    expect(extractCookie(cookies, "csrf_token")).toBe("%E0%A4%A");
  });
});

// ---------------------------------------------------------------------------
// Profile csrfToken persistence
// ---------------------------------------------------------------------------

describe("profile csrfToken", () => {
  let loc: MonorepoProfileLocation;

  beforeEach(async () => {
    loc = await createTempProfileLocation();
  });

  afterEach(async () => {
    await fs.rm(loc.repoRoot, { recursive: true, force: true });
  });

  it("saves and reads csrfToken in profile", async () => {
    const csrfToken = "a".repeat(64);
    await saveProfile("dev", { token: "jwt_xxx", csrfToken }, loc);
    const file = await readProfileFile(loc);
    expect(file.profiles.dev?.csrfToken).toBe(csrfToken);
  });

  it("clears csrfToken when set to undefined", async () => {
    const csrfToken = "b".repeat(64);
    await saveProfile("dev", { token: "jwt_xxx", csrfToken }, loc);
    await saveProfile("dev", { token: undefined, csrfToken: undefined }, loc);
    const file = await readProfileFile(loc);
    expect(file.profiles.dev?.csrfToken).toBeUndefined();
  });

  it("existing profiles without csrfToken still parse (backward compat)", async () => {
    await saveProfile("dev", { token: "cmc_old" }, loc);
    const file = await readProfileFile(loc);
    expect(file.profiles.dev?.csrfToken).toBeUndefined();
    expect(file.profiles.dev?.token).toBe("cmc_old");
  });
});

/** Patch getSetCookie on a Response to simulate node/undici Set-Cookie support. */
function withSetCookies(response: Response, cookies: string[]): Response {
  (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie = () => cookies;
  return response;
}

describe("login", () => {
  it("extracts access_token and csrf_token from Set-Cookie on success (exit 0)", async () => {
    const fetchMock = vi.fn(async () =>
      withSetCookies(
        makeJsonResponse(
          200,
          { user: { id: "u_1", email: "test@test.com" } },
          { "x-request-id": "req_login" },
        ),
        [
          "access_token=jwt_test_token; Path=/; HttpOnly",
          "csrf_token=a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2; Path=/; SameSite=Lax",
        ],
      ),
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await login(client, {
      email: "test@test.com",
      password: "testpassword123",
    });

    expect(result.accessToken).toBe("jwt_test_token");
    expect(result.csrfToken).toBe(
      "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
    );
    expect(result.user).toEqual({ id: "u_1", email: "test@test.com" });
    expect(result.requestId).toBe("req_login");
  });

  it("throws E_GENERIC (exit 1) when 200 but no access_token cookie", async () => {
    const fetchMock = vi.fn(async () =>
      withSetCookies(
        makeJsonResponse(
          200,
          { user: { id: "u_1" } },
          { "x-request-id": "req_no_cookie" },
        ),
        ["csrf_token=abcdef; Path=/"],
      ),
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      login(client, { email: "test@test.com", password: "pass" }),
    ).rejects.toMatchObject({
      code: "E_GENERIC",
      exitCode: 1,
    });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [429, "E_RATE_LIMITED", 7],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %d to %s (exit %d)",
    async (status, expectedCode, expectedExitCode) => {
      const fetchMock = vi.fn(async () =>
        withSetCookies(
          makeJsonResponse(
            status,
            { message: `error ${status}` },
            { "x-request-id": `req_${status}` },
          ),
          [],
        ),
      );

      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        login(client, { email: "test@test.com", password: "pass" }),
      ).rejects.toMatchObject({
        code: expectedCode,
        exitCode: expectedExitCode,
      });
    },
  );

  it("throws E_NETWORK (exit 8) when fetch throws", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      login(client, { email: "test@test.com", password: "pass" }),
    ).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

describe("whoami", () => {
  it("returns user data on success (exit 0)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(
        200,
        { data: { id: "u_1", email: "me@test.local", username: "me" } },
        { "x-request-id": "req_whoami" },
      ),
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await whoami(client, "cmc_valid_token");

    expect(result.data).toEqual({
      id: "u_1",
      email: "me@test.local",
      username: "me",
    });
    expect(result.requestId).toBe("req_whoami");
  });

  it("unwraps nested { data: ... } response shape", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(
        200,
        { data: { id: "u_2", email: "nested@test.local" } },
        { "x-request-id": "req_nested" },
      ),
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await whoami(client, "cmc_tok");
    expect(result.data).toEqual({ id: "u_2", email: "nested@test.local" });
  });

  it("throws E_AUTH (exit 4) when token is undefined", async () => {
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock as unknown as typeof fetch);

    await expect(whoami(client, undefined)).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
    // fetch should never be called — we bail early
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws E_NETWORK (exit 8) when fetch throws", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(whoami(client, "cmc_valid")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });

  it("maps HTTP 401 to E_AUTH (exit 4)", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(
        401,
        { message: "token expired" },
        { "x-request-id": "req_expired" },
      ),
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(whoami(client, "cmc_expired")).rejects.toMatchObject({
      code: "E_AUTH",
      exitCode: 4,
    });
  });
});
