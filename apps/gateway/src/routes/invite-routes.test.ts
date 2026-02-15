// Invite routes tests
// Tests for invite API endpoints including GET (no auth) and POST /join (auth required)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { inviteRoutes } from "./invite-routes";

// Mock dependencies
vi.mock("../services/server-service", () => ({
  getInviteDetails: vi.fn(),
  joinServerViaInvite: vi.fn(),
}));

vi.mock("../middleware/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

vi.mock("../ws/connection-manager", () => ({
  addUserToServer: vi.fn().mockResolvedValue(undefined),
}));

import * as serverService from "../services/server-service";
import { addUserToServer } from "../ws/connection-manager";

describe("Invite Routes", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1/invites", inviteRoutes);
  });

  describe("GET /api/v1/invites/:code", () => {
    it("should return invite details for valid code", async () => {
      vi.mocked(serverService.getInviteDetails).mockResolvedValue({
        ok: true,
        value: {
          server: {
            id: "server-1",
            name: "Test Server",
            iconUrl: "https://example.com/icon.png",
            description: "A test server",
            memberCount: 42,
          },
          invite: {
            code: "abc123",
            expiresAt: null,
          },
        },
      });

      const response = await app.request("/api/v1/invites/abc123", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        server: { id: string; name: string; memberCount: number };
        invite: { code: string };
      };
      expect(body.server.id).toBe("server-1");
      expect(body.server.name).toBe("Test Server");
      expect(body.server.memberCount).toBe(42);
      expect(body.invite.code).toBe("abc123");
    });

    it("should return 404 for invalid invite code", async () => {
      vi.mocked(serverService.getInviteDetails).mockResolvedValue({
        ok: false,
        error: { code: "INVITE_NOT_FOUND", message: "Invalid invite code" },
      });

      const response = await app.request("/api/v1/invites/invalid", {
        method: "GET",
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("INVITE_NOT_FOUND");
      expect(body.message).toBe("Invalid invite code");
    });

    it("should return 400 for expired invite", async () => {
      vi.mocked(serverService.getInviteDetails).mockResolvedValue({
        ok: false,
        error: { code: "INVITE_EXPIRED", message: "This invite has expired" },
      });

      const response = await app.request("/api/v1/invites/expired123", {
        method: "GET",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("INVITE_EXPIRED");
    });

    it("should return 400 for exhausted invite", async () => {
      vi.mocked(serverService.getInviteDetails).mockResolvedValue({
        ok: false,
        error: {
          code: "INVITE_EXHAUSTED",
          message: "This invite has been used up",
        },
      });

      const response = await app.request("/api/v1/invites/exhausted123", {
        method: "GET",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("INVITE_EXHAUSTED");
    });

    it("should return server details with null values", async () => {
      vi.mocked(serverService.getInviteDetails).mockResolvedValue({
        ok: true,
        value: {
          server: {
            id: "server-2",
            name: "Minimal Server",
            iconUrl: null,
            description: null,
            memberCount: 1,
          },
          invite: {
            code: "minimal",
            expiresAt: null,
          },
        },
      });

      const response = await app.request("/api/v1/invites/minimal", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        server: { iconUrl: string | null; description: string | null };
      };
      expect(body.server.iconUrl).toBeNull();
      expect(body.server.description).toBeNull();
    });
  });

  describe("POST /api/v1/invites/:code/join", () => {
    it("should join server successfully", async () => {
      vi.mocked(serverService.joinServerViaInvite).mockResolvedValue({
        ok: true,
        value: {
          server: {
            id: "server-1",
            name: "Test Server",
            iconUrl: null,
            description: null,
            ownerId: "owner-1",
            deletedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          member: {
            userId: "test-user-id",
            serverId: "server-1",
            nickname: null,
            roleIds: [],
            joinedAt: new Date(),
          },
        },
      });

      const response = await app.request("/api/v1/invites/abc123/join", {
        method: "POST",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        server: { id: string; name: string };
        member: { userId: string };
      };
      expect(body.server.id).toBe("server-1");
      expect(body.member.userId).toBe("test-user-id");
      expect(addUserToServer).toHaveBeenCalledWith("test-user-id", "server-1");
    });

    it("should return 404 for invalid invite code when joining", async () => {
      vi.mocked(serverService.joinServerViaInvite).mockResolvedValue({
        ok: false,
        error: { code: "INVITE_NOT_FOUND", message: "Invalid invite code" },
      });

      const response = await app.request("/api/v1/invites/invalid/join", {
        method: "POST",
      });

      expect(response.status).toBe(404);
      expect(addUserToServer).not.toHaveBeenCalled();
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVITE_NOT_FOUND");
    });

    it("should return 409 when already a member", async () => {
      vi.mocked(serverService.joinServerViaInvite).mockResolvedValue({
        ok: false,
        error: { code: "ALREADY_MEMBER", message: "You are already a member" },
      });

      const response = await app.request("/api/v1/invites/abc123/join", {
        method: "POST",
      });

      expect(response.status).toBe(409);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("ALREADY_MEMBER");
    });

    it("should return 400 for expired invite when joining", async () => {
      vi.mocked(serverService.joinServerViaInvite).mockResolvedValue({
        ok: false,
        error: { code: "INVITE_EXPIRED", message: "This invite has expired" },
      });

      const response = await app.request("/api/v1/invites/expired/join", {
        method: "POST",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVITE_EXPIRED");
    });

    it("should return 400 for exhausted invite when joining", async () => {
      vi.mocked(serverService.joinServerViaInvite).mockResolvedValue({
        ok: false,
        error: {
          code: "INVITE_EXHAUSTED",
          message: "This invite has been used up",
        },
      });

      const response = await app.request("/api/v1/invites/exhausted/join", {
        method: "POST",
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("INVITE_EXHAUSTED");
    });
  });
});
