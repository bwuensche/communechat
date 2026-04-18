import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createServer, listServers, getServer } from "./server";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "commune-cli-server-test-"));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ===========================================================================
// createServer
// ===========================================================================

describe("createServer", () => {
  it("POSTs FormData with name + description to /api/v1/servers", async () => {
    const captured: { url?: string; method?: string; body?: FormData } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = init?.body as unknown as FormData;
        return makeJsonResponse(
          201,
          { id: "srv_new", name: "my server" },
          { "x-request-id": "req_srv" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await createServer(client, {
      name: "my server",
      description: "test rig",
    });

    expect(captured.url).toBe("http://localhost:3000/api/v1/servers");
    expect(captured.method).toBe("POST");
    expect(captured.body).toBeInstanceOf(FormData);
    expect(captured.body?.get("name")).toBe("my server");
    expect(captured.body?.get("description")).toBe("test rig");
    expect(result.requestId).toBe("req_srv");
    expect(result.data).toMatchObject({ id: "srv_new", name: "my server" });
  });

  it("omits description from FormData when not provided", async () => {
    let capturedBody: FormData | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as unknown as FormData;
        return makeJsonResponse(201, { id: "srv_new" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createServer(client, { name: "minimal" });

    expect(capturedBody?.get("name")).toBe("minimal");
    expect(capturedBody?.has("description")).toBe(false);
  });

  // -------------------------------------------------------------------------
  // --icon option (F065)
  // -------------------------------------------------------------------------

  it("appends icon bytes to FormData with the correct filename and MIME", async () => {
    const fixture = path.join(tmpDir, "logo.png");
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await fs.writeFile(fixture, bytes);

    let capturedBody: FormData | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as unknown as FormData;
        return makeJsonResponse(201, { id: "srv_iconed" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createServer(client, { name: "with-icon", icon: fixture });

    const icon = capturedBody?.get("icon");
    expect(icon).toBeInstanceOf(Blob);
    const blob = icon as Blob & { name?: string };
    expect(blob.type).toBe("image/png");
    // File extends Blob and carries a `name`. The Web FormData API exposes
    // the multipart filename that way when available.
    expect(blob.name).toBe("logo.png");
    expect(blob.size).toBe(bytes.byteLength);
  });

  it.each([
    [".jpg", "image/jpeg"],
    [".jpeg", "image/jpeg"],
    [".gif", "image/gif"],
  ] as const)("detects MIME for %s files", async (ext, expectedMime) => {
    const fixture = path.join(tmpDir, `img${ext}`);
    await fs.writeFile(fixture, Buffer.from("x"));

    let capturedBody: FormData | undefined;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as unknown as FormData;
        return makeJsonResponse(201, { id: "srv_ok" });
      },
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await createServer(client, { name: "x", icon: fixture });

    const blob = capturedBody?.get("icon") as Blob;
    expect(blob.type).toBe(expectedMime);
  });

  it("throws E_USAGE when the icon file does not exist", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "should not reach here" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createServer(client, {
        name: "x",
        icon: path.join(tmpDir, "missing.png"),
      }),
    ).rejects.toMatchObject({ code: "E_USAGE", exitCode: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws E_VALIDATION for unsupported extensions without hitting the network", async () => {
    const fixture = path.join(tmpDir, "README.md");
    await fs.writeFile(fixture, "# nope");

    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "should not reach here" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createServer(client, { name: "x", icon: fixture }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws E_VALIDATION when the icon exceeds 8 MB without hitting the network", async () => {
    const fixture = path.join(tmpDir, "big.png");
    await fs.writeFile(fixture, Buffer.alloc(8 * 1024 * 1024 + 1));

    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, { message: "should not reach here" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createServer(client, { name: "x", icon: fixture }),
    ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["FILE_TOO_LARGE", "Icon must be under 8MB"],
    ["INVALID_TYPE", "Icon must be PNG, JPG, or GIF"],
  ] as const)(
    "maps gateway %s (HTTP 400) → E_VALIDATION",
    async (code, message) => {
      const fixture = path.join(tmpDir, "logo.png");
      await fs.writeFile(fixture, Buffer.from("tiny"));
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(400, { code, message }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(
        createServer(client, { name: "x", icon: fixture }),
      ).rejects.toMatchObject({ code: "E_VALIDATION", exitCode: 3 });
    },
  );

  it("maps gateway UPLOAD_FAILED (HTTP 500) → E_SERVER", async () => {
    const fixture = path.join(tmpDir, "logo.png");
    await fs.writeFile(fixture, Buffer.from("tiny"));
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(500, {
        code: "UPLOAD_FAILED",
        message: "Failed to upload icon",
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createServer(client, { name: "x", icon: fixture }),
    ).rejects.toMatchObject({ code: "E_SERVER", exitCode: 9 });
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [401, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [409, "E_CONFLICT", 6],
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
        createServer(client, { name: "test" }),
      ).rejects.toMatchObject({ code: expectedCode, exitCode: expectedExit });
    },
  );

  it("maps network failure → E_NETWORK (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(createServer(client, { name: "test" })).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// listServers
// ===========================================================================

describe("listServers", () => {
  it("GETs /api/v1/servers and extracts the { servers: [] } wrapper", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method ?? "GET";
        return makeJsonResponse(
          200,
          {
            servers: [
              { id: "srv_a", name: "Alpha" },
              { id: "srv_b", name: "Beta" },
            ],
          },
          { "x-request-id": "req_list" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listServers(client);

    expect(captured.url).toBe("http://localhost:3000/api/v1/servers");
    expect(captured.method).toBe("GET");
    expect(result.requestId).toBe("req_list");
    expect(result.data.items).toHaveLength(2);
    expect(result.data.items[0]).toMatchObject({ id: "srv_a" });
  });

  it("tolerates a bare-array response shape", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, [{ id: "srv_only" }]),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listServers(client);
    expect(result.data.items).toEqual([{ id: "srv_only" }]);
  });

  it("yields an empty stream when the wrapper key is missing or malformed", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(200, { servers: null }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await listServers(client);
    expect(result.data.items).toEqual([]);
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
      await expect(listServers(client)).rejects.toMatchObject({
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
    await expect(listServers(client)).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});

// ===========================================================================
// getServer
// ===========================================================================

describe("getServer", () => {
  it("GETs /api/v1/servers/:id with the id URL-encoded", async () => {
    const captured: { url?: string; method?: string } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method ?? "GET";
        return makeJsonResponse(
          200,
          {
            server: { id: "srv abc", name: "Weird" },
            member: { userId: "u1", serverId: "srv abc" },
            channels: [],
            roles: [],
          },
          { "x-request-id": "req_get" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch);
    const result = await getServer(client, "srv abc");

    expect(captured.url).toBe("http://localhost:3000/api/v1/servers/srv%20abc");
    expect(captured.method).toBe("GET");
    expect(result.requestId).toBe("req_get");
    expect(result.data).toMatchObject({
      server: { id: "srv abc" },
      channels: [],
    });
  });

  it.each([
    [401, "E_AUTH", 4],
    [403, "E_AUTH", 4],
    [404, "E_NOT_FOUND", 5],
    [500, "E_SERVER", 9],
  ] as const)(
    "maps HTTP %i → %s (exit %i)",
    async (status, expectedCode, expectedExit) => {
      const fetchMock = vi.fn(async () =>
        makeJsonResponse(status, { message: "err" }),
      );
      const client = makeClient(fetchMock as unknown as typeof fetch);
      await expect(getServer(client, "srv_x")).rejects.toMatchObject({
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
    await expect(getServer(client, "srv_x")).rejects.toMatchObject({
      code: "E_NETWORK",
      exitCode: 8,
    });
  });
});
