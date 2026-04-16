import { describe, it, expect, vi } from "vitest";

import { makeJsonResponse, makeClient } from "./_test-helpers";
import { createDevUser } from "./user";

describe("createDevUser", () => {
  it("POSTs to /api/v1/dev/users with the dev-bootstrap bearer", async () => {
    const captured: {
      url?: string;
      method?: string;
      authorization?: string | null;
      body?: string;
    } = {};
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.authorization = new Headers(init?.headers).get(
          "authorization",
        );
        captured.body = init?.body as string;
        return makeJsonResponse(
          201,
          { id: "u_new", email: "e2e@test.local" },
          { "x-request-id": "req_user" },
        );
      },
    );

    const client = makeClient(fetchMock as unknown as typeof fetch, {
      devBootstrapToken: "dev-bootstrap-local",
    });
    const result = await createDevUser(client, {
      email: "e2e@test.local",
      username: "e2e_agent",
      passwordHash: "hashed-pw",
      displayName: "E2E Agent",
    });

    expect(captured.url).toBe("http://localhost:3000/api/v1/dev/users");
    expect(captured.method).toBe("POST");
    expect(captured.authorization).toBe("Bearer dev-bootstrap-local");
    expect(JSON.parse(captured.body ?? "")).toEqual({
      email: "e2e@test.local",
      username: "e2e_agent",
      password: "hashed-pw",
      displayName: "E2E Agent",
    });
    expect(result.requestId).toBe("req_user");
  });

  it("propagates 409 as E_CONFLICT with the enhanced hint", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(409, {
        code: "USER_EXISTS",
        message: "email already in use",
      }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      devBootstrapToken: "dev-bootstrap-local",
    });
    await expect(
      createDevUser(client, {
        email: "dup@test.local",
        username: "dup",
        passwordHash: "hashed-pw",
      }),
    ).rejects.toMatchObject({
      code: "E_CONFLICT",
      exitCode: 6,
      hint: expect.stringContaining("already exists"),
    });
  });

  it("throws E_AUTH when CliClient has no devBootstrapToken", async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(201, { id: "u_should_not_happen" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      createDevUser(client, {
        email: "x@test.local",
        username: "x",
        passwordHash: "hashed-pw",
      }),
    ).rejects.toMatchObject({ code: "E_AUTH", exitCode: 4 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, "E_VALIDATION", 3],
    [500, "E_SERVER", 9],
  ])("maps HTTP %d → %s (exit %d)", async (status, code, exitCode) => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(status, { message: "err" }),
    );
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      devBootstrapToken: "dev-token",
    });
    await expect(
      createDevUser(client, {
        email: "test@test.com",
        username: "test",
        passwordHash: "hash",
      }),
    ).rejects.toMatchObject({ code, exitCode });
  });

  it("throws E_NETWORK on fetch failure (exit 8)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch, {
      devBootstrapToken: "dev-token",
    });
    await expect(
      createDevUser(client, {
        email: "test@test.com",
        username: "test",
        passwordHash: "hash",
      }),
    ).rejects.toMatchObject({ code: "E_NETWORK", exitCode: 8 });
  });
});
