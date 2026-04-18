// AUTH-002: admin-gateway authMiddleware must pin verifyToken audience
// to AUDIENCES.admin so a leaked main-gateway access token cannot satisfy
// the gate on admin-only routes that use plain authMiddleware.

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@commune/gateway-shared", () => ({
  verifyToken: vi.fn(),
  getCookie: vi.fn(),
  ACCESS_TOKEN_COOKIE: "__Secure-access_token",
  AUDIENCES: { main: "commune-api", admin: "commune-admin-api" },
  isAccessTokenDenylisted: vi.fn().mockResolvedValue(false),
}));

vi.mock("@commune/utils/logger", () => ({
  withContext: (_ctx: unknown, fn: () => unknown) => fn(),
}));

import { authMiddleware } from "../auth-middleware";
import {
  verifyToken,
  AUDIENCES,
  isAccessTokenDenylisted,
} from "@commune/gateway-shared";

function makeContext(token: string | null) {
  const setMap = new Map<string, unknown>();
  return {
    req: {
      header: (name: string) =>
        name === "Authorization" && token ? `Bearer ${token}` : undefined,
    },
    set: vi.fn((k: string, v: unknown) => setMap.set(k, v)),
    get: vi.fn((k: string) => setMap.get(k)),
    json: vi.fn((body: unknown, status: number) => ({ body, status })),
  };
}

describe("admin-gateway authMiddleware (AUTH-002)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isAccessTokenDenylisted).mockResolvedValue(false);
  });

  it("calls verifyToken with expectedAudience pinned to AUDIENCES.admin", async () => {
    vi.mocked(verifyToken).mockResolvedValue({
      ok: true,
      value: { userId: "u1", type: "access", jti: "jti-1" },
    } as never);

    const c = makeContext("forged-main-audience-token");
    const next = vi.fn().mockResolvedValue(undefined);
    await authMiddleware(c as never, next);

    expect(verifyToken).toHaveBeenCalledWith("forged-main-audience-token", {
      expectedAudience: AUDIENCES.admin,
    });
  });

  it("rejects a valid main-audience token via verifyToken failure", async () => {
    // Under the fix, verifyToken (called with expectedAudience=admin) rejects
    // a main-audience token. Simulate that jose returned aud-mismatch.
    vi.mocked(verifyToken).mockResolvedValue({
      ok: false,
      error: Object.assign(new Error("aud mismatch"), {
        code: "TOKEN_INVALID",
      }),
    } as never);

    const c = makeContext("main-aud-token");
    const next = vi.fn().mockResolvedValue(undefined);
    await authMiddleware(c as never, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      { code: "TOKEN_INVALID", message: "Invalid token" },
      401,
    );
  });

  it("rejects a denylisted access-token jti (JWT-HARDEN-005)", async () => {
    vi.mocked(verifyToken).mockResolvedValue({
      ok: true,
      value: { userId: "u1", type: "access", jti: "revoked" },
    } as never);
    vi.mocked(isAccessTokenDenylisted).mockResolvedValueOnce(true);

    const c = makeContext("revoked-jti-token");
    const next = vi.fn().mockResolvedValue(undefined);
    await authMiddleware(c as never, next);

    expect(isAccessTokenDenylisted).toHaveBeenCalledWith("revoked");
    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      { code: "TOKEN_INVALID", message: "Token revoked" },
      401,
    );
  });
});
