import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createAuthentikProvider,
  type AuthentikProvider,
} from "../src/forward-auth/authentik.js";
import {
  createForwardAuthProvider,
  resolveForwardAuthConfig,
} from "../src/forward-auth/index.js";
import type {
  AuthentikForwardAuthConfig,
  ForwardAuthConfig,
} from "../src/forward-auth/types.js";

// ─── Authentik Provider ─────────────────────────────────────────────

describe("AuthentikProvider", () => {
  const baseConfig: AuthentikForwardAuthConfig = {
    provider: "authentik",
    enabled: true,
    tokenUrl: "https://auth.example.com/application/o/token/",
    clientId: "commune-bot",
    clientSecret: "test-secret-123",
  };

  let fetchSpy: ReturnType<typeof vi.fn>;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function mockTokenResponse(
    accessToken: string,
    expiresIn: number = 3600,
  ): void {
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: expiresIn,
        }),
    });
  }

  function mockTokenError(status: number, body: string): void {
    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status,
      text: () => Promise.resolve(body),
    });
  }

  it("should fetch a token on first getHeaders call", async () => {
    mockTokenResponse("test-jwt-token");
    const provider = createAuthentikProvider(baseConfig);

    const headers = await provider.getHeaders();

    expect(headers).toEqual({
      "X-Authentik-Authorization": "Bearer test-jwt-token",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Verify the token request was correctly formed
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://auth.example.com/application/o/token/");
    expect(init.method).toBe("POST");

    const body = init.body as URLSearchParams;
    expect(body.get("grant_type")).toBe("client_credentials");
    expect(body.get("client_id")).toBe("commune-bot");
    expect(body.get("client_secret")).toBe("test-secret-123");
    expect(body.get("scope")).toBe("openid");

    provider.dispose();
  });

  it("should use custom scopes when configured", async () => {
    mockTokenResponse("scoped-token");
    const provider = createAuthentikProvider({
      ...baseConfig,
      scopes: ["openid", "profile", "email"],
    });

    await provider.getHeaders();

    const [, init] = fetchSpy.mock.calls[0];
    const body = init.body as URLSearchParams;
    expect(body.get("scope")).toBe("openid profile email");

    provider.dispose();
  });

  it("should cache the token and reuse it", async () => {
    mockTokenResponse("cached-token", 3600);
    const provider = createAuthentikProvider(baseConfig);

    const headers1 = await provider.getHeaders();
    const headers2 = await provider.getHeaders();

    expect(headers1).toEqual(headers2);
    expect(fetchSpy).toHaveBeenCalledTimes(1); // Only one fetch

    provider.dispose();
  });

  it("should refresh when token is expired", async () => {
    // First token expires immediately (0 seconds)
    mockTokenResponse("expired-token", 0);
    // Second token is fresh
    mockTokenResponse("fresh-token", 3600);

    const provider = createAuthentikProvider(baseConfig);

    const headers1 = await provider.getHeaders();
    expect(headers1["X-Authentik-Authorization"]).toBe("Bearer expired-token");

    // Simulate expiry by waiting (the token has 0s expiry minus buffer)
    const headers2 = await provider.getHeaders();
    expect(headers2["X-Authentik-Authorization"]).toBe("Bearer fresh-token");

    provider.dispose();
  });

  it("should throw on token endpoint error", async () => {
    mockTokenError(401, "invalid_client");
    const provider = createAuthentikProvider(baseConfig);

    await expect(provider.getHeaders()).rejects.toThrow(
      /Forward-auth token request.*401/,
    );

    provider.dispose();
  });

  it("should throw on network error", async () => {
    fetchSpy.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const provider = createAuthentikProvider(baseConfig);

    await expect(provider.getHeaders()).rejects.toThrow("ECONNREFUSED");

    provider.dispose();
  });

  it("should force refresh even when token is valid", async () => {
    mockTokenResponse("initial-token", 3600);
    mockTokenResponse("refreshed-token", 3600);

    const provider = createAuthentikProvider(baseConfig);

    await provider.getHeaders();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await provider.refresh();
    const headers = await provider.getHeaders();

    expect(headers["X-Authentik-Authorization"]).toBe("Bearer refreshed-token");
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    provider.dispose();
  });

  it("should have name 'authentik'", () => {
    const provider = createAuthentikProvider(baseConfig);
    expect(provider.name).toBe("authentik");
    provider.dispose();
  });

  it("should reject RFC-1918 tokenUrl at construction time", () => {
    expect(() =>
      createAuthentikProvider({
        ...baseConfig,
        tokenUrl: "http://10.0.0.1/token",
      }),
    ).toThrow(/blocked range/);
  });

  it("should reject localhost tokenUrl at construction time", () => {
    expect(() =>
      createAuthentikProvider({
        ...baseConfig,
        tokenUrl: "http://localhost/token",
      }),
    ).toThrow(/blocked address/);
  });

  it("should coalesce concurrent token refreshes", async () => {
    // One slow token response
    let resolveToken: (value: unknown) => void;
    fetchSpy.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveToken = resolve;
      }),
    );

    const provider = createAuthentikProvider(baseConfig);

    // Fire 3 concurrent getHeaders calls
    const p1 = provider.getHeaders();
    const p2 = provider.getHeaders();
    const p3 = provider.getHeaders();

    // Only one fetch should have been made
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Resolve the token
    resolveToken!({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          access_token: "coalesced-token",
          token_type: "Bearer",
          expires_in: 3600,
        }),
    });

    const [h1, h2, h3] = await Promise.all([p1, p2, p3]);
    expect(h1["X-Authentik-Authorization"]).toBe("Bearer coalesced-token");
    expect(h2["X-Authentik-Authorization"]).toBe("Bearer coalesced-token");
    expect(h3["X-Authentik-Authorization"]).toBe("Bearer coalesced-token");

    // Still only one fetch total
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    provider.dispose();
  });

  it("should redact client_secret in error messages", async () => {
    mockTokenError(
      400,
      "error=invalid_client&client_secret=super-secret-value",
    );
    const provider = createAuthentikProvider(baseConfig);

    try {
      await provider.getHeaders();
      expect.fail("should have thrown");
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain("super-secret-value");
      expect(msg).toContain("[REDACTED]");
    }

    provider.dispose();
  });
});

