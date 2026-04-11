import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  setRuntime,
  getCommuneRuntime,
  _resetRuntime,
} from "../src/runtime.js";
import type { PluginAPI } from "../src/types/plugin-sdk.js";

function mockApi(cfg: Record<string, unknown> = {}): PluginAPI {
  return {
    id: "commune",
    config: cfg,
    runtime: { channel: {} },
    registerChannel: vi.fn(),
    registerTool: vi.fn(),
    registerService: vi.fn(),
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  };
}

describe("Runtime with forward-auth", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    _resetRuntime();
    originalFetch = globalThis.fetch;
    fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    _resetRuntime();
  });

  it("should not add forward-auth headers when not configured", async () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {
            test: {
              token: "cmc_test123",
              baseUrl: "https://commune.example.com",
            },
          },
        },
      },
    });

    setRuntime(api);
    const runtime = getCommuneRuntime();

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({}),
    });

    await runtime.http.fetch("test", "channels");

    const [, init] = fetchSpy.mock.calls[0];
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer cmc_test123");
    // No extra auth headers
    expect(headers.get("X-Forwarded-Auth")).toBeNull();
  });

  it("should inject forward-auth headers when Authentik is configured", async () => {
    // Mock the Authentik token endpoint response
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          access_token: "authentik-jwt-token-xyz",
          token_type: "Bearer",
          expires_in: 3600,
        }),
    });

    const api = mockApi({
      channels: {
        commune: {
          accounts: {
            test: {
              token: "cmc_test123",
              baseUrl: "https://commune.example.com",
            },
          },
          forwardAuth: {
            provider: "authentik",
            enabled: true,
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientId: "commune-bot",
            clientSecret: "secret123",
          },
        },
      },
    });

    setRuntime(api);
    const runtime = getCommuneRuntime();

    // Mock the actual API call
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ channels: [] }),
    });

    await runtime.http.fetch("test", "channels");

    // First call was to Authentik token endpoint
    expect(fetchSpy.mock.calls[0][0]).toBe(
      "https://auth.example.com/application/o/token/",
    );

    // Second call is the actual API request with both tokens
    const [url, init] = fetchSpy.mock.calls[1];
    expect(url).toContain("commune.example.com");
    const headers = new Headers(init.headers);
    // Commune Bearer token is set
    expect(headers.get("Authorization")).toBe("Bearer cmc_test123");
    // Authentik token is also included
    expect(headers.get("X-Authentik-Authorization")).toBe(
      "Bearer authentik-jwt-token-xyz",
    );
  });

  it("should inject forward-auth headers in upload requests", async () => {
    // Mock the Authentik token endpoint
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          access_token: "authentik-upload-token",
          token_type: "Bearer",
          expires_in: 3600,
        }),
    });

    const api = mockApi({
      channels: {
        commune: {
          accounts: {
            test: {
              token: "cmc_test123",
              baseUrl: "https://commune.example.com",
            },
          },
          forwardAuth: {
            provider: "authentik",
            enabled: true,
            tokenUrl: "https://auth.example.com/application/o/token/",
            clientId: "commune-bot",
            clientSecret: "secret123",
          },
        },
      },
    });

    setRuntime(api);
    const runtime = getCommuneRuntime();

    // Mock the upload response
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ fileId: "123" }),
    });

    const formData = new FormData();
    await runtime.http.upload("test", "channels/123/files", formData);

    // Second call is the upload with forward-auth header
    const [, init] = fetchSpy.mock.calls[1];
    const headers = new Headers(init.headers);
    expect(headers.get("X-Authentik-Authorization")).toBe(
      "Bearer authentik-upload-token",
    );
  });
});
