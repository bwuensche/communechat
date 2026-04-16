// AUTH-002: admin-gateway authMiddleware must pin verifyToken audience
// to AUDIENCES.admin so a leaked main-gateway access token cannot satisfy
// the gate on admin-only routes that use plain authMiddleware.

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@commune/gateway-shared", () => ({
  verifyToken: vi.fn(),
  getCookie: vi.fn(),
  ACCESS_TOKEN_COOKIE: "__Secure-access_token",
  AUDIENCES: { main: "commune-api", admin: "commune-admin-api" },
}));

vi.mock("@commune/utils/logger", () => ({
  withContext: (_ctx: unknown, fn: () => unknown) => fn(),
}));

import { authMiddleware } from "../auth-middleware";
import { verifyToken, AUDIENCES } from "@commune/gateway-shared";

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
  });

  it("calls verifyToken with expectedAudience pinned to AUDIENCES.admin", async () => {
    vi.mocked(verifyToken).mockResolvedValue({
      ok: true,
      value: { userId: "u1", type: "access" },
    } as never);

    const c = makeContext("forged-main-audience-token");
    const next = vi.fn().mockResolvedValue(undefined);
    await authMiddleware(c as never, next);

    expect(verifyToken).toHaveBeenCalledWith("forged-main-audience-token", {
      expectedAudience: AUDIENCES.admin,
    });
  });
});
