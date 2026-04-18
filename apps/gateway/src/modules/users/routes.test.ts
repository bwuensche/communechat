// User routes tests
// Tests for user API endpoints including password change

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { userRoutes } from "./routes";

// Mock dependencies
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    }),
  },
  users: {},
  actors: {},
}));

vi.mock("../../platform/redis", () => ({
  checkRateLimitGeneric: vi.fn().mockResolvedValue({
    allowed: true,
    remaining: 4,
    resetIn: 3600,
  }),
  RATE_LIMITS: {
    passwordChange: { maxAttempts: 5, windowSeconds: 3600 },
  },
}));

vi.mock("../auth/service", () => ({
  changePassword: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock("../../platform/s3", () => ({
  uploadActorAvatar: vi.fn(),
  deleteActorAvatar: vi.fn(),
  validateActorImage: vi.fn(),
  ACTOR_AVATAR_SIZE: 256,
  UploadError: class UploadError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

vi.mock("../../platform/image", () => ({
  resizeSquareImage: vi.fn(),
}));

vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

import { checkRateLimitGeneric } from "../../platform/redis";
import * as authService from "../auth/service";
import * as s3 from "../../platform/s3";
import * as image from "../../platform/image";

describe("User Routes", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1/users", userRoutes);
  });

  describe("POST /api/v1/users/me/password", () => {
    const validPasswordHash = "a".repeat(64); // SHA-256 produces 64 hex characters
    const newPasswordHash = "b".repeat(64);

    it("should successfully change password", async () => {
      vi.mocked(authService.changePassword).mockResolvedValue({
        ok: true,
        value: { success: true },
      });

      const response = await app.request("/api/v1/users/me/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { success: boolean };
      expect(body.success).toBe(true);
      expect(authService.changePassword).toHaveBeenCalledWith(
        "test-user-id",
        validPasswordHash,
        newPasswordHash,
        undefined, // No refresh token cookie in test (cookie path-restricted to /api/v1/auth)
      );
    });

    it("should return 400 for invalid current password", async () => {
      vi.mocked(authService.changePassword).mockResolvedValue({
        ok: false,
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Current password is incorrect",
        },
      });

      const response = await app.request("/api/v1/users/me/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      expect(response.status).toBe(401);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("INVALID_CREDENTIALS");
      expect(body.message).toBe("Current password is incorrect");
    });

    it("should return 429 when rate limited", async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 1800, // 30 minutes
      });

      const response = await app.request("/api/v1/users/me/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      expect(response.status).toBe(429);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("RATE_LIMITED");
      expect(body.message).toContain("30 minutes");
    });

    it("should validate password hash length", async () => {
      const response = await app.request("/api/v1/users/me/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: "too-short",
          newPassword: validPasswordHash,
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should require both currentPassword and newPassword", async () => {
      const response = await app.request("/api/v1/users/me/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          // missing newPassword
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should reject non-JSON content type", async () => {
      const response = await app.request("/api/v1/users/me/password", {
        method: "POST",
        body: "not-json",
      });

      expect(response.status).toBe(400);
    });
  });

  describe("PATCH /api/v1/users/@me", () => {
    it("should update display name successfully", async () => {
      const mockUser = {
        id: "test-user-id",
        email: "test@example.com",
        username: "testuser",
        displayName: "New Name",
        avatarUrl: null,
        status: "online" as const,
        customStatus: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(authService.updateProfile).mockResolvedValue({
        ok: true,
        value: mockUser,
      });

      const response = await app.request("/api/v1/users/@me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "New Name" }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: typeof mockUser };
      expect(body.data.displayName).toBe("New Name");
      expect(authService.updateProfile).toHaveBeenCalledWith("test-user-id", {
        displayName: "New Name",
      });
    });

    it("should return 400 for empty update", async () => {
      const response = await app.request("/api/v1/users/@me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVALID_REQUEST");
    });

    it("should validate display name length", async () => {
      const response = await app.request("/api/v1/users/@me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "a".repeat(65) }), // Too long
      });

      expect(response.status).toBe(400);
    });

    it("should reject empty display name", async () => {
      const response = await app.request("/api/v1/users/@me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "" }),
      });

      expect(response.status).toBe(400);
    });
  });

  describe("POST /api/v1/users/@me/avatar", () => {
    it("should upload avatar successfully", async () => {
      const mockBuffer = Buffer.from("fake-image-data");
      vi.mocked(s3.validateActorImage).mockImplementation(() => {});
      vi.mocked(image.resizeSquareImage).mockResolvedValue({
        buffer: mockBuffer,
        contentType: "image/jpeg",
      });
      vi.mocked(s3.uploadActorAvatar).mockResolvedValue({
        key: "user-avatars/test-user-id.jpg",
      });
      vi.mocked(authService.updateProfile).mockResolvedValue({
        ok: true,
        value: {
          id: "test-user-id",
          email: "test@example.com",
          username: "testuser",
          displayName: "Test User",
          avatarUrl: "/api/v1/avatars/test-user-id",
          status: "online",
          customStatus: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });

      const formData = new FormData();
      const file = new File([mockBuffer], "avatar.png", { type: "image/png" });
      formData.append("avatar", file);

      const response = await app.request("/api/v1/users/@me/avatar", {
        method: "POST",
        body: formData,
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: { avatarUrl: string } };
      expect(body.data.avatarUrl).toBe("/api/v1/avatars/test-user-id");
    });

    it("should return 400 when no file provided", async () => {
      const formData = new FormData();

      const response = await app.request("/api/v1/users/@me/avatar", {
        method: "POST",
        body: formData,
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVALID_REQUEST");
    });

    it("should return 400 for invalid file type", async () => {
      const mockError = new (s3 as any).UploadError(
        "INVALID_TYPE",
        "Image must be PNG, JPG, GIF, or WebP",
      );
      vi.mocked(s3.validateActorImage).mockImplementation(() => {
        throw mockError;
      });

      const formData = new FormData();
      const file = new File([Buffer.from("fake")], "avatar.txt", {
        type: "text/plain",
      });
      formData.append("avatar", file);

      const response = await app.request("/api/v1/users/@me/avatar", {
        method: "POST",
        body: formData,
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVALID_TYPE");
    });

    it("should return 400 when image processing fails", async () => {
      vi.mocked(s3.validateActorImage).mockImplementation(() => {});
      vi.mocked(image.resizeSquareImage).mockResolvedValue(null);

      const formData = new FormData();
      const file = new File([Buffer.from("fake")], "avatar.png", {
        type: "image/png",
      });
      formData.append("avatar", file);

      const response = await app.request("/api/v1/users/@me/avatar", {
        method: "POST",
        body: formData,
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVALID_IMAGE");
    });
  });

  describe("DELETE /api/v1/users/@me/avatar", () => {
    it("should delete avatar successfully", async () => {
      vi.mocked(s3.deleteActorAvatar).mockResolvedValue(undefined);
      vi.mocked(authService.updateProfile).mockResolvedValue({
        ok: true,
        value: {
          id: "test-user-id",
          email: "test@example.com",
          username: "testuser",
          displayName: "Test User",
          avatarUrl: null,
          status: "online",
          customStatus: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });

      const response = await app.request("/api/v1/users/@me/avatar", {
        method: "DELETE",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: { avatarUrl: null } };
      expect(body.data.avatarUrl).toBeNull();
      expect(s3.deleteActorAvatar).toHaveBeenCalledWith("test-user-id");
      expect(authService.updateProfile).toHaveBeenCalledWith("test-user-id", {
        avatarUrl: null,
      });
    });

    it("should handle updateProfile failure", async () => {
      vi.mocked(s3.deleteActorAvatar).mockResolvedValue(undefined);
      vi.mocked(authService.updateProfile).mockResolvedValue({
        ok: false,
        error: { code: "INVALID_CREDENTIALS", message: "User not found" },
      });

      const response = await app.request("/api/v1/users/@me/avatar", {
        method: "DELETE",
      });

      expect(response.status).toBe(401);
    });
  });
});
