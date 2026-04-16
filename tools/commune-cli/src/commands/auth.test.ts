// Unit tests for auth command helpers and CSRF token handling.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";

import { extractSetCookies, extractCookie } from "./auth";
import {
  createTempProfileLocation,
  saveProfile,
  readProfileFile,
  type ProfileLocation,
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
  let loc: ProfileLocation;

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
