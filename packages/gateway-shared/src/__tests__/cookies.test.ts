/**
 * Cookie parsing + serialization tests
 *
 * Covers review CQ-010 — previously cookies.ts had no unit tests even though
 * it owns the security-critical cookie lifecycle (__Host-/__Secure- prefixes,
 * HttpOnly, SameSite=Strict, path scoping). These tests pin the parsing and
 * serialization behavior so regressions surface immediately.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Context } from "hono";

// We import the module lazily per-test so we can flip NODE_ENV and observe
// the production-vs-dev cookie-name prefix selection.
type CookiesModule = typeof import("../cookies");

function createMockContext(
  headers: Record<string, string | undefined> = {},
): Context {
  const responseHeaders: Array<[string, string]> = [];
  return {
    req: {
      header: (name?: string) => {
        if (!name) return undefined;
        const lower = name.toLowerCase();
        return Object.entries(headers).find(
          ([k]) => k.toLowerCase() === lower,
        )?.[1];
      },
    },
    header: (name: string, value: string) => {
      responseHeaders.push([name, value]);
    },
    // Expose the captured headers so tests can inspect what was set.
    __getResponseHeaders: () => responseHeaders,
  } as unknown as Context;
}

async function load(env: "production" | "development"): Promise<CookiesModule> {
  vi.resetModules();
  process.env.NODE_ENV = env;
  return import("../cookies");
}

describe("cookies", () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.resetModules();
  });

  describe("cookie name prefixes", () => {
    it("uses __Host-/__Secure- prefixes in production", async () => {
      const { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, CSRF_TOKEN_COOKIE } =
        await load("production");
      expect(ACCESS_TOKEN_COOKIE).toBe("__Host-access_token");
      expect(REFRESH_TOKEN_COOKIE).toBe("__Secure-refresh_token");
      expect(CSRF_TOKEN_COOKIE).toBe("__Secure-csrf_token");
    });

    it("uses plain names in development", async () => {
      const { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, CSRF_TOKEN_COOKIE } =
        await load("development");
      expect(ACCESS_TOKEN_COOKIE).toBe("access_token");
      expect(REFRESH_TOKEN_COOKIE).toBe("refresh_token");
      expect(CSRF_TOKEN_COOKIE).toBe("csrf_token");
    });
  });

  describe("getCookie", () => {
    it("returns undefined when no Cookie header is present", async () => {
      const { getCookie } = await load("development");
      const ctx = createMockContext();
      expect(getCookie(ctx, "foo")).toBeUndefined();
    });

    it("parses a single cookie", async () => {
      const { getCookie } = await load("development");
      const ctx = createMockContext({ cookie: "session=abc123" });
      expect(getCookie(ctx, "session")).toBe("abc123");
    });

    it("parses multiple cookies separated by ;", async () => {
      const { getCookie } = await load("development");
      const ctx = createMockContext({
        cookie: "session=abc123; csrf=deadbeef; other=42",
      });
      expect(getCookie(ctx, "session")).toBe("abc123");
      expect(getCookie(ctx, "csrf")).toBe("deadbeef");
      expect(getCookie(ctx, "other")).toBe("42");
    });

    it("round-trips URI-encoded values", async () => {
      const { getCookie } = await load("development");
      // Space, comma, semicolon must be encoded to stay within a cookie.
      const raw = "hello world, ;foo";
      const encoded = encodeURIComponent(raw);
      const ctx = createMockContext({ cookie: `greeting=${encoded}` });
      expect(getCookie(ctx, "greeting")).toBe(raw);
    });

    it("handles values containing '=' characters", async () => {
      const { getCookie } = await load("development");
      // JWTs end with padding '=' and contain '.' — make sure we don't
      // truncate at the first '='.
      const ctx = createMockContext({ cookie: "t=a.b.c=" });
      expect(getCookie(ctx, "t")).toBe("a.b.c=");
    });

    it("trims whitespace between cookies", async () => {
      const { getCookie } = await load("development");
      const ctx = createMockContext({
        cookie: "   a=1;    b=2 ;c=3",
      });
      expect(getCookie(ctx, "a")).toBe("1");
      expect(getCookie(ctx, "b")).toBe("2");
      expect(getCookie(ctx, "c")).toBe("3");
    });

    it("returns undefined for unknown cookie name", async () => {
      const { getCookie } = await load("development");
      const ctx = createMockContext({ cookie: "a=1" });
      expect(getCookie(ctx, "b")).toBeUndefined();
    });
  });

  describe("setAuthCookies (production)", () => {
    it("serializes access/refresh cookies with correct flags in production", async () => {
      const mod = await load("production");
      const ctx = createMockContext();
      mod.setAuthCookies(ctx, "ACCESS_TOKEN", "REFRESH_TOKEN");
      const headers = (
        ctx as unknown as {
          __getResponseHeaders: () => Array<[string, string]>;
        }
      ).__getResponseHeaders();

      const setCookies = headers
        .filter(([name]) => name === "Set-Cookie")
        .map(([, v]) => v);
      expect(setCookies).toHaveLength(2);

      const access = setCookies.find((v) =>
        v.startsWith("__Host-access_token="),
      );
      const refresh = setCookies.find((v) =>
        v.startsWith("__Secure-refresh_token="),
      );
      expect(access).toBeDefined();
      expect(refresh).toBeDefined();

      // Access cookie: __Host- requires Secure + Path=/ + no Domain
      expect(access).toContain("HttpOnly");
      expect(access).toContain("Secure");
      expect(access).toContain("SameSite=Strict");
      expect(access).toContain("Path=/");
      expect(access).toContain("Max-Age=");
      expect(access).not.toContain("Domain=");

      // Refresh cookie: __Secure- allows restricted path
      expect(refresh).toContain("HttpOnly");
      expect(refresh).toContain("Secure");
      expect(refresh).toContain("Path=/api/v1/auth");
    });

    it("URL-encodes cookie values containing reserved characters", async () => {
      const { setAuthCookies } = await load("development");
      const ctx = createMockContext();
      setAuthCookies(ctx, "value with space;and=special", "refresh");
      const headers = (
        ctx as unknown as {
          __getResponseHeaders: () => Array<[string, string]>;
        }
      ).__getResponseHeaders();

      const accessHeader = headers.find(([, v]) =>
        v.startsWith("access_token="),
      );
      expect(accessHeader).toBeDefined();
      expect(accessHeader?.[1]).toContain(
        encodeURIComponent("value with space;and=special"),
      );
    });
  });

  describe("clearAuthCookies", () => {
    it("emits three Set-Cookie headers with Max-Age=0", async () => {
      const { clearAuthCookies } = await load("production");
      const ctx = createMockContext();
      clearAuthCookies(ctx);
      const headers = (
        ctx as unknown as {
          __getResponseHeaders: () => Array<[string, string]>;
        }
      ).__getResponseHeaders();

      const setCookies = headers
        .filter(([name]) => name === "Set-Cookie")
        .map(([, v]) => v);
      expect(setCookies).toHaveLength(3);
      for (const c of setCookies) {
        expect(c).toContain("Max-Age=0");
      }
    });
  });

  describe("generateCsrfToken", () => {
    it("produces a 64-char lowercase hex token", async () => {
      const { generateCsrfToken } = await load("development");
      const token = generateCsrfToken();
      expect(token).toMatch(/^[a-f0-9]{64}$/);
    });

    it("produces distinct tokens across calls", async () => {
      const { generateCsrfToken } = await load("development");
      const tokens = new Set<string>();
      for (let i = 0; i < 32; i++) tokens.add(generateCsrfToken());
      expect(tokens.size).toBe(32);
    });
  });

  describe("setCsrfCookie", () => {
    it("is NOT HttpOnly (client JS must read it)", async () => {
      const { setCsrfCookie } = await load("production");
      const ctx = createMockContext();
      setCsrfCookie(ctx, "abc".repeat(16));
      const headers = (
        ctx as unknown as {
          __getResponseHeaders: () => Array<[string, string]>;
        }
      ).__getResponseHeaders();
      const cookie = headers.find(([, v]) =>
        v.startsWith("__Secure-csrf_token="),
      )?.[1];
      expect(cookie).toBeDefined();
      expect(cookie).not.toContain("HttpOnly");
      expect(cookie).toContain("Secure");
      expect(cookie).toContain("SameSite=Strict");
    });
  });
});

beforeEach(() => {
  // Clear any stray state between tests — we reset modules in each test.
});
