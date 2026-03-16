import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Hono } from "hono";
import { authGate, markPublic } from "../auth-gate";

describe("authGate middleware", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  function createApp() {
    const app = new Hono();
    app.use("*", authGate);
    // A public route
    app.get("/public", markPublic(), (c) => c.json({ ok: true }));
    // A route that doesn't resolve auth
    app.get("/unresolved", (c) => c.json({ ok: true }));
    return app;
  }

  it("allows public routes through", async () => {
    const app = createApp();
    const res = await app.request("/public");
    expect(res.status).toBe(200);
  });

  it("allows OPTIONS requests (CORS preflight)", async () => {
    const app = createApp();
    const res = await app.request("/unresolved", { method: "OPTIONS" });
    expect(res.status).not.toBe(403);
  });

  it("allows health endpoint through", async () => {
    const app = createApp();
    app.get("/health", (c) => c.json({ ok: true }));
    const res = await app.request("/health");
    expect(res.status).toBe(200);
  });

  it("defaults to enforce mode in production", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.AUTH_GATE_MODE;

    const app = createApp();
    const res = await app.request("/unresolved");
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("AUTH_MISSING");
  });

  it("defaults to warn mode in development", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.AUTH_GATE_MODE;

    const app = createApp();
    const res = await app.request("/unresolved");
    // Warn mode doesn't block, just logs
    expect(res.status).toBe(200);
  });

  it("respects AUTH_GATE_MODE=enforce override", async () => {
    process.env.NODE_ENV = "development";
    process.env.AUTH_GATE_MODE = "enforce";

    const app = createApp();
    const res = await app.request("/unresolved");
    expect(res.status).toBe(403);
  });

  it("respects AUTH_GATE_MODE=warn override in production", async () => {
    process.env.NODE_ENV = "production";
    process.env.AUTH_GATE_MODE = "warn";

    const app = createApp();
    const res = await app.request("/unresolved");
    expect(res.status).toBe(200);
  });
});
