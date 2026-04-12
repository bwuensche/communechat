// Integration tests for Prometheus metrics endpoint (F059)
// Tests that /metrics is accessible, returns valid Prometheus format,
// and increments counters on API requests.

import { describe, it, expect } from "vitest";

const SERVER_URL = "http://localhost:3333";

describe("metrics endpoint", () => {
  it("GET /metrics returns 200 with Prometheus text format", async () => {
    const res = await fetch(`${SERVER_URL}/metrics`);

    expect(res.status).toBe(200);
    const contentType = res.headers.get("content-type") || "";
    expect(contentType).toContain("text/plain");
  });

  it("GET /metrics does not require authentication", async () => {
    // No cookies, no Authorization header — should still work
    const res = await fetch(`${SERVER_URL}/metrics`, {
      headers: {}, // explicitly no auth
    });

    expect(res.status).toBe(200);
  });

  it("GET /metrics contains expected metric families", async () => {
    const res = await fetch(`${SERVER_URL}/metrics`);
    const body = await res.text();

    // HTTP metrics (auto-instrumented)
    expect(body).toContain("commune_http_request_duration_seconds");
    expect(body).toContain("commune_http_requests_total");

    // WebSocket metrics
    expect(body).toContain("commune_ws_connections_active");
    expect(body).toContain("commune_ws_channels_active");
    expect(body).toContain("commune_ws_messages_total");

    // Pub/sub event counter
    expect(body).toContain("commune_pubsub_events_total");

    // Build info
    expect(body).toContain("commune_build_info");
  });

  it("HTTP counter increments after an API request", async () => {
    // Make an API request to generate a metric observation
    await fetch(`${SERVER_URL}/api/v1`, {
      headers: { Accept: "application/json" },
    });

    const res = await fetch(`${SERVER_URL}/metrics`);
    const body = await res.text();

    // Should contain at least one observation with method=GET and status=200
    expect(body).toMatch(
      /commune_http_requests_total\{[^}]*method="GET"[^}]*status_code="200"/,
    );
  });

  it("GET /metrics response contains only metric data, no secrets", async () => {
    const res = await fetch(`${SERVER_URL}/metrics`);
    const body = await res.text();

    // Should not contain sensitive patterns
    expect(body).not.toMatch(/password/i);
    expect(body).not.toMatch(/secret/i);
    expect(body).not.toMatch(/jwt_secret/i);
    expect(body).not.toMatch(/api_key/i);
    expect(body).not.toMatch(/database_url/i);

    // Should only contain Prometheus exposition format lines
    // (comments starting with #, metric lines, or blank lines)
    const lines = body.split("\n").filter((l) => l.trim() !== "");
    for (const line of lines) {
      const isComment = line.startsWith("#");
      // Metric lines start with a letter/underscore and contain a space followed by a number
      const isMetric = /^[a-zA-Z_]/.test(line) && /\s[\d.eE+-]+/.test(line);
      expect(isComment || isMetric).toBe(true);
    }
  });
});
