// Message stream routes tests (F037)
// Tests gateway streaming endpoints: start, append, end

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { messageStreamRoutes } from "./stream-routes";

// Mock dependencies
vi.mock("./stream-service", () => ({
  startStream: vi.fn(),
  appendToStream: vi.fn(),
  endStream: vi.fn(),
}));

vi.mock("../../platform/redis", () => ({
  checkRateLimitGeneric: vi.fn().mockResolvedValue({
    allowed: true,
    remaining: 9,
    resetIn: 60,
  }),
  RATE_LIMITS: {
    messageStreamStart: { maxAttempts: 10, windowSeconds: 60 },
    messageStreamAppend: { maxAttempts: 120, windowSeconds: 60 },
    messageStreamEnd: { maxAttempts: 10, windowSeconds: 60 },
  },
}));

vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

import * as streamService from "./stream-service";
import { checkRateLimitGeneric } from "../../platform/redis";

describe("Message Stream Routes", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset rate limiter to allow by default
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: true,
      remaining: 9,
      resetIn: 60,
    });
    app = new Hono();
    app.route("/api/v1", messageStreamRoutes);
  });

  // ========== Start Stream ==========

  describe("POST /api/v1/channels/:channelId/messages/stream", () => {
    it("should start a stream successfully", async () => {
      vi.mocked(streamService.startStream).mockResolvedValue({
        ok: true,
        value: { streamId: "stream-1", messageId: "msg-1" },
      });

      const response = await app.request(
        "/api/v1/channels/channel-1/messages/stream",
        { method: "POST" },
      );

      expect(response.status).toBe(201);
      const body = await response.json();
      expect(body).toEqual({ streamId: "stream-1", messageId: "msg-1" });
      expect(streamService.startStream).toHaveBeenCalledWith(
        "channel-1",
        "test-user-id",
      );
    });

    it("should return 409 for STREAM_CONFLICT", async () => {
      vi.mocked(streamService.startStream).mockResolvedValue({
        ok: false,
        error: { code: "STREAM_CONFLICT", message: "Already streaming" },
      });

      const response = await app.request(
        "/api/v1/channels/channel-1/messages/stream",
        { method: "POST" },
      );

      expect(response.status).toBe(409);
    });

    it("should return 403 for NOT_MEMBER", async () => {
      vi.mocked(streamService.startStream).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const response = await app.request(
        "/api/v1/channels/channel-1/messages/stream",
        { method: "POST" },
      );

      expect(response.status).toBe(403);
    });

    it("should return 429 when rate limited", async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 45,
      });

      const response = await app.request(
        "/api/v1/channels/channel-1/messages/stream",
        { method: "POST" },
      );

      expect(response.status).toBe(429);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe("RATE_LIMITED");
    });
  });

  // ========== Append to Stream ==========

  describe("POST /api/v1/messages/stream/:streamId", () => {
    it("should append content successfully", async () => {
      vi.mocked(streamService.appendToStream).mockResolvedValue({
        ok: true,
        value: { totalLength: 11 },
      });

      const response = await app.request("/api/v1/messages/stream/stream-1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: " world" }),
      });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({ totalLength: 11 });
      expect(streamService.appendToStream).toHaveBeenCalledWith(
        "stream-1",
        "test-user-id",
        " world",
      );
    });

    it("should return 400 for missing content field (Zod validation)", async () => {
      const response = await app.request("/api/v1/messages/stream/stream-1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(400);
      // streamService should not be called when validation fails
      expect(streamService.appendToStream).not.toHaveBeenCalled();
    });

    it("should return 400 for non-string content (Zod validation)", async () => {
      const response = await app.request("/api/v1/messages/stream/stream-1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: 12345 }),
      });

      expect(response.status).toBe(400);
      expect(streamService.appendToStream).not.toHaveBeenCalled();
    });

    it("should return 404 for STREAM_NOT_FOUND", async () => {
      vi.mocked(streamService.appendToStream).mockResolvedValue({
        ok: false,
        error: { code: "STREAM_NOT_FOUND", message: "Not found" },
      });

      const response = await app.request("/api/v1/messages/stream/stream-1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "hello" }),
      });

      expect(response.status).toBe(404);
    });

    it("should return 403 for STREAM_FORBIDDEN", async () => {
      vi.mocked(streamService.appendToStream).mockResolvedValue({
        ok: false,
        error: { code: "STREAM_FORBIDDEN", message: "Not the owner" },
      });

      const response = await app.request("/api/v1/messages/stream/stream-1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "hello" }),
      });

      expect(response.status).toBe(403);
    });

    it("should return 429 when rate limited", async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 30,
      });

      const response = await app.request("/api/v1/messages/stream/stream-1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "hello" }),
      });

      expect(response.status).toBe(429);
    });
  });

  // ========== End Stream ==========

  describe("POST /api/v1/messages/stream/:streamId/end", () => {
    it("should end stream successfully", async () => {
      vi.mocked(streamService.endStream).mockResolvedValue({
        ok: true,
        value: { messageId: "msg-1" },
      });

      const response = await app.request(
        "/api/v1/messages/stream/stream-1/end",
        { method: "POST" },
      );

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({ messageId: "msg-1" });
      expect(streamService.endStream).toHaveBeenCalledWith(
        "stream-1",
        "test-user-id",
        undefined,
      );
    });

    it("should return 404 for STREAM_NOT_FOUND", async () => {
      vi.mocked(streamService.endStream).mockResolvedValue({
        ok: false,
        error: { code: "STREAM_NOT_FOUND", message: "Not found" },
      });

      const response = await app.request(
        "/api/v1/messages/stream/stream-1/end",
        { method: "POST" },
      );

      expect(response.status).toBe(404);
    });

    it("should return 403 for STREAM_FORBIDDEN", async () => {
      vi.mocked(streamService.endStream).mockResolvedValue({
        ok: false,
        error: { code: "STREAM_FORBIDDEN", message: "Not the owner" },
      });

      const response = await app.request(
        "/api/v1/messages/stream/stream-1/end",
        { method: "POST" },
      );

      expect(response.status).toBe(403);
    });

    it("should return 429 when rate limited", async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 55,
      });

      const response = await app.request(
        "/api/v1/messages/stream/stream-1/end",
        { method: "POST" },
      );

      expect(response.status).toBe(429);
    });
  });
});
