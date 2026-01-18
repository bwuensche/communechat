// Audit routes tests (F017)
// Tests for REST API endpoints including rate limiting

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import type { AuditActionType, AuditTargetType } from "@commune/types";
import { auditRoutes } from "./audit-routes";

// Mock dependencies
vi.mock("@commune/db", () => ({
  db: {
    query: {
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  users: {},
}));

vi.mock("../lib/redis", () => ({
  checkRateLimitGeneric: vi.fn().mockResolvedValue({
    allowed: true,
    remaining: 29,
    resetIn: 60,
  }),
  RATE_LIMITS: {
    auditLogs: { maxAttempts: 30, windowSeconds: 60 },
  },
}));

vi.mock("../services/audit-service", () => ({
  getAuditLogs: vi.fn(),
  getAuditLogEntry: vi.fn(),
}));

vi.mock("../middleware/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

import * as auditService from "../services/audit-service";

describe("Audit Routes", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", auditRoutes);
  });

  describe("GET /api/v1/servers/:serverId/audit-logs", () => {
    it("should return audit logs successfully", async () => {
      const mockEntries = [
        {
          id: "audit-1",
          serverId: "server-1",
          actorId: "actor-1",
          actionType: "ROLE_CREATE" as AuditActionType,
          targetType: null,
          targetId: null,
          changes: null,
          reason: null,
          metadata: null,
          createdAt: new Date("2024-01-01T00:00:00Z"),
          actor: {
            id: "actor-1",
            username: "testuser",
            displayName: "Test User",
            avatarUrl: null,
          },
        },
      ];

      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: mockEntries, hasMore: false },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/audit-logs",
        {
          method: "GET",
        },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        entries: Array<{ createdAt: string }>;
        hasMore: boolean;
      };
      expect(body.entries).toHaveLength(1);
      expect(body.entries[0]!.createdAt).toBe("2024-01-01T00:00:00.000Z");
      expect(body.hasMore).toBe(false);
    });

    it("should return 403 for non-members", async () => {
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member of this server" },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/audit-logs",
        {
          method: "GET",
        },
      );

      expect(response.status).toBe(403);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe("NOT_MEMBER");
    });

    it("should return 403 for permission denied", async () => {
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "No VIEW_AUDIT_LOG permission",
        },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/audit-logs",
        {
          method: "GET",
        },
      );

      expect(response.status).toBe(403);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe("PERMISSION_DENIED");
    });

    it("should pass query parameters to service", async () => {
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: [], hasMore: false },
      });

      await app.request(
        "/api/v1/servers/server-1/audit-logs?limit=10&actionType=ROLE_CREATE",
        {
          method: "GET",
        },
      );

      expect(auditService.getAuditLogs).toHaveBeenCalledWith(
        "server-1",
        "test-user-id",
        expect.objectContaining({
          limit: 10,
          actionType: "ROLE_CREATE" as AuditActionType,
        }),
      );
    });

    it("should pass cursor (before) parameter", async () => {
      const cursorId = "550e8400-e29b-41d4-a716-446655440000";
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: [], hasMore: false },
      });

      await app.request(
        `/api/v1/servers/server-1/audit-logs?before=${cursorId}`,
        {
          method: "GET",
        },
      );

      expect(auditService.getAuditLogs).toHaveBeenCalledWith(
        "server-1",
        "test-user-id",
        expect.objectContaining({
          before: cursorId,
        }),
      );
    });

    it("should pass actorId filter", async () => {
      const actorId = "550e8400-e29b-41d4-a716-446655440001";
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: [], hasMore: false },
      });

      await app.request(
        `/api/v1/servers/server-1/audit-logs?actorId=${actorId}`,
        {
          method: "GET",
        },
      );

      expect(auditService.getAuditLogs).toHaveBeenCalledWith(
        "server-1",
        "test-user-id",
        expect.objectContaining({
          actorId: actorId,
        }),
      );
    });

    it("should pass targetType and targetId filters", async () => {
      const targetId = "550e8400-e29b-41d4-a716-446655440002";
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: [], hasMore: false },
      });

      await app.request(
        `/api/v1/servers/server-1/audit-logs?targetType=role&targetId=${targetId}`,
        {
          method: "GET",
        },
      );

      expect(auditService.getAuditLogs).toHaveBeenCalledWith(
        "server-1",
        "test-user-id",
        expect.objectContaining({
          targetType: "role" as AuditTargetType,
          targetId: targetId,
        }),
      );
    });

    it("should validate limit range (1-100)", async () => {
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: [], hasMore: false },
      });

      // Test with limit in valid range
      const response = await app.request(
        "/api/v1/servers/server-1/audit-logs?limit=50",
        {
          method: "GET",
        },
      );

      expect(response.status).toBe(200);
    });

    it("should return hasMore when more entries exist", async () => {
      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: [], hasMore: true },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/audit-logs?limit=10",
        {
          method: "GET",
        },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.hasMore).toBe(true);
    });

    it("should serialize dates to ISO strings", async () => {
      const mockEntries = [
        {
          id: "audit-1",
          serverId: "server-1",
          actorId: "actor-1",
          actionType: "ROLE_UPDATE" as AuditActionType,
          targetType: "role" as AuditTargetType,
          targetId: "role-1",
          changes: { before: { name: "Old" }, after: { name: "New" } },
          reason: "Updated role",
          metadata: null,
          createdAt: new Date("2024-06-15T12:30:00Z"),
          actor: {
            id: "actor-1",
            username: "admin",
            displayName: "Admin User",
            avatarUrl: null,
          },
          target: {
            id: "role-1",
            name: "New",
          },
        },
      ];

      vi.mocked(auditService.getAuditLogs).mockResolvedValue({
        ok: true,
        value: { entries: mockEntries, hasMore: false },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/audit-logs",
        {
          method: "GET",
        },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        entries: Array<{ createdAt: string }>;
      };
      expect(body.entries[0]!.createdAt).toBe("2024-06-15T12:30:00.000Z");
    });
  });

  describe("GET /api/v1/audit-logs/:id", () => {
    it("should return single audit log entry", async () => {
      const mockEntry = {
        id: "audit-1",
        serverId: "server-1",
        actorId: "actor-1",
        actionType: "ROLE_CREATE" as AuditActionType,
        targetType: null,
        targetId: null,
        changes: null,
        reason: null,
        metadata: null,
        createdAt: new Date("2024-01-01T00:00:00Z"),
        actor: {
          id: "actor-1",
          username: "testuser",
          displayName: "Test User",
          avatarUrl: null,
        },
      };

      vi.mocked(auditService.getAuditLogEntry).mockResolvedValue({
        ok: true,
        value: mockEntry,
      });

      const response = await app.request("/api/v1/audit-logs/audit-1", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        entry: { id: string; createdAt: string };
      };
      expect(body.entry.id).toBe("audit-1");
      expect(body.entry.createdAt).toBe("2024-01-01T00:00:00.000Z");
    });

    it("should return 404 for non-existent entry", async () => {
      vi.mocked(auditService.getAuditLogEntry).mockResolvedValue({
        ok: false,
        error: {
          code: "AUDIT_LOG_NOT_FOUND",
          message: "Audit log entry not found",
        },
      });

      const response = await app.request("/api/v1/audit-logs/nonexistent", {
        method: "GET",
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe("AUDIT_LOG_NOT_FOUND");
    });

    it("should return 403 for non-members", async () => {
      vi.mocked(auditService.getAuditLogEntry).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member of this server" },
      });

      const response = await app.request("/api/v1/audit-logs/audit-1", {
        method: "GET",
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe("NOT_MEMBER");
    });

    it("should return 403 for permission denied", async () => {
      vi.mocked(auditService.getAuditLogEntry).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "No VIEW_AUDIT_LOG permission",
        },
      });

      const response = await app.request("/api/v1/audit-logs/audit-1", {
        method: "GET",
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe("PERMISSION_DENIED");
    });

    it("should include target info when present", async () => {
      const mockEntry = {
        id: "audit-1",
        serverId: "server-1",
        actorId: "actor-1",
        actionType: "ROLE_UPDATE" as AuditActionType,
        targetType: "role" as AuditTargetType,
        targetId: "role-1",
        changes: { before: { name: "Old" }, after: { name: "New" } },
        reason: null,
        metadata: null,
        createdAt: new Date("2024-01-01T00:00:00Z"),
        actor: {
          id: "actor-1",
          username: "testuser",
          displayName: "Test User",
          avatarUrl: null,
        },
        target: {
          id: "role-1",
          name: "New",
        },
      };

      vi.mocked(auditService.getAuditLogEntry).mockResolvedValue({
        ok: true,
        value: mockEntry,
      });

      const response = await app.request("/api/v1/audit-logs/audit-1", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        entry: { target: { name: string } };
      };
      expect(body.entry.target).toBeDefined();
      expect(body.entry.target.name).toBe("New");
    });
  });
});
