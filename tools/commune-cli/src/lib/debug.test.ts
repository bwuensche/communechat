// Unit tests for --debug / --trace HTTP diagnostic output.
//
// Verifies that debug:request and debug:response envelopes are emitted to
// stderr as valid NDJSON, that Authorization headers are properly redacted,
// and that --trace includes response bodies while --debug does not.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { CliClient } from "./client";
import { setOutputPreferences } from "./output";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Capture stderr writes during a callback. */
function captureStderr(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const original = process.stderr.write;
  process.stderr.write = ((chunk: string) => {
    lines.push(chunk.replace(/\n$/, ""));
    return true;
  }) as typeof process.stderr.write;
  return fn()
    .finally(() => {
      process.stderr.write = original;
    })
    .then(() => lines);
}

/** Capture stdout writes during a callback (to verify no debug leaks). */
function captureStdout(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const original = process.stdout.write;
  process.stdout.write = ((chunk: string) => {
    lines.push(chunk.replace(/\n$/, ""));
    return true;
  }) as typeof process.stdout.write;
  return fn()
    .finally(() => {
      process.stdout.write = original;
    })
    .then(() => lines);
}

/** Parsed debug envelope shape for test assertions. */
interface DebugLine {
  type: string;
  data: {
    method?: string;
    url?: string;
    status?: number;
    statusText?: string;
    timingMs?: number;
    body?: string;
    headers: Record<string, string>;
    [key: string]: unknown;
  };
}

/** Parse a captured line as JSON, failing the test if undefined. */
function parseLine(lines: string[], index: number): DebugLine {
  const line = lines[index];
  if (line === undefined) throw new Error(`No stderr line at index ${index}`);
  return JSON.parse(line) as DebugLine;
}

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

function makeClient(
  fetchMock: typeof fetch,
  opts: {
    token?: string;
    debug?: boolean;
    trace?: boolean;
    devBootstrapToken?: string;
    csrfToken?: string;
  } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3000",
    token: opts.token ?? "cmc_test",
    fetch: fetchMock,
    debug: opts.debug,
    trace: opts.trace,
    devBootstrapToken: opts.devBootstrapToken,
    csrfToken: opts.csrfToken,
  });
}

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  setOutputPreferences({ json: false, quiet: false });
});

afterEach(() => {
  setOutputPreferences({ json: false, quiet: false });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("--debug diagnostics", () => {
  it("emits debug:request and debug:response to stderr", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(
        200,
        { user: { id: "u1" } },
        { "x-request-id": "req_test1" },
      ),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/users/@me");
    });

    expect(lines.length).toBe(2);
    const req = parseLine(lines, 0);
    const res = parseLine(lines, 1);
    expect(req.type).toBe("debug:request");
    expect(res.type).toBe("debug:response");
  });

  it("request diagnostic includes method, URL, and redacted headers", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_test2" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_test123",
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/servers", { method: "GET" });
    });

    const req = parseLine(lines, 0);
    expect(req.data.method).toBe("GET");
    expect(req.data.url).toContain("/api/v1/servers");
  });

  it("response diagnostic includes status and timing", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_test3" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/status");
    });

    const res = parseLine(lines, 1);
    expect(res.data.status).toBe(200);
    expect(typeof res.data.timingMs).toBe("number");
    expect(res.data.timingMs).toBeGreaterThanOrEqual(0);
  });

  it("redacts JWT Authorization header to Bearer <redacted>", async () => {
    const jwtToken =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_jwt" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: jwtToken,
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/users/@me");
    });

    const req = parseLine(lines, 0);
    expect(req.data.headers.authorization).toBe("Bearer <redacted>");
    // Must NOT contain the actual JWT
    expect(lines[0]!).not.toContain("eyJhbGci");
  });

  it("redacts cmc_ API token to prefix only (Bearer cmc_XXXX...)", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_cmc" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "cmc_abc123def456ghi789",
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/status");
    });

    const req = parseLine(lines, 0);
    // Should show "Bearer cmc_<redacted>" — prefix only, no entropy exposed
    expect(req.data.headers.authorization).toBe("Bearer cmc_<redacted>");
    // Must NOT contain any part of the actual token
    expect(lines[0]!).not.toContain("cmc_abc123def456ghi789");
  });

  it("redacts devBootstrapToken to Bearer <redacted>", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(201, { user: { id: "u1" } }, { "x-request-id": "req_dev" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      devBootstrapToken: "super-secret-dev-token-12345678",
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/dev/users", {
        method: "POST",
        body: JSON.stringify({ email: "test@test.com" }),
        useDevBootstrapToken: true,
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.headers.authorization).toBe("Bearer <redacted>");
    expect(lines[0]!).not.toContain("super-secret-dev-token");
  });

  it("omits authorization from debug output when no token is set", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_noauth" }),
    );
    const client = new CliClient({
      apiUrl: "http://localhost:3000",
      fetch: fetchMock as unknown as typeof fetch,
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/status");
    });

    const req = parseLine(lines, 0);
    expect(req.data.headers.authorization).toBeUndefined();
  });

  it("does NOT include response body in --debug mode", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(
        200,
        { secret: "data", large: "payload" },
        { "x-request-id": "req_nobody" },
      ),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/status");
    });

    const res = parseLine(lines, 1);
    expect(res.data.body).toBeUndefined();
  });

  it("truncates request body preview to 200 chars in --debug mode", async () => {
    const longBody = JSON.stringify({ content: "x".repeat(300) });
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_trunc" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/messages", {
        method: "POST",
        body: longBody,
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.body!.length).toBeLessThanOrEqual(203); // 200 + "..."
    expect(req.data.body).toMatch(/\.\.\.$/);
  });
});

