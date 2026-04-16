import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createServer } from "./server";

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
