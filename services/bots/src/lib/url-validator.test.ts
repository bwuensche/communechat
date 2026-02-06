// URL validator tests (SSRF protection)

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  validateWebhookUrl,
  validateWebhookUrlBeforeFetch,
} from "./url-validator";

describe("validateWebhookUrl (synchronous format checks)", () => {
  describe("valid URLs", () => {
    it("accepts https URLs", () => {
      expect(validateWebhookUrl("https://example.com/webhook")).toEqual({
        ok: true,
      });
    });

    it("accepts http URLs", () => {
      expect(validateWebhookUrl("http://example.com/webhook")).toEqual({
        ok: true,
      });
    });

    it("accepts URLs with paths and query strings", () => {
      expect(
        validateWebhookUrl("https://api.example.com/v1/webhook?token=abc"),
      ).toEqual({ ok: true });
    });

    it("accepts localhost (needed for host-based bots)", () => {
      expect(validateWebhookUrl("http://localhost:3000/webhook")).toEqual({
        ok: true,
      });
    });

    it("accepts 127.0.0.1 (needed for host-based bots)", () => {
      expect(validateWebhookUrl("http://127.0.0.1:7860/webhook")).toEqual({
        ok: true,
      });
    });
  });

  describe("blocked schemes", () => {
    it("blocks file:// scheme", () => {
      const result = validateWebhookUrl("file:///etc/passwd");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("http or https");
    });

    it("blocks ftp:// scheme", () => {
      const result = validateWebhookUrl("ftp://example.com/file");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("http or https");
    });

    it("blocks javascript: scheme", () => {
      const result = validateWebhookUrl("javascript:alert(1)");
      expect(result.ok).toBe(false);
    });
  });

  describe("blocked Docker hostnames", () => {
    const blockedHosts = [
      "redis",
      "postgres",
      "postgresql",
      "livekit",
      "minio",
      "gateway",
      "chat",
      "media",
      "plugins",
      "bots",
      "bomberman",
      "settlers",
    ];

    for (const host of blockedHosts) {
      it(`blocks ${host}`, () => {
        const result = validateWebhookUrl(`http://${host}:8080/hook`);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toContain("not allowed");
      });
    }
  });

  describe("blocked ports", () => {
    it("blocks Redis port 6379", () => {
      const result = validateWebhookUrl("http://example.com:6379/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("6379");
    });

    it("blocks PostgreSQL port 5432", () => {
      const result = validateWebhookUrl("http://example.com:5432/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("5432");
    });

    it("blocks PostgreSQL port 5433", () => {
      const result = validateWebhookUrl("http://example.com:5433/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("5433");
    });

    it("blocks MinIO port 9000", () => {
      const result = validateWebhookUrl("http://example.com:9000/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("9000");
    });

    it("blocks LiveKit port 7880", () => {
      const result = validateWebhookUrl("http://example.com:7880/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("7880");
    });

    it("allows normal ports like 443", () => {
      expect(validateWebhookUrl("https://example.com:443/webhook")).toEqual({
        ok: true,
      });
    });
  });

  describe("blocked IPs", () => {
    it("blocks 0.0.0.0", () => {
      const result = validateWebhookUrl("http://0.0.0.0/");
      expect(result.ok).toBe(false);
    });

    it("blocks 169.254.169.254 (cloud metadata)", () => {
      const result = validateWebhookUrl("http://169.254.169.254/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("Link-local");
    });

    it("blocks 10.0.0.1 (private)", () => {
      const result = validateWebhookUrl("http://10.0.0.1/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("Private");
    });

    it("blocks 172.16.0.1 (private)", () => {
      const result = validateWebhookUrl("http://172.16.0.1/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("Private");
    });

    it("blocks 192.168.1.1 (private)", () => {
      const result = validateWebhookUrl("http://192.168.1.1/");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("Private");
    });

    it("blocks IPv6 loopback ::1", () => {
      const result = validateWebhookUrl("http://[::1]/");
      expect(result.ok).toBe(false);
    });

    it("allows 172.15.0.1 (not in 172.16/12 range)", () => {
      expect(validateWebhookUrl("http://172.15.0.1:8080/")).toEqual({
        ok: true,
      });
    });
  });

  describe("invalid input", () => {
    it("rejects empty string", () => {
      const result = validateWebhookUrl("");
      expect(result.ok).toBe(false);
    });

    it("rejects non-URL string", () => {
      const result = validateWebhookUrl("not-a-url");
      expect(result.ok).toBe(false);
    });
  });

  describe("ALLOWED_WEBHOOK_HOSTS env var", () => {
    const originalEnv = process.env.ALLOWED_WEBHOOK_HOSTS;

    afterEach(() => {
      if (originalEnv === undefined) {
        delete process.env.ALLOWED_WEBHOOK_HOSTS;
      } else {
        process.env.ALLOWED_WEBHOOK_HOSTS = originalEnv;
      }
    });

    it("allows extra hosts from env", () => {
      process.env.ALLOWED_WEBHOOK_HOSTS = "10.0.0.50,192.168.1.100";
      // 10.0.0.50 is in private range, but should be allowed via env override
      expect(validateWebhookUrl("http://10.0.0.50:8080/")).toEqual({
        ok: true,
      });
      expect(validateWebhookUrl("http://192.168.1.100:3000/")).toEqual({
        ok: true,
      });
    });
  });
});

describe("validateWebhookUrlBeforeFetch (async with DNS)", () => {
  it("passes for allowed literal IPs", async () => {
    const result = await validateWebhookUrlBeforeFetch(
      "http://127.0.0.1:3000/webhook",
    );
    expect(result).toEqual({ ok: true });
  });

  it("blocks when lookup resolves to private IP", async () => {
    const dns = await import("node:dns");
    const spy = vi
      .spyOn(dns.promises, "lookup")
      .mockResolvedValue({ address: "10.0.0.5", family: 4 } as any);

    const result = await validateWebhookUrlBeforeFetch(
      "http://sneaky-internal.example.com/webhook",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("blocked IP");

    spy.mockRestore();
  });

  it("blocks when lookup resolves to metadata IP", async () => {
    const dns = await import("node:dns");
    const spy = vi
      .spyOn(dns.promises, "lookup")
      .mockResolvedValue({ address: "169.254.169.254", family: 4 } as any);

    const result = await validateWebhookUrlBeforeFetch(
      "http://sneaky-metadata.example.com/",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Link-local");

    spy.mockRestore();
  });

  it("blocks when DNS resolution fails", async () => {
    const dns = await import("node:dns");
    const spy = vi
      .spyOn(dns.promises, "lookup")
      .mockRejectedValue(new Error("ENOTFOUND"));

    const result = await validateWebhookUrlBeforeFetch(
      "http://nonexistent-host.internal/",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("DNS resolution failed");

    spy.mockRestore();
  });

  it("passes when lookup resolves to public IP", async () => {
    const dns = await import("node:dns");
    const spy = vi
      .spyOn(dns.promises, "lookup")
      .mockResolvedValue({ address: "93.184.216.34", family: 4 } as any);

    const result = await validateWebhookUrlBeforeFetch(
      "https://example.com/webhook",
    );
    expect(result).toEqual({ ok: true });

    spy.mockRestore();
  });

  it("allows loopback IPs from lookup (127.x.x.x)", async () => {
    const dns = await import("node:dns");
    const spy = vi
      .spyOn(dns.promises, "lookup")
      .mockResolvedValue({ address: "127.0.0.1", family: 4 } as any);

    // localhost is in the allowed hosts list, so it skips DNS.
    // Test with a different hostname that resolves to 127.0.0.1 —
    // this should still pass because 127.x is allowed.
    const result = await validateWebhookUrlBeforeFetch(
      "http://my-local-bot.example.com:3000/webhook",
    );
    expect(result).toEqual({ ok: true });

    spy.mockRestore();
  });
});