describe("--trace diagnostics", () => {
  it("includes response body in --trace mode", async () => {
    const responseData = { user: { id: "u1", name: "Alice" } };
    const fetchMock = vi.fn(async () =>
      makeResponse(200, responseData, { "x-request-id": "req_trace" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/users/@me");
    });

    const res = parseLine(lines, 1);
    expect(res.data.body).toContain("Alice");
  });

  it("includes full (non-truncated) request body in --trace mode", async () => {
    const longBody = JSON.stringify({ content: "x".repeat(300) });
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_tracefull" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/messages", {
        method: "POST",
        body: longBody,
      });
    });

    const req = parseLine(lines, 0);
    // Full body, not truncated
    expect(req.data.body).toBe(longBody);
  });
});

describe("debug output format", () => {
  it("every stderr line is valid JSON (NDJSON)", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_ndjson" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/status");
    });

    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });

  it("does NOT write debug output to stdout", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_nostdout" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const stdoutLines = await captureStdout(async () => {
      // Swallow stderr during this test
      const origStderr = process.stderr.write;
      process.stderr.write = (() => true) as typeof process.stderr.write;
      try {
        await client.raw("/api/v1/status");
      } finally {
        process.stderr.write = origStderr;
      }
    });

    // No debug output on stdout
    const debugLines = stdoutLines.filter((l) => l.includes("debug:"));
    expect(debugLines).toHaveLength(0);
  });

  it("is suppressed by --quiet", async () => {
    setOutputPreferences({ quiet: true });
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_quiet" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/status");
    });

    expect(lines).toHaveLength(0);
  });

  it("shows [FormData] for FormData body", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_form" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const formData = new FormData();
    formData.append("file", new Blob(["hello"]), "test.txt");

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/files", {
        method: "POST",
        body: formData,
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.body).toBe("[FormData]");
  });
});

