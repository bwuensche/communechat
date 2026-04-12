// Avatar routes tests — structured log emission verification

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";

// Mock logger before other mocks
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
}));

// Mock S3
const mockGetAvatarContent = vi.fn();
vi.mock("../../platform/s3", () => ({
  getAvatarContent: (...args: unknown[]) => mockGetAvatarContent(...args),
}));

// Mock auth-gate
vi.mock("../../platform/auth-gate", () => ({
  markPublic: () => async (_c: unknown, next: () => Promise<void>) => {
    await next();
  },
}));

// Mock DB for server icon route
vi.mock("@commune/db", () => ({
  db: {
    query: {
      servers: {
        findFirst: vi.fn(),
      },
    },
  },
  servers: { id: "id", iconKey: "iconKey" },
  eq: vi.fn(),
}));

import { avatarRoutes } from "./routes";
import { db } from "@commune/db";

// Create a test app wrapping the avatar routes
function createTestApp() {
  const app = new Hono();
  app.route("/", avatarRoutes);
  return app;
}

describe("avatarRoutes — structured log emission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /avatars/:userId", () => {
    it("should emit 'Failed to fetch avatar from S3' error log when S3 throws", async () => {
      mockGetAvatarContent.mockRejectedValue(new Error("S3 connection failed"));

      const app = createTestApp();
      const res = await app.request("/avatars/user-s3-fail");

      expect(res.status).toBe(500);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "Failed to fetch avatar from S3",
        expect.objectContaining({ userId: "user-s3-fail" }),
      );
    });

    it("should NOT emit error log when avatar is simply not found", async () => {
      mockGetAvatarContent.mockResolvedValue(null);

      const app = createTestApp();
      const res = await app.request("/avatars/user-no-avatar");

      expect(res.status).toBe(404);
      expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it("should return avatar content when S3 succeeds", async () => {
      const body = new Uint8Array([0xff, 0xd8, 0xff]);
      mockGetAvatarContent.mockResolvedValue({
        body,
        contentType: "image/jpeg",
      });

      const app = createTestApp();
      const res = await app.request("/avatars/user-with-avatar");

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("image/jpeg");
      expect(mockLogger.error).not.toHaveBeenCalled();
    });
  });

  describe("GET /servers/:serverId/icon", () => {
    it("should emit 'Failed to fetch server icon' error log when S3 throws", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        iconKey: "server-icons/srv-1.png",
      });
      mockGetAvatarContent.mockRejectedValue(
        new Error("S3 connection timeout"),
      );

      const app = createTestApp();
      const res = await app.request("/servers/srv-1/icon");

      expect(res.status).toBe(500);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "Failed to fetch server icon",
        expect.objectContaining({ serverId: "srv-1" }),
      );
    });
  });
});
