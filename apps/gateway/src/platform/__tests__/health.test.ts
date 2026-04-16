import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockPing,
  mockDbExecute,
  mockS3Send,
  mockS3Destroy,
  mockIsShuttingDown,
} = vi.hoisted(() => ({
  mockPing: vi.fn(),
  mockDbExecute: vi.fn(),
  mockS3Send: vi.fn(),
  mockS3Destroy: vi.fn(),
  mockIsShuttingDown: vi.fn(() => false),
}));

vi.mock("@commune/db", () => ({
  db: { execute: mockDbExecute },
  sql: (strings: TemplateStringsArray) => strings.join(""),
}));

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => ({ ping: mockPing }),
}));

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: vi.fn().mockImplementation(function () {
    return {
      send: mockS3Send,
      destroy: mockS3Destroy,
    };
  }),
  HeadBucketCommand: vi.fn().mockImplementation(function () {}),
}));

vi.mock("../graceful-shutdown", () => ({
  isShuttingDown: mockIsShuttingDown,
}));

vi.mock("../logger", () => ({
  log: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })),
  },
  s3Log: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

import { healthRoutes } from "../health";

describe("health check endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsShuttingDown.mockReturnValue(false);
    mockDbExecute.mockResolvedValue([]);
    mockPing.mockResolvedValue("PONG");
    mockS3Send.mockResolvedValue({});
  });

  describe("GET /health/live", () => {
    it("returns ok when not shutting down", async () => {
      const res = await healthRoutes.request("/health/live");
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe("ok");
    });

    it("returns 503 when shutting down", async () => {
      mockIsShuttingDown.mockReturnValue(true);
      const res = await healthRoutes.request("/health/live");
      expect(res.status).toBe(503);
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe("shutting_down");
    });
  });

  describe("GET /health/ready", () => {
    it("returns healthy when all dependencies are up", async () => {
      const res = await healthRoutes.request("/health/ready");
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        status: string;
        checks: {
          postgres: { status: string };
          redis: { status: string };
          s3: { status: string };
        };
        uptime: number;
      };
      expect(body.status).toBe("healthy");
      expect(body.checks.postgres.status).toBe("up");
      expect(body.checks.redis.status).toBe("up");
      expect(body.checks.s3.status).toBe("up");
      expect(body.uptime).toBeGreaterThanOrEqual(0);
    });

    it("returns degraded when redis is down", async () => {
      mockPing.mockRejectedValue(new Error("Connection refused"));
      const res = await healthRoutes.request("/health/ready");
      expect(res.status).toBe(503);
      const body = (await res.json()) as {
        status: string;
        checks: {
          postgres: { status: string };
          redis: { status: string; error: string };
        };
      };
      expect(body.status).toBe("degraded");
      expect(body.checks.postgres.status).toBe("up");
      expect(body.checks.redis.status).toBe("down");
      expect(body.checks.redis.error).toContain("Connection refused");
    });

    it("returns degraded when postgres is down", async () => {
      mockDbExecute.mockRejectedValue(new Error("Connection refused"));
      const res = await healthRoutes.request("/health/ready");
      expect(res.status).toBe(503);
      const body = (await res.json()) as {
        status: string;
        checks: { postgres: { status: string } };
      };
      expect(body.status).toBe("degraded");
      expect(body.checks.postgres.status).toBe("down");
    });

    it("returns 503 when shutting down", async () => {
      mockIsShuttingDown.mockReturnValue(true);
      const res = await healthRoutes.request("/health/ready");
      expect(res.status).toBe(503);
    });
  });

  describe("GET /health (legacy)", () => {
    it("returns ok when postgres and redis are up", async () => {
      const res = await healthRoutes.request("/health");
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe("ok");
    });

    it("returns degraded when postgres is down", async () => {
      mockDbExecute.mockRejectedValue(new Error("Connection refused"));
      const res = await healthRoutes.request("/health");
      expect(res.status).toBe(503);
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe("degraded");
    });

    it("returns 503 when shutting down", async () => {
      mockIsShuttingDown.mockReturnValue(true);
      const res = await healthRoutes.request("/health");
      expect(res.status).toBe(503);
    });
  });
});
