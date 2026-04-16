// Unit tests for computeRouteHash.
//
// The hash is only meaningful if it is deterministic (same routes → same
// hash) and sensitive to changes (adding/removing/renaming a route shifts
// the hash). These tests cover both properties. The 16-char-hex length and
// "only method+path matters" invariant are also covered.

import { describe, it, expect } from "vitest";
import { Hono } from "hono";

import { computeRouteHash, type RouteLike } from "./route-hash";

describe("computeRouteHash", () => {
  it("produces a 16-char hex string", () => {
    const app = new Hono().get("/a", (c) => c.text("ok"));
    const hash = computeRouteHash(app);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("is deterministic for the same routes", () => {
    const build = () =>
      new Hono()
        .get("/a", (c) => c.text("ok"))
        .post("/b", (c) => c.text("ok"))
        .patch("/c/:id", (c) => c.text("ok"));
    expect(computeRouteHash(build())).toBe(computeRouteHash(build()));
  });

  it("is insensitive to registration order", () => {
    const a = new Hono()
      .get("/a", (c) => c.text("ok"))
      .post("/b", (c) => c.text("ok"));
    const b = new Hono()
      .post("/b", (c) => c.text("ok"))
      .get("/a", (c) => c.text("ok"));
    expect(computeRouteHash(a)).toBe(computeRouteHash(b));
  });

  it("changes when a route is added", () => {
    const before = new Hono().get("/a", (c) => c.text("ok"));
    const after = new Hono()
      .get("/a", (c) => c.text("ok"))
      .get("/b", (c) => c.text("ok"));
    expect(computeRouteHash(before)).not.toBe(computeRouteHash(after));
  });

  it("changes when a route method changes", () => {
    const before = new Hono().get("/a", (c) => c.text("ok"));
    const after = new Hono().post("/a", (c) => c.text("ok"));
    expect(computeRouteHash(before)).not.toBe(computeRouteHash(after));
  });

  it("changes when a route path changes", () => {
    const before = new Hono().get("/a", (c) => c.text("ok"));
    const after = new Hono().get("/a/renamed", (c) => c.text("ok"));
    expect(computeRouteHash(before)).not.toBe(computeRouteHash(after));
  });

  it("ignores catch-all middleware entries", () => {
    const routes: RouteLike[] = [
      { method: "GET", path: "/a" },
      { method: "POST", path: "/b" },
    ];
    const withMiddleware: RouteLike[] = [
      ...routes,
      { method: "ALL", path: "*" },
      { method: "USE", path: "/*" },
    ];
    expect(computeRouteHash({ routes })).toBe(
      computeRouteHash({ routes: withMiddleware }),
    );
  });

  it("deduplicates identical route entries", () => {
    expect(
      computeRouteHash({
        routes: [
          { method: "GET", path: "/a" },
          { method: "GET", path: "/a" },
        ],
      }),
    ).toBe(computeRouteHash({ routes: [{ method: "GET", path: "/a" }] }));
  });
});