// ─── Factory & Config Resolution ────────────────────────────────────

describe("createForwardAuthProvider", () => {
  it("should create an Authentik provider for provider='authentik'", () => {
    const config: ForwardAuthConfig = {
      provider: "authentik",
      enabled: true,
      tokenUrl: "https://auth.example.com/application/o/token/",
      clientId: "test",
      clientSecret: "secret",
    };

    const provider = createForwardAuthProvider(config);
    expect(provider.name).toBe("authentik");
    provider.dispose();
  });

  it("should throw for unknown provider type", () => {
    const config = {
      provider: "keycloak",
      enabled: true,
    } as unknown as ForwardAuthConfig;

    expect(() => createForwardAuthProvider(config)).toThrow(
      /Unsupported forward-auth provider.*keycloak/,
    );
  });
});

describe("resolveForwardAuthConfig", () => {
  it("should return null when no forwardAuth config exists", () => {
    const cfg = {};
    expect(resolveForwardAuthConfig(cfg)).toBeNull();
  });

  it("should return null when forwardAuth is disabled", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "authentik",
            enabled: false,
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientId: "test",
            clientSecret: "secret",
          },
        },
      },
    };
    expect(resolveForwardAuthConfig(cfg)).toBeNull();
  });

  it("should return config when forwardAuth is enabled", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "authentik",
            enabled: true,
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientId: "test",
            clientSecret: "secret",
          },
        },
      },
    };
    const result = resolveForwardAuthConfig(cfg);
    expect(result).not.toBeNull();
    expect(result!.provider).toBe("authentik");
  });

  it("should default enabled to true when omitted", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "authentik",
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientId: "test",
            clientSecret: "secret",
          },
        },
      },
    };
    const result = resolveForwardAuthConfig(cfg);
    expect(result).not.toBeNull();
  });

  it("should throw when tokenUrl is missing", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "authentik",
            clientId: "test",
            clientSecret: "secret",
          },
        },
      },
    };
    expect(() => resolveForwardAuthConfig(cfg)).toThrow(/tokenUrl is required/);
  });

  it("should throw when clientId is missing", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "authentik",
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientSecret: "secret",
          },
        },
      },
    };
    expect(() => resolveForwardAuthConfig(cfg)).toThrow(/clientId is required/);
  });

  it("should throw when clientSecret is missing", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "authentik",
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientId: "test",
          },
        },
      },
    };
    expect(() => resolveForwardAuthConfig(cfg)).toThrow(
      /clientSecret is required/,
    );
  });

  it("should throw for unsupported provider in config", () => {
    const cfg = {
      channels: {
        commune: {
          forwardAuth: {
            provider: "keycloak",
            tokenUrl: "https://auth.example.com/token",
            clientId: "test",
            clientSecret: "secret",
          },
        },
      },
    };
    expect(() => resolveForwardAuthConfig(cfg)).toThrow(
      /Unsupported forward-auth provider.*keycloak/,
    );
  });

  it("should resolve env vars for clientId and clientSecret", () => {
    process.env.COMMUNE_FORWARD_AUTH_CLIENT_ID = "env-client";
    process.env.COMMUNE_FORWARD_AUTH_CLIENT_SECRET = "env-secret";
    process.env.COMMUNE_FORWARD_AUTH_TOKEN_URL =
      "https://auth.example.com/application/o/token/";

    try {
      const cfg = {
        channels: {
          commune: {
            forwardAuth: {
              provider: "authentik",
            },
          },
        },
      };
      const result = resolveForwardAuthConfig(cfg);
      expect(result).not.toBeNull();
      expect((result as AuthentikForwardAuthConfig).clientId).toBe(
        "env-client",
      );
      expect((result as AuthentikForwardAuthConfig).clientSecret).toBe(
        "env-secret",
      );
      expect((result as AuthentikForwardAuthConfig).tokenUrl).toBe(
        "https://auth.example.com/application/o/token/",
      );
    } finally {
      delete process.env.COMMUNE_FORWARD_AUTH_CLIENT_ID;
      delete process.env.COMMUNE_FORWARD_AUTH_CLIENT_SECRET;
      delete process.env.COMMUNE_FORWARD_AUTH_TOKEN_URL;
    }
  });
});
