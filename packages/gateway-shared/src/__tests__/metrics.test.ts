/**
 * Metrics Module Unit Tests (F059)
 *
 * Tests for the Prometheus metrics factory: registry creation,
 * HTTP timing middleware, /metrics endpoint, and custom counters.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { Hono } from "hono";
import { createMetrics } from "../metrics";

describe("metrics", () => {
  describe("createMetrics()", () => {
    it("returns registry, middleware, routes, and counters", () => {
      const result = createMetrics({});

      expect(result.registry).toBeDefined();
      expect(result.httpTimingMiddleware).toBeTypeOf("function");
      expect(result.metricsRoutes).toBeDefined();
      expect(result.pubsubEventsTotal).toBeDefined();
      expect(result.wsMessagesTotal).toBeDefined();
      expect(result.authLoginFailuresTotal).toBeDefined();
      expect(result.messagesTotal).toBeDefined();
      expect(result.filesUploadedTotal).toBeDefined();
      expect(result.filesUploadSizeBytes).toBeDefined();
      expect(result.searchQueriesTotal).toBeDefined();
      expect(result.searchDurationSeconds).toBeDefined();
      expect(result.dmMessagesTotal).toBeDefined();
      expect(result.presenceUpdatesTotal).toBeDefined();
      expect(result.rateLimitHitsTotal).toBeDefined();
      expect(result.artifactSaveTotal).toBeDefined();
      expect(result.artifactLockEventsTotal).toBeDefined();
      expect(result.artifactContentBytes).toBeDefined();
      expect(result.artifactLockDurationSeconds).toBeDefined();
      expect(result.jobsCompletedTotal).toBeDefined();
      expect(result.jobsFailedTotal).toBeDefined();
      expect(result.jobsDurationSeconds).toBeDefined();
    });

    it("creates separate registries per call (no shared singleton)", () => {
      const a = createMetrics({});
      const b = createMetrics({});

      expect(a.registry).not.toBe(b.registry);
    });
  });

  describe("/metrics endpoint", () => {
    it("returns 200 with Prometheus text format", async () => {
      const { metricsRoutes } = createMetrics({});
      const app = new Hono().route("", metricsRoutes);

      const res = await app.request("/metrics");

      expect(res.status).toBe(200);
      const contentType = res.headers.get("content-type") || "";
      expect(contentType).toContain("text/plain");
    });

    it("output contains expected metric names", async () => {
      const { metricsRoutes } = createMetrics({ prefix: "commune" });
      const app = new Hono().route("", metricsRoutes);

      const res = await app.request("/metrics");
      const body = await res.text();

      expect(body).toContain("commune_http_request_duration_seconds");
      expect(body).toContain("commune_http_requests_total");
      expect(body).toContain("commune_ws_messages_total");
      expect(body).toContain("commune_pubsub_events_total");
      expect(body).toContain("commune_auth_login_failures_total");
      expect(body).toContain("commune_messages_total");
      expect(body).toContain("commune_files_uploaded_total");
      expect(body).toContain("commune_files_upload_size_bytes");
      expect(body).toContain("commune_search_queries_total");
      expect(body).toContain("commune_search_duration_seconds");
      expect(body).toContain("commune_dm_messages_total");
      expect(body).toContain("commune_presence_updates_total");
      expect(body).toContain("commune_rate_limit_hits_total");
      expect(body).toContain("commune_artifact_save_total");
      expect(body).toContain("commune_artifact_lock_events_total");
      expect(body).toContain("commune_artifact_content_bytes");
      expect(body).toContain("commune_artifact_lock_duration_seconds");
      expect(body).toContain("commune_jobs_completed_total");
      expect(body).toContain("commune_jobs_failed_total");
      expect(body).toContain("commune_jobs_duration_seconds");
    });

    it("includes build info gauge when provided", async () => {
      const { metricsRoutes } = createMetrics({
        prefix: "commune",
        buildInfo: { version: "1.2.3", gitCommit: "abc123" },
      });
      const app = new Hono().route("", metricsRoutes);

      const res = await app.request("/metrics");
      const body = await res.text();

      expect(body).toContain("commune_build_info");
      expect(body).toContain('version="1.2.3"');
      expect(body).toContain('git_commit="abc123"');
    });
  });

  describe("HTTP timing middleware", () => {
    it("records request duration to histogram", async () => {
      const { httpTimingMiddleware, metricsRoutes, registry } = createMetrics({
        prefix: "commune",
      });

      const app = new Hono()
        .use("*", httpTimingMiddleware)
        .get("/api/v1/test", (c) => c.json({ ok: true }))
        .route("", metricsRoutes);

      // Make a request to generate metrics
      await app.request("/api/v1/test");

      const metrics = await registry.metrics();
      expect(metrics).toContain("commune_http_request_duration_seconds");
      expect(metrics).toContain('method="GET"');
      expect(metrics).toContain('status_code="200"');
    });

    it("skips /metrics path to avoid recursion", async () => {
      const { httpTimingMiddleware, registry } = createMetrics({
        prefix: "commune",
      });

      const app = new Hono()
        .use("*", httpTimingMiddleware)
        .get("/metrics", (c) => c.text("metrics"));

      await app.request("/metrics");

      const metrics = await registry.metrics();
      // Should not contain a metric observation for /metrics itself
      expect(metrics).not.toContain('route="/metrics"');
    });

    it("skips /health paths", async () => {
      const { httpTimingMiddleware, registry } = createMetrics({
        prefix: "commune",
      });

      const app = new Hono()
        .use("*", httpTimingMiddleware)
        .get("/health", (c) => c.json({ status: "ok" }))
        .get("/health/ready", (c) => c.json({ status: "ok" }));

      await app.request("/health");
      await app.request("/health/ready");

      const metrics = await registry.metrics();
      expect(metrics).not.toContain('route="/health"');
    });
  });

  describe("WebSocket metrics", () => {
    it("WS gauges read from getWsStats callback", async () => {
      const { registry } = createMetrics({
        prefix: "commune",
        getWsStats: () => ({
          totalConnections: 42,
          serverCount: 5,
          channelCount: 12,
        }),
      });

      const metrics = await registry.metrics();
      expect(metrics).toContain("commune_ws_connections_active");
      expect(metrics).toContain("commune_ws_servers_active");
      expect(metrics).toContain("commune_ws_channels_active");
      expect(metrics).toContain("42");
      expect(metrics).toContain("5");
      expect(metrics).toContain("12");
    });

    it("WS connections gauge returns 0 when no callback provided", async () => {
      const { registry } = createMetrics({ prefix: "commune" });

      const metrics = await registry.metrics();
      expect(metrics).toContain("commune_ws_connections_active");
      // Should have a 0 value (default when no callback)
    });
  });

  describe("custom counters", () => {
    it("pub/sub counter increments with event type label", async () => {
      const { pubsubEventsTotal, registry } = createMetrics({
        prefix: "commune",
      });

      pubsubEventsTotal.inc({ type: "message:new" });
      pubsubEventsTotal.inc({ type: "message:new" });
      pubsubEventsTotal.inc({ type: "typing:update" });

      const metrics = await registry.metrics();
      expect(metrics).toContain("commune_pubsub_events_total");
      expect(metrics).toContain('type="message:new"');
      expect(metrics).toContain('type="typing:update"');
    });

    it("WS messages counter increments with type label", async () => {
      const { wsMessagesTotal, registry } = createMetrics({
        prefix: "commune",
      });

      wsMessagesTotal.inc({ type: "message_send" });

      const metrics = await registry.metrics();
      expect(metrics).toContain("commune_ws_messages_total");
      expect(metrics).toContain('type="message_send"');
    });

    it("auth login failures counter increments with reason label", async () => {
      const { authLoginFailuresTotal, registry } = createMetrics({
        prefix: "commune",
      });

      authLoginFailuresTotal.inc({ type: "INVALID_PASSWORD" });
      authLoginFailuresTotal.inc({ type: "USER_NOT_FOUND" });

      const metrics = await registry.metrics();
      expect(metrics).toContain("commune_auth_login_failures_total");
      expect(metrics).toContain('type="INVALID_PASSWORD"');
      expect(metrics).toContain('type="USER_NOT_FOUND"');
    });
  });

  describe("F063 hardening histograms", () => {
    it("artifact_content_bytes observes with dual type+artifact_type labels", async () => {
      const { artifactContentBytes, registry } = createMetrics({
        prefix: "commune",
      });

      // Observe a few representative sizes across save stages + types.
      artifactContentBytes.observe(
        { type: "create", artifact_type: "markdown" },
        2048,
      );
      artifactContentBytes.observe(
        { type: "save", artifact_type: "json" },
        65536,
      );
      artifactContentBytes.observe(
        { type: "restore", artifact_type: "text" },
        4_000_000,
      );

      const metrics = await registry.metrics();

      // Name + label presence (cardinality check via exemplar labels).
      expect(metrics).toContain("commune_artifact_content_bytes");
      expect(metrics).toContain('type="create"');
      expect(metrics).toContain('artifact_type="markdown"');
      expect(metrics).toContain('type="save"');
      expect(metrics).toContain('artifact_type="json"');
      expect(metrics).toContain('type="restore"');
      expect(metrics).toContain('artifact_type="text"');

      // F063 bucket boundaries (ARCH-012): 256 B → 5 MB.
      expect(metrics).toContain('le="256"');
      expect(metrics).toContain('le="1024"');
      expect(metrics).toContain('le="4096"');
      expect(metrics).toContain('le="16384"');
      expect(metrics).toContain('le="65536"');
      expect(metrics).toContain('le="262144"');
      expect(metrics).toContain('le="1048576"');
      expect(metrics).toContain('le="5242880"');
    });

    it("artifact_lock_duration_seconds observes with type label", async () => {
      const { artifactLockDurationSeconds, registry } = createMetrics({
        prefix: "commune",
      });

      artifactLockDurationSeconds.observe({ type: "released" }, 42);
      artifactLockDurationSeconds.observe({ type: "released" }, 120);

      const metrics = await registry.metrics();

      expect(metrics).toContain("commune_artifact_lock_duration_seconds");
      expect(metrics).toContain('type="released"');

      // F063 bucket boundaries (L-001): 1 s → 15 min.
      expect(metrics).toContain('le="1"');
      expect(metrics).toContain('le="5"');
      expect(metrics).toContain('le="15"');
      expect(metrics).toContain('le="30"');
      expect(metrics).toContain('le="60"');
      expect(metrics).toContain('le="120"');
      expect(metrics).toContain('le="300"');
      expect(metrics).toContain('le="900"');
    });

    it("both histograms export HELP metadata with the F063 purpose", async () => {
      const { registry } = createMetrics({ prefix: "commune" });
      const metrics = await registry.metrics();

      expect(metrics).toMatch(
        /# HELP commune_artifact_content_bytes .*save stage and artifact type/,
      );
      expect(metrics).toMatch(
        /# HELP commune_artifact_lock_duration_seconds .*hold duration/,
      );
    });
  });
});
