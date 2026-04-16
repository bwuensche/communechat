/**
 * getClientIp Tests
 *
 * Regression tests for the shared IP extraction utility.
 * Covers HIGH-002: shared rate-limit bucket for unknown IPs.
 * In production, returns null when no valid IP header is present (fail closed).
 * In development, returns "127.0.0.1" sentinel so direct connections work.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { getClientIp } from "../client-ip";

function makeCtx(headers: Record<string, string | undefined>) {
  return {
    req: {
      header: (name: string) => headers[name.toLowerCase()],
    },
  };
}

describe("getClientIp", () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  describe("x-real-ip (highest priority)", () => {
    it("returns a valid IPv4 from x-real-ip", () => {
      const ctx = makeCtx({ "x-real-ip": "203.0.113.42" });
      expect(getClientIp(ctx)).toBe("203.0.113.42");
    });

    it("returns a valid IPv6 loopback (::1) from x-real-ip", () => {
      const ctx = makeCtx({ "x-real-ip": "::1" });
      expect(getClientIp(ctx)).toBe("::1");
    });

    it("returns a valid full-form IPv6 from x-real-ip", () => {
      // The regex supports full 8-group IPv6 (no compression)
      const ip = "2001:0db8:0000:0000:0000:0000:0000:0001";
      const ctx = makeCtx({ "x-real-ip": ip });
      expect(getClientIp(ctx)).toBe(ip);
    });

    it("ignores x-forwarded-for when x-real-ip is valid", () => {
      const ctx = makeCtx({
        "x-real-ip": "10.0.0.1",
        "x-forwarded-for": "192.168.1.1",
      });
      expect(getClientIp(ctx)).toBe("10.0.0.1");
    });

    it("falls through to x-forwarded-for when x-real-ip is invalid", () => {
      const ctx = makeCtx({
        "x-real-ip": "not-an-ip",
        "x-forwarded-for": "198.51.100.7",
      });
      expect(getClientIp(ctx)).toBe("198.51.100.7");
    });
  });

  describe("x-forwarded-for (fallback)", () => {
    it("returns the first IP from a comma-separated list", () => {
      const ctx = makeCtx({
        "x-forwarded-for": "192.0.2.1, 10.0.0.1, 172.16.0.1",
      });
      expect(getClientIp(ctx)).toBe("192.0.2.1");
    });

    it("trims whitespace around the first IP", () => {
      const ctx = makeCtx({ "x-forwarded-for": "  198.51.100.5 , 10.0.0.2" });
      expect(getClientIp(ctx)).toBe("198.51.100.5");
    });
  });

  describe("unknown IP — production (fail closed)", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it("returns null when both headers are absent", () => {
      const ctx = makeCtx({});
      expect(getClientIp(ctx)).toBeNull();
    });

    it("returns null when x-real-ip contains injection attempt", () => {
      const ctx = makeCtx({ "x-real-ip": "127.0.0.1\r\nX-Evil: header" });
      expect(getClientIp(ctx)).toBeNull();
    });

    it("returns null when x-forwarded-for is not a valid IP", () => {
      const ctx = makeCtx({ "x-forwarded-for": "unknown" });
      expect(getClientIp(ctx)).toBeNull();
    });

    it("returns null when x-forwarded-for contains only invalid entries", () => {
      const ctx = makeCtx({ "x-forwarded-for": "not-ip, also-not-ip" });
      expect(getClientIp(ctx)).toBeNull();
    });

    it("does NOT share the 'unknown' bucket — returns null to force caller rejection", () => {
      // Regression: previously returned "unknown" causing all unresolved clients
      // to share a single rate-limit bucket (HIGH-002).
      const ctx = makeCtx({});
      expect(getClientIp(ctx)).not.toBe("unknown");
    });
  });

  describe("unknown IP — development (loopback sentinel)", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("returns 127.0.0.1 when no headers are present", () => {
      const ctx = makeCtx({});
      expect(getClientIp(ctx)).toBe("127.0.0.1");
    });

    it("returns 127.0.0.1 when x-real-ip is invalid in dev", () => {
      const ctx = makeCtx({ "x-real-ip": "bogus" });
      expect(getClientIp(ctx)).toBe("127.0.0.1");
    });

    it("still prefers a valid x-real-ip over the sentinel in dev", () => {
      const ctx = makeCtx({ "x-real-ip": "10.1.2.3" });
      expect(getClientIp(ctx)).toBe("10.1.2.3");
    });
  });

  describe("headerOrder override (Cloudflare-first)", () => {
    const cfOrder = [
      "cf-connecting-ip",
      "x-forwarded-for",
      "x-real-ip",
    ] as const;

    it("prefers cf-connecting-ip when configured", () => {
      const ctx = makeCtx({
        "cf-connecting-ip": "203.0.113.5",
        "x-real-ip": "10.0.0.1",
      });
      expect(getClientIp(ctx, { headerOrder: cfOrder })).toBe("203.0.113.5");
    });

    it("falls through the configured chain in order", () => {
      const ctx = makeCtx({ "x-real-ip": "198.51.100.9" });
      expect(getClientIp(ctx, { headerOrder: cfOrder })).toBe("198.51.100.9");
    });

    it("returns null when every header in the chain is invalid (production)", () => {
      process.env.NODE_ENV = "production";
      const ctx = makeCtx({ "cf-connecting-ip": "not-an-ip" });
      expect(getClientIp(ctx, { headerOrder: cfOrder })).toBeNull();
    });
  });

  describe("IP validation", () => {
    it("rejects IPs with leading zeros (potential octal confusion)", () => {
      // 0192.168.1.1 is syntactically invalid for our regex
      const ctx = makeCtx({ "x-real-ip": "0192.168.1.1" });
      process.env.NODE_ENV = "production";
      expect(getClientIp(ctx)).toBeNull();
    });

    it("accepts private RFC 1918 addresses", () => {
      for (const ip of ["10.0.0.1", "172.16.0.1", "192.168.0.1"]) {
        const ctx = makeCtx({ "x-real-ip": ip });
        expect(getClientIp(ctx)).toBe(ip);
      }
    });

    it("accepts full IPv4 boundary values", () => {
      for (const ip of ["0.0.0.0", "255.255.255.255", "1.2.3.4"]) {
        const ctx = makeCtx({ "x-real-ip": ip });
        expect(getClientIp(ctx)).toBe(ip);
      }
    });
  });
});
