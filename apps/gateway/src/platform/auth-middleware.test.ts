import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { Context, Next } from "hono";
import { authMiddleware } from "./auth-middleware";
import * as jwtLib from "./jwt";
import * as cookiesLib from "./cookies";
import * as apiTokenService from "../modules/tokens/service";
import * as sharedLib from "@commune/gateway-shared";

vi.mock("./jwt");
vi.mock("./cookies");
vi.mock("../modules/tokens/service");
vi.mock("@commune/gateway-shared", async (orig) => {
  const actual = await orig<typeof import("@commune/gateway-shared")>();
  return {
    ...actual,
    isAccessTokenDenylisted: vi.fn().mockResolvedValue(false),
  };
});

describe("authMiddleware", () => {
  let mockContext: Partial<Context>;
  let mockNext: Next;
  let jsonMock: Mock<() => Response>;
  let headerMock: Mock<(name: string) => string | undefined>;
  let setMock: Mock<(key: string, value: unknown) => void>;

  type JwtVerifyResult = Awaited<ReturnType<typeof jwtLib.verifyToken>>;
  type ApiVerifyResult = Awaited<
    ReturnType<typeof apiTokenService.verifyToken>
  >;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetAllMocks();

    vi.mocked(jwtLib.verifyToken).mockReset();
    vi.mocked(cookiesLib.getCookie).mockReset();
    vi.mocked(apiTokenService.verifyToken).mockReset();
    vi.mocked(sharedLib.isAccessTokenDenylisted).mockReset();
    vi.mocked(sharedLib.isAccessTokenDenylisted).mockResolvedValue(false);

    jsonMock = vi.fn().mockReturnValue(new Response());
    headerMock = vi.fn();
    setMock = vi.fn();
    mockContext = {
      req: {
        header: headerMock,
      } as unknown as Context["req"],
      json: jsonMock as unknown as Context["json"],
      set: setMock as unknown as Context["set"],
      get: vi.fn() as unknown as Context["get"],
    };

    mockNext = vi.fn().mockResolvedValue(undefined);
  });

  it("accepts JWT bearer tokens from the Authorization header", async () => {
    headerMock.mockImplementation((name: string) => {
      if (name === "Authorization") return "Bearer jwt-token";
      return undefined;
    });
    const tokenResult: JwtVerifyResult = {
      ok: true,
      value: { userId: "user-1", type: "access", jti: "jti-1" },
    };
    vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce(tokenResult);

    await authMiddleware(mockContext as Context, mockNext);

    // AUTH-002 (symmetric): main gateway must pin audience to commune-api
    // so admin-audience tokens cannot authenticate public routes.
    expect(jwtLib.verifyToken).toHaveBeenCalledWith("jwt-token", {
      expectedAudience: sharedLib.AUDIENCES.main,
    });
    expect(setMock).toHaveBeenCalledWith("userId", "user-1");
    expect(setMock).toHaveBeenCalledWith("tokenScopes", null);
    expect(setMock).toHaveBeenCalledWith("authResolved", true);
    expect(mockNext).toHaveBeenCalled();
  });

  it("rejects a JWT whose jti is on the access-token denylist (JWT-HARDEN-005)", async () => {
    headerMock.mockImplementation((name: string) => {
      if (name === "Authorization") return "Bearer jwt-token";
      return undefined;
    });
    const tokenResult: JwtVerifyResult = {
      ok: true,
      value: { userId: "user-1", type: "access", jti: "revoked-jti" },
    };
    vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce(tokenResult);
    vi.mocked(sharedLib.isAccessTokenDenylisted).mockResolvedValueOnce(true);

    await authMiddleware(mockContext as Context, mockNext);

    expect(sharedLib.isAccessTokenDenylisted).toHaveBeenCalledWith(
      "revoked-jti",
    );
    expect(jsonMock).toHaveBeenCalledWith(
      { code: "TOKEN_INVALID", message: "Token revoked" },
      401,
    );
    expect(mockNext).not.toHaveBeenCalled();
    expect(setMock).not.toHaveBeenCalledWith("userId", expect.anything());
  });

  it("accepts API bearer tokens from the Authorization header", async () => {
    headerMock.mockImplementation((name: string) => {
      if (name === "Authorization") return "Bearer cmc_token";
      return undefined;
    });
    const tokenResult: ApiVerifyResult = {
      ok: true,
      value: { userId: "user-2", scopes: ["messages:write"], tokenId: "tok-1" },
    };
    vi.mocked(apiTokenService.verifyToken).mockResolvedValueOnce(tokenResult);

    await authMiddleware(mockContext as Context, mockNext);

    expect(apiTokenService.verifyToken).toHaveBeenCalledWith("cmc_token");
    expect(jwtLib.verifyToken).not.toHaveBeenCalled();
    expect(setMock).toHaveBeenCalledWith("userId", "user-2");
    expect(setMock).toHaveBeenCalledWith("tokenScopes", ["messages:write"]);
    expect(setMock).toHaveBeenCalledWith("authResolved", true);
    expect(mockNext).toHaveBeenCalled();
  });

  it("falls back to the access token cookie when no bearer token is present", async () => {
    headerMock.mockReturnValue(undefined);
    vi.mocked(cookiesLib.getCookie).mockReturnValue("cookie-token");
    const tokenResult: JwtVerifyResult = {
      ok: true,
      value: { userId: "cookie-user", type: "access", jti: "jti-c" },
    };
    vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce(tokenResult);

    await authMiddleware(mockContext as Context, mockNext);

    expect(jwtLib.verifyToken).toHaveBeenCalledWith("cookie-token", {
      expectedAudience: sharedLib.AUDIENCES.main,
    });
    expect(setMock).toHaveBeenCalledWith("userId", "cookie-user");
    expect(mockNext).toHaveBeenCalled();
  });

  it("falls back to the access token cookie when Authorization is malformed", async () => {
    headerMock.mockImplementation((name: string) => {
      if (name === "Authorization") return "NotBearer value";
      return undefined;
    });
    vi.mocked(cookiesLib.getCookie).mockReturnValue("cookie-token");
    const tokenResult: JwtVerifyResult = {
      ok: true,
      value: { userId: "cookie-user", type: "access", jti: "jti-c" },
    };
    vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce(tokenResult);

    await authMiddleware(mockContext as Context, mockNext);

    expect(jwtLib.verifyToken).toHaveBeenCalledWith("cookie-token", {
      expectedAudience: sharedLib.AUDIENCES.main,
    });
    expect(mockNext).toHaveBeenCalled();
  });

  it("rejects requests when neither bearer auth nor cookie auth is available", async () => {
    headerMock.mockReturnValue(undefined);
    vi.mocked(cookiesLib.getCookie).mockReturnValue(undefined);

    await authMiddleware(mockContext as Context, mockNext);

    expect(jsonMock).toHaveBeenCalledWith(
      {
        code: "TOKEN_INVALID",
        message: "Missing or invalid authorization",
      },
      401,
    );
    expect(mockNext).not.toHaveBeenCalled();
  });
});