describe("header redaction (security)", () => {
  it("redacts csrf_token in Cookie header on debug:request", async () => {
    const csrfToken = "a".repeat(64);
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_csrf" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "eyJtest.jwt.token",
      csrfToken,
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/something", { method: "POST", body: "{}" });
    });

    const req = parseLine(lines, 0);
    // Headers API lowercases keys
    expect(req.data.headers["cookie"]).not.toContain(csrfToken);
    expect(req.data.headers["cookie"]).toContain("csrf_token=<redacted>");
  });

  it("redacts X-CSRF-Token header on debug:request", async () => {
    const csrfToken = "b".repeat(64);
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_xcsrf" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      token: "eyJtest.jwt.token",
      csrfToken,
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/something", { method: "POST", body: "{}" });
    });

    const req = parseLine(lines, 0);
    // Headers API lowercases keys
    expect(req.data.headers["x-csrf-token"]).toBe("<redacted>");
  });

  it("redacts Set-Cookie values in debug:response headers", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(
        200,
        { user: { id: "u1" } },
        {
          "x-request-id": "req_setcookie",
          "set-cookie":
            "access_token=eyJhbGci.real.token; Path=/; HttpOnly; SameSite=Strict",
        },
      ),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/auth/login", { method: "POST", body: "{}" });
    });

    const res = parseLine(lines, 1);
    const setCookie = res.data.headers["set-cookie"];
    expect(setCookie).not.toContain("eyJhbGci");
    expect(setCookie).toContain("access_token=<redacted>");
    expect(setCookie).toContain("HttpOnly"); // attributes preserved
  });
});

describe("body redaction (security)", () => {
  it("redacts password field in a request body (debug mode)", async () => {
    const passwordHash = "a".repeat(64);
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_pw" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      debug: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "u@test.com", password: passwordHash }),
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.body).not.toContain(passwordHash);
    expect(req.data.body).toContain('"password":"<redacted>"');
    expect(req.data.body).toContain("u@test.com"); // non-sensitive preserved
  });

  it("redacts password field in trace mode (full body, not truncated)", async () => {
    const passwordHash = "b".repeat(64);
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_pw_trace" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "u@test.com", password: passwordHash }),
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.body).not.toContain(passwordHash);
    expect(req.data.body).toContain('"password":"<redacted>"');
  });

  it("redacts token field in a trace response body", async () => {
    const rawToken = "cmc_abc123def456ghi789jkl012mno345";
    const fetchMock = vi.fn(async () =>
      makeResponse(
        201,
        { ok: true, value: { id: "tok_1", name: "ci", token: rawToken } },
        { "x-request-id": "req_tok" },
      ),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/tokens", {
        method: "POST",
        body: JSON.stringify({ name: "ci", scopes: ["messages:send"] }),
      });
    });

    const res = parseLine(lines, 1);
    expect(res.data.body).not.toContain(rawToken);
    expect(res.data.body).toContain('"token":"<redacted>"');
    expect(res.data.body).toContain('"id":"tok_1"'); // non-sensitive preserved
  });

  it("redacts nested sensitive fields (wrapped envelopes)", async () => {
    const webhookSecret = "whsec_" + "x".repeat(40);
    const fetchMock = vi.fn(async () =>
      makeResponse(
        200,
        {
          ok: true,
          value: {
            webhook: { id: "wh_1", webhookSecret, url: "https://example.com" },
          },
        },
        { "x-request-id": "req_wh" },
      ),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/servers/srv_1/webhooks/wh_1/rotate", {
        method: "POST",
      });
    });

    const res = parseLine(lines, 1);
    expect(res.data.body).not.toContain(webhookSecret);
    expect(res.data.body).toContain('"webhookSecret":"<redacted>"');
    expect(res.data.body).toContain("https://example.com");
  });

  it("passes non-JSON request bodies through unchanged", async () => {
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_text" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/webhooks/generic", {
        method: "POST",
        body: "plaintext not-json body",
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.body).toBe("plaintext not-json body");
  });

  it("preserves null values on sensitive field names", async () => {
    // A field literally set to null carries no secret; leave it as-is so
    // agents can tell "present but null" apart from "redacted value".
    const fetchMock = vi.fn(async () =>
      makeResponse(200, { ok: true }, { "x-request-id": "req_null" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      trace: true,
    });

    const lines = await captureStderr(async () => {
      await client.raw("/api/v1/x", {
        method: "POST",
        body: JSON.stringify({ token: null, name: "keep" }),
      });
    });

    const req = parseLine(lines, 0);
    expect(req.data.body).toContain('"token":null');
    expect(req.data.body).toContain('"name":"keep"');
  });
});
