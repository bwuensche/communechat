// AUTH-002: admin-gateway globalAdminMiddleware must pin verifyToken audience
// to AUDIENCES.admin so a leaked main-gateway access token cannot reach
// admin-only routes.

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@commune/gateway-shared", () => ({
  verifyToken: vi.fn(),
  getCookie: vi.fn(),
  redis: { get: vi.fn() },
  ACCESS_TOKEN_COOKIE: "__Secure-access_token",
  AUDIENCES: { main: "commune-api", admin: "commune-admin-api" },
  getClientIp: vi.fn().mockReturnValue("1.1.1.1"),
  isAccessTokenDenylisted: vi.fn().mockResolvedValue(false),
}));

vi.mock("@commune/db", () => ({
  db: {
    query: {
      userCredentials: {
        findFirst: vi.fn(),
      },
    },
  },
  userCredentials: { actorId: "actorId" },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(() => "EQ_EXPR"),
}));

vi.mock("../global-admin", () => ({
  isGlobalAdmin: vi.fn(),
}));

import { globalAdminMiddleware } from "../global-admin-middleware";
import {
  verifyToken,
  redis,
  AUDIENCES,
  isAccessTokenDenylisted,
} from "@commune/gateway-shared";
import { db } from "@commune/db";
import { isGlobalAdmin } from "../global-admin";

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

describe("admin-gateway globalAdminMiddleware (AUTH-002)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isAccessTokenDenylisted).mockResolvedValue(false);
  });

  it("calls verifyToken with expectedAudience pinned to AUDIENCES.admin", async () => {
    vi.mocked(verifyToken).mockResolvedValue({
      ok: true,
      value: { userId: "u1", type: "access", jti: "jti-1" },
    } as never);
    vi.mocked(redis.get).mockResolvedValue(null);
    vi.mocked(isGlobalAdmin).mockResolvedValue(true);
    vi.mocked(db.query.userCredentials.findFirst).mockResolvedValue({
      suspendedAt: null,
    } as never);

    const c = makeContext("forged-main-audience-token");
    const next = vi.fn();
    await globalAdminMiddleware(c as never, next);

    expect(verifyToken).toHaveBeenCalledWith("forged-main-audience-token", {
      expectedAudience: AUDIENCES.admin,
    });
  });

  it("rejects a denylisted jti before touching the revocation list or DB (JWT-HARDEN-005)", async () => {
    vi.mocked(verifyToken).mockResolvedValue({
      ok: true,
      value: { userId: "u1", type: "access", jti: "revoked" },
    } as never);
    vi.mocked(isAccessTokenDenylisted).mockResolvedValueOnce(true);

    const c = makeContext("revoked-token");
    const next = vi.fn();
    await globalAdminMiddleware(c as never, next);

    expect(isAccessTokenDenylisted).toHaveBeenCalledWith("revoked");
    expect(redis.get).not.toHaveBeenCalled();
    expect(isGlobalAdmin).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      { code: "INVALID_TOKEN", message: "Token revoked" },
      401,
    );
  });
});
