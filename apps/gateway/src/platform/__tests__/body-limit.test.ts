import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { bodyLimit } from "../body-limit";

describe("bodyLimit middleware", () => {
  function createApp(maxSize?: number) {
    const app = new Hono();
    app.use("*", bodyLimit(maxSize));
    app.post("/test", (c) => c.json({ ok: true }));
    app.get("/test", (c) => c.json({ ok: true }));
    return app;
  }

  it("allows GET requests regardless of content-length", async () => {
    const app = createApp(100);
    const res = await app.request("/test", {
      method: "GET",
      headers: { "Content-Length": "999999999" },
    });
    expect(res.status).toBe(200);
  });

  it("allows POST requests within the size limit", async () => {
    const app = createApp(1024);
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "100",
      },
      body: JSON.stringify({ data: "small" }),
    });
    expect(res.status).toBe(200);
  });

  it("rejects POST requests exceeding the size limit", async () => {
    const app = createApp(100); // 100 bytes
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "200",
      },
      body: JSON.stringify({ data: "x".repeat(200) }),
    });
    expect(res.status).toBe(413);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("uses default 1MB limit when no size specified", async () => {
    const app = createApp(); // defaults to 1MB
    // Under the limit
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "500",
      },
      body: JSON.stringify({ data: "ok" }),
    });
    expect(res.status).toBe(200);
  });

  it("rejects requests over default 1MB limit", async () => {
    const app = createApp(); // defaults to 1MB
    const overLimit = 2 * 1024 * 1024; // 2MB
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(overLimit),
      },
      body: "x",
    });
    expect(res.status).toBe(413);
  });

  it("allows requests without Content-Length header", async () => {
    const app = createApp(100);
    const res = await app.request("/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: "ok" }),
    });
    expect(res.status).toBe(200);
  });

  it("allows OPTIONS requests (CORS preflight)", async () => {
    const app = createApp(10);
    const res = await app.request("/test", {
      method: "OPTIONS",
      headers: { "Content-Length": "999999" },
    });
    // OPTIONS may return 404 from Hono (no handler), but not 413
    expect(res.status).not.toBe(413);
  });

  // Multipart uploads must not be blocked at the default 1MB — per-route
  // handlers enforce feature-specific limits (5MB artifact, 8MB icon, 25MB
  // channel file) and return route-specific error codes.
  it("raises the effective limit for multipart/form-data to 25MB", async () => {
    const app = createApp(); // default 1MB
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "multipart/form-data; boundary=----test",
        "Content-Length": String(5 * 1024 * 1024), // 5MB multipart
      },
      body: "x",
    });
    expect(res.status).toBe(200);
  });

  it("still rejects multipart bodies that exceed 25MB", async () => {
    const app = createApp(); // default 1MB
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "multipart/form-data; boundary=----test",
        "Content-Length": String(26 * 1024 * 1024), // 26MB multipart
      },
      body: "x",
    });
    expect(res.status).toBe(413);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe("PAYLOAD_TOO_LARGE");
    expect(body.message).toContain("25MB");
  });

  it("honors a higher explicit limit for JSON bodies over 1MB", async () => {
    const app = createApp(5 * 1024 * 1024); // 5MB
    const res = await app.request("/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(3 * 1024 * 1024),
      },
      body: "x",
    });
    expect(res.status).toBe(200);
  });
});
